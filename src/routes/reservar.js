const express = require('express');
const { query, queryOne } = require('../db');
const { requireRole } = require('../middleware/auth');
const U = require('../util');
const S = require('../services/reservas');
const O = require('../services/operacion');

const router = express.Router();
const soloCliente = requireRole('CLIENTE');

const catalogos = async () => ({
  tipos: await query(`SELECT id_tipo_bicicleta AS id, nombre_tipo FROM tipo_bicicleta ORDER BY id_tipo_bicicleta`),
  sucursales: await query(`SELECT id_sucursal AS id, nombre FROM sucursal WHERE activa = 'S' ORDER BY id_sucursal`)
});

const filtros = (src) => ({
  inicio: U.str(src.inicio, 16), fin: U.str(src.fin, 16), tipo: U.str(src.tipo, 5), origen: U.str(src.origen, 5), destino: U.str(src.destino, 5)
});

// Búsqueda de disponibilidad (pública: un visitante puede consultar, pero reservar exige iniciar sesión).
router.get('/reservar', async (req, res) => {
  const cat = await catalogos();
  const f = filtros(req.query);
  let resultados = null, errores = [];
  if (req.query.buscar) {
    await O.marcarNoPresentadas(); // RN-11: libera bicicletas de reservas vencidas
    errores = await S.validarBusqueda(f);
    if (!errores.length) {
      try { resultados = await S.buscarDisponibles(f); }
      catch (err) { const m = U.friendlyError(err); if (!m) throw err; errores = [m]; }
    }
  }
  const ahora = await queryOne(`SELECT TO_CHAR(SYSDATE, 'YYYY-MM-DD"T"HH24:MI') AS ahora FROM dual`);
  res.render('reservar_buscar', { titulo: 'Reservar una bicicleta', ...cat, f, resultados, errores, ahora: ahora.ahora });
});

// Paso 2: cotización desglosada (llama a fn_calcular_costo).
router.post('/reservar/cotizar', soloCliente, async (req, res) => {
  const f = filtros(req.body);
  const bicis = S.normalizarIds(req.body.bicis);
  try {
    const errs = await S.validarBusqueda(f);
    if (errs.length) throw new U.AppError(errs[0]);
    const cot = await S.cotizar(f, bicis);
    const cat = await catalogos();
    const nombre = (arr, id) => (arr.find((x) => String(x.id) === String(id)) || {}).nombre;
    res.render('reservar_cotizacion', { titulo: 'Cotización', f, cot, origenNombre: nombre(cat.sucursales, f.origen), destinoNombre: nombre(cat.sucursales, f.destino) });
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    U.flash(req, 'error', m);
    res.redirect('/reservar?buscar=1&' + new URLSearchParams(f).toString());
  }
});

// Paso 3: crear la reserva (sp_crear_reserva) en estado PENDIENTE_PAGO.
router.post('/reservar/confirmar', soloCliente, async (req, res) => {
  const f = filtros(req.body);
  const bicis = S.normalizarIds(req.body.bicis);
  try {
    const folio = await S.crearReserva(req.session.user.id, f, bicis);
    U.flash(req, 'ok', `Reserva ${folio} creada. Paga el anticipo para confirmarla.`);
    res.redirect(`/reservar/pago/${encodeURIComponent(folio)}`);
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    U.flash(req, 'error', m);
    res.redirect('/reservar?buscar=1&' + new URLSearchParams(f).toString());
  }
});

async function reservaDelCliente(req, folio) {
  const r = await S.reservaPorFolio(folio);
  return r && r.id_cliente === req.session.user.id ? r : null;
}

router.get('/reservar/pago/:folio', soloCliente, async (req, res) => {
  const r = await reservaDelCliente(req, req.params.folio);
  if (!r) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa reserva.' });
  if (r.estado_reserva !== 'PENDIENTE_PAGO') return res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`);
  res.render('reservar_pago', { titulo: 'Pago del anticipo', r, bicis: await S.bicisDeReserva(r.id_reserva), errores: [], v: {} });
});

router.post('/reservar/pago/:folio', soloCliente, async (req, res) => {
  const r = await reservaDelCliente(req, req.params.folio);
  if (!r) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa reserva.' });
  const { errs, ultimos4 } = S.validarTarjeta(req.body || {});
  if (!errs.length) {
    try {
      await S.pagarAnticipo(req.session.user.id, r.folio, ultimos4);
      U.flash(req, 'ok', 'Pago recibido. ¡Tu reserva está confirmada!');
      return res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}/comprobante`);
    } catch (err) {
      const m = U.friendlyError(err);
      if (!m) throw err;
      errs.push(m);
    }
  }
  res.status(400).render('reservar_pago', {
    titulo: 'Pago del anticipo', r, bicis: await S.bicisDeReserva(r.id_reserva), errores: errs,
    v: { titular: U.str(req.body.titular, 60), vencimiento: U.str(req.body.vencimiento, 5) }
  });
});

module.exports = router;
