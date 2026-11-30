// Taller: bicicletas en revisión / mantenimiento, órdenes y revisiones periódicas.
const express = require('express');
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');
const U = require('../util');
const O = require('../services/operacion');

const router = express.Router();
router.use('/taller', requireRole('EMPLEADO', 'ADMIN'));

router.get('/taller', async (req, res) => {
  const [abiertas, cerradas, sinOrden, otras, alerta] = await Promise.all([
    O.ordenesAbiertas(), O.ordenesCerradas(), O.sinOrden(), O.enRevisionOFuera(), O.alertaSinRevision()
  ]);
  res.render('taller', { titulo: 'Taller', abiertas, cerradas, sinOrden, otras, alerta });
});

async function pantallaNueva(req, res, { errores = [], v = {}, status = 200 } = {}) {
  const bicis = await query(
    `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, eb.nombre_estado AS estado
       FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
      WHERE eb.nombre_estado NOT IN ('En renta', 'Dada de baja')
        AND NOT EXISTS (SELECT 1 FROM mantenimiento m WHERE m.id_bicicleta = b.id_bicicleta AND m.estado_orden = 'EN_PROCESO')
      ORDER BY b.codigo_inventario`);
  const sel = Number(v.id_bicicleta || req.query.bici) || null;
  let fallas = [];
  if (sel) {
    const r = await query(`SELECT MAX(id_revision) AS id FROM revision WHERE id_bicicleta = :b AND resultado_global = 'FALLA'`, { b: sel });
    fallas = await O.fallasDeRevision(r[0] && r[0].id);
  }
  res.status(status).render('taller_orden_nueva', { titulo: 'Nueva orden de mantenimiento', bicis, sel, fallas, errores, v });
}

router.get('/taller/orden/nueva', (req, res) => pantallaNueva(req, res));

router.post('/taller/orden', async (req, res) => {
  try {
    const id = await O.abrirOrden(req.session.user, req.body || {});
    U.flash(req, 'ok', `Orden #${id} abierta.`);
    res.redirect(`/taller/orden/${id}`);
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaNueva(req, res, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

async function pantallaOrden(req, res, id, { errores = [], v = {}, status = 200 } = {}) {
  const o = Number.isInteger(id) ? await O.ordenPorId(id) : null;
  if (!o) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa orden.' });
  const fallas = await O.fallasDeRevision(o.id_revision_origen);
  res.status(status).render('taller_orden', { titulo: `Orden #${id}`, o, fallas, errores, v: Object.keys(v).length ? v : { fecha_fin: o.hoy, resultado: 'REPARADA' } });
}

router.get('/taller/orden/:id', (req, res) => pantallaOrden(req, res, Number(req.params.id)));

router.post('/taller/orden/:id/cerrar', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa orden.' });
  try {
    const destino = await O.cerrarOrden(req.session.user, id, req.body || {});
    U.flash(req, 'ok', `Orden #${id} cerrada. La bicicleta queda en «${destino}».`);
    res.redirect('/taller');
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaOrden(req, res, id, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

// Revisión periódica (RN-15).
const biciDeRuta = (req) => (/^\d+$/.test(req.params.id) ? O.biciBasica(Number(req.params.id)) : null);
async function pantallaRevision(req, res, { errores = [], v = {}, status = 200 } = {}) {
  const b = await biciDeRuta(req);
  if (!b) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa bicicleta.' });
  b.puntos = O.puntosAplicables(await O.puntosTodos(), b);
  res.status(status).render('taller_revision', { titulo: `Revisión ${b.codigo_inventario}`, b, errores, v, RESULTADO_LABEL: O.RESULTADO_LABEL });
}

router.get('/taller/revision/:id', (req, res) => pantallaRevision(req, res));

router.post('/taller/revision/:id', async (req, res) => {
  const b = await biciDeRuta(req);
  if (!b) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa bicicleta.' });
  b.puntos = O.puntosAplicables(await O.puntosTodos(), b);
  try {
    const global = await O.revisionPeriodica(req.session.user, b, req.body || {});
    U.flash(req, global === 'FALLA' ? 'warn' : 'ok',
      global === 'FALLA' ? `Revisión registrada: ${b.codigo_inventario} presenta falla y pasa a mantenimiento (RN-14).` : `Revisión periódica de ${b.codigo_inventario} registrada.`);
    res.redirect('/taller');
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    await pantallaRevision(req, res, { errores: err.lista || [m], v: req.body || {}, status: 400 });
  }
});

module.exports = router;
