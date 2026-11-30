const express = require('express');
const { query } = require('../db');
const { requireLogin, requireRole } = require('../middleware/auth');
const U = require('../util');
const S = require('../services/reservas');

const router = express.Router();

router.get('/mis-reservas', requireRole('CLIENTE'), async (req, res) => {
  const reservas = await query(
    `SELECT r.folio, r.estado_reserva, so.nombre AS sucursal_origen, sd.nombre AS sucursal_destino,
            TO_CHAR(r.fecha_inicio_programada, 'DD/MM/YYYY HH24:MI') AS inicio_txt,
            TO_CHAR(r.fecha_fin_programada, 'DD/MM/YYYY HH24:MI') AS fin_txt, r.monto_total_estimado,
            (SELECT COUNT(*) FROM detalle_reserva d WHERE d.id_reserva = r.id_reserva) AS num_bicis
       FROM reserva r
       JOIN sucursal so ON so.id_sucursal = r.id_sucursal_origen
       JOIN sucursal sd ON sd.id_sucursal = r.id_sucursal_destino
      WHERE r.id_cliente = :id ORDER BY r.fecha_reserva DESC, r.id_reserva DESC`,
    { id: req.session.user.id });
  res.render('mis_reservas', { titulo: 'Mis reservas', reservas });
});

// El cliente solo ve sus reservas; el personal puede abrir cualquier comprobante.
async function reservaVisible(req, folio) {
  const r = await S.reservaPorFolio(folio);
  if (!r) return null;
  const u = req.session.user;
  if (u.rol === 'CLIENTE' && r.id_cliente !== u.id) return null;
  return r;
}

router.get('/mis-reservas/:folio', requireLogin, async (req, res) => {
  const r = await reservaVisible(req, req.params.folio);
  if (!r) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa reserva.' });
  const pagos = await S.pagosDeReserva(r.id_reserva);
  const pagado = await S.anticipoPagado(r.id_reserva);
  const reembolso = ['PENDIENTE_PAGO', 'CONFIRMADA'].includes(r.estado_reserva) ? S.reembolsoPara(r.horas_para_inicio, pagado) : null;
  res.render('reserva_detalle', { titulo: `Reserva ${r.folio}`, r, bicis: await S.bicisDeReserva(r.id_reserva), pagos, reembolso, pagado, CONCEPTOS: S.CONCEPTOS, EGRESOS: S.EGRESOS });
});

router.post('/mis-reservas/:folio/cancelar', requireRole('CLIENTE'), async (req, res) => {
  try {
    const reembolso = await S.cancelarReserva(req.session.user.id, req.params.folio);
    U.flash(req, 'ok', reembolso > 0 ? `Reserva cancelada. Se reembolsan ${U.money(reembolso)} de tu anticipo.` : 'Reserva cancelada.');
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    U.flash(req, 'error', m);
  }
  res.redirect(`/mis-reservas/${encodeURIComponent(req.params.folio)}`);
});

router.get('/mis-reservas/:folio/comprobante', requireLogin, async (req, res) => {
  const r = await reservaVisible(req, req.params.folio);
  if (!r) return res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'No encontramos esa reserva.' });
  if (r.estado_reserva === 'PENDIENTE_PAGO') {
    U.flash(req, 'warn', 'El comprobante se genera cuando se paga el anticipo.');
    return res.redirect(`/mis-reservas/${encodeURIComponent(r.folio)}`);
  }
  res.render('comprobante', { titulo: `Comprobante ${r.folio}`, r, bicis: await S.bicisDeReserva(r.id_reserva), pagos: await S.pagosDeReserva(r.id_reserva), CONCEPTOS: S.CONCEPTOS, EGRESOS: S.EGRESOS });
});

module.exports = router;
