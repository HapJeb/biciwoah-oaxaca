// Mostrador: agenda del día, entrega y devolución. Solo personal (empleado o administrador).
const express = require('express');
const { query, queryOne } = require('../db');
const { requireRole } = require('../middleware/auth');
const U = require('../util');
const S = require('../services/reservas');
const O = require('../services/operacion');

const router = express.Router();
router.use('/mostrador', requireRole('EMPLEADO', 'ADMIN'));

const ahoraIso = async () => (await queryOne(`SELECT TO_CHAR(SYSDATE, 'YYYY-MM-DD"T"HH24:MI') AS n, TO_CHAR(SYSDATE, 'YYYY-MM-DD') AS d FROM dual`));
const notFound = (res) => res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa reserva.' });
const volver = (req, res, folio) => res.redirect(`/mostrador`);

router.get('/mostrador', async (req, res) => {
  await O.marcarNoPresentadas();
  const u = req.session.user;
  const sucursales = await query(`SELECT id_sucursal AS id, nombre FROM sucursal WHERE activa = 'S' ORDER BY id_sucursal`);
  let suc = u.id_sucursal;
  if (u.rol === 'ADMIN' && req.query.sucursal && sucursales.some((s) => String(s.id) === String(req.query.sucursal))) suc = Number(req.query.sucursal);
  const hoy = (await ahoraIso()).d;
  const fecha = U.isIsoDate(String(req.query.fecha || '')) ? String(req.query.fecha) : hoy;
  const agenda = await O.agendaDia(suc, fecha === hoy ? null : fecha);
  const sucNombre = (sucursales.find((s) => Number(s.id) === Number(suc)) || {}).nombre || '';
  res.render('mostrador', { titulo: 'Mostrador', sucursales, suc, sucNombre, fecha, hoy, ...agenda });
});

// Atajo por folio: lleva a la pantalla que corresponde según el estado.
router.get('/mostrador/buscar', async (req, res) => {
  const folio = U.str(req.query.folio, 20).toUpperCase();
  const r = folio ? await S.reservaPorFolio(folio) : null;
  if (!r) { U.flash(req, 'error', 'No existe una reserva con ese folio.'); return res.redirect('/mostrador'); }
  const f = encodeURIComponent(r.folio);
  if (r.estado_reserva === 'CONFIRMADA') return res.redirect(`/mostrador/entrega/${f}`);
  if (r.estado_reserva === 'EN_CURSO') return res.redirect(`/mostrador/devolucion/${f}`);
  res.redirect(`/mis-reservas/${f}`);
});

// ---------------------------------------------------------------- ENTREGA
async function pantallaEntrega(req, res, r, { errores = [], v = {}, status = 200 } = {}) {
  const bicis = await O.bicisOperacion(r.id_reserva);
  const todos = await O.puntosTodos();
  const anticipo = await O.anticipoPagado(r.id_reserva);
  const tot = O.totalesEntrega(r, bicis, anticipo);
  for (const b of bicis) {
    b.puntos = O.puntosAplicables(todos, b);
    const libre = b.estado_actual === 'Disponible' || b.estado_actual === 'Reservada';
    b.entregable = libre && b.id_sucursal_actual === r.id_sucursal_origen;
    b.alternativas = b.entregable ? [] : await O.alternativas(r, b);
  }
  const ahora = (await ahoraIso()).n;
  res.status(status).render('entrega', {
    titulo: `Entrega ${r.folio}`, r, bicis, anticipo, tot, ahora, errores, v: Object.keys(v).length ? v : { entrega_real: ahora, metodo: 'EFECTIVO' },
    METODOS: O.METODOS, RESULTADO_LABEL: O.RESULTADO_LABEL, accionChecklist: 'entrega'
  });
}

async function reservaParaEntrega(req, res) {
  const r = await S.reservaPorFolio(req.params.folio);
  if (!r) { notFound(res); return null; }
  if (r.estado_reserva !== 'CONFIRMADA') {
    U.flash(req, 'warn', `La reserva ${r.folio} está ${U.estadoReserva(r.estado_reserva).toLowerCase()}; solo se entregan reservas confirmadas.`);
    res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`); return null;
  }
  if (!O.puedeOperar(req.session.user, r.id_sucursal_origen)) {
    U.flash(req, 'error', `Esta reserva se entrega en la sucursal ${r.sucursal_origen}.`);
    res.redirect('/mostrador'); return null;
  }
  return r;
}

router.get('/mostrador/entrega/:folio', async (req, res) => {
  await O.marcarNoPresentadas();
  const r = await reservaParaEntrega(req, res);
  if (r) await pantallaEntrega(req, res, r);
});

router.post('/mostrador/entrega/:folio', async (req, res) => {
  const r = await reservaParaEntrega(req, res);
  if (!r) return;
  try {
    const out = await O.entregar(req.session.user, r, req.body || {});
    if (!out.entregada) {
      U.flash(req, 'error', `No se entregó: ${out.falladas.join(', ')} falló la revisión y pasó a mantenimiento (RN-14). Reemplázala por otra bicicleta del mismo tipo y repite la entrega.`);
      return res.redirect(`/mostrador/entrega/${encodeURIComponent(r.folio)}`);
    }
    U.flash(req, 'ok', `Entrega registrada. Cobrado: saldo ${U.money(out.saldo)} y depósito ${U.money(out.deposito)}. Las bicicletas pasan a «En renta».`);
    res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`);
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaEntrega(req, res, r, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

router.post('/mostrador/entrega/:folio/reemplazar', async (req, res) => {
  const r = await reservaParaEntrega(req, res);
  if (!r) return;
  try {
    await O.reemplazarBicicleta(req.session.user, r, Number(req.body.viejo), Number(req.body.nuevo));
    U.flash(req, 'ok', 'Bicicleta reemplazada. Se conservan las tarifas y el depósito de la reserva.');
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    U.flash(req, 'error', m);
  }
  res.redirect(`/mostrador/entrega/${encodeURIComponent(r.folio)}`);
});

// ---------------------------------------------------------------- DEVOLUCIÓN
async function reservaParaDevolucion(req, res) {
  const r = await S.reservaPorFolio(req.params.folio);
  if (!r) { notFound(res); return null; }
  if (r.estado_reserva !== 'EN_CURSO') {
    U.flash(req, 'warn', `La reserva ${r.folio} está ${U.estadoReserva(r.estado_reserva).toLowerCase()}; solo se devuelven reservas en curso.`);
    res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`); return null;
  }
  if (!O.puedeOperar(req.session.user, r.id_sucursal_destino)) {
    U.flash(req, 'error', `Esta reserva se devuelve en la sucursal ${r.sucursal_destino}.`);
    res.redirect('/mostrador'); return null;
  }
  return r;
}

async function pantallaDevolucion(req, res, r, { errores = [], v = {}, status = 200 } = {}) {
  const bicis = await O.bicisOperacion(r.id_reserva);
  const todos = await O.puntosTodos();
  for (const b of bicis) b.puntos = O.puntosAplicables(todos, b);
  const ahora = (await ahoraIso()).n;
  const [dep] = await query(`SELECT NVL(SUM(monto), 0) AS n FROM pago WHERE id_reserva = :id AND concepto = 'DEPOSITO'`, { id: r.id_reserva });
  res.status(status).render('devolucion', {
    titulo: `Devolución ${r.folio}`, r, bicis, ahora, deposito: Number(dep.n), errores,
    v: Object.keys(v).length ? v : { devolucion_real: ahora, metodo: 'EFECTIVO' },
    METODOS: O.METODOS, RESULTADO_LABEL: O.RESULTADO_LABEL, TOLERANCIA: O.TOLERANCIA_MIN
  });
}

router.get('/mostrador/devolucion/:folio', async (req, res) => {
  const r = await reservaParaDevolucion(req, res);
  if (r) await pantallaDevolucion(req, res, r);
});

// Paso 1: calcula retraso, recargo y liquidación del depósito para que el empleado los revise antes de confirmar.
router.post('/mostrador/devolucion/:folio/previsualizar', async (req, res) => {
  const r = await reservaParaDevolucion(req, res);
  if (!r) return;
  try {
    const body = req.body || {};
    const bicis = await O.bicisOperacion(r.id_reserva);
    const todos = await O.puntosTodos();
    const errs = [];
    const falla = [];
    for (const b of bicis) {
      const c = O.leerChecklist(body, b, O.puntosAplicables(todos, b));
      errs.push(...c.errs);
      if (c.global === 'FALLA') falla.push(b.codigo_inventario);
    }
    const liq = await O.calcularLiquidacion(r, bicis, body);
    errs.push(...liq.errs);
    if (!O.METODOS.includes(String(body.metodo || ''))) errs.push('Elige el método de pago/devolución.');
    if (errs.length) return pantallaDevolucion(req, res, r, { errores: errs, v: body, status: 400 });
    const ocultos = Object.entries(body).filter(([, val]) => typeof val === 'string');
    res.render('devolucion_resumen', { titulo: `Liquidación ${r.folio}`, r, bicis, liq, falla, body, ocultos });
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaDevolucion(req, res, r, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

// Paso 2: confirma (todo en una transacción; el servidor recalcula, no confía en la vista previa).
router.post('/mostrador/devolucion/:folio/confirmar', async (req, res) => {
  const r = await reservaParaDevolucion(req, res);
  if (!r) return;
  try {
    const { liq, aMantenimiento } = await O.devolver(req.session.user, r, req.body || {});
    const partes = [`Devolución registrada en ${r.sucursal_destino}.`];
    if (liq.minutos > O.TOLERANCIA_MIN) partes.push(`Retraso de ${liq.minutos} min: recargo ${U.money(liq.recargo)}.`);
    if (liq.danos > 0) partes.push(`Cargo por daños ${U.money(liq.danos)}.`);
    partes.push(liq.devolver > 0 ? `Depósito devuelto: ${U.money(liq.devolver)}.` : 'El depósito se retuvo completo.');
    if (liq.excedente > 0) partes.push(`Cobrar al cliente el excedente de ${U.money(liq.excedente)}.`);
    if (aMantenimiento.length) partes.push(`${aMantenimiento.join(', ')} pasa(n) a «En mantenimiento» (RN-14).`);
    U.flash(req, aMantenimiento.length || liq.excedente > 0 ? 'warn' : 'ok', partes.join(' '));
    res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`);
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaDevolucion(req, res, r, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

module.exports = router;
