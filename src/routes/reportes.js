// Tablero del administrador: reportes RF-09 con tablas, gráficas y alerta RN-15.
const express = require('express');
const { requireRole } = require('../middleware/auth');
const U = require('../util');
const R = require('../services/reportes');
const O = require('../services/operacion');

const router = express.Router();
router.use('/admin', requireRole('ADMIN'));

router.get('/admin', async (req, res) => {
  await O.marcarNoPresentadas();
  const def = await R.periodoPorDefecto();
  let desde = U.isIsoDate(String(req.query.desde || '')) ? String(req.query.desde) : def.desde;
  let hasta = U.isIsoDate(String(req.query.hasta || '')) ? String(req.query.hasta) : def.hasta;
  const errores = [];
  if (desde > hasta) { errores.push('La fecha inicial no puede ser posterior a la final; se usó el periodo por defecto.'); desde = def.desde; hasta = def.hasta; }
  const datos = await R.reportes(desde, hasta);
  const grafs = {
    mes: { labels: datos.porMes.map((x) => x.mes), valores: datos.porMes.map((x) => Number(x.ingresos)) },
    sucursal: { labels: datos.porSucursal.map((x) => x.sucursal), valores: datos.porSucursal.map((x) => Number(x.ingresos)) },
    tipo: { labels: datos.porTipo.map((x) => x.tipo), valores: datos.porTipo.map((x) => Number(x.ingresos)) },
    ocupacion: { labels: datos.ocupacion.map((x) => x.sucursal), valores: datos.ocupacion.map((x) => Number(x.ocupacion || 0)) },
    rentadas: { labels: datos.masRentadas.map((x) => x.codigo), valores: datos.masRentadas.map((x) => Number(x.rentas)) }
  };
  res.render('reportes', { titulo: 'Tablero', seccion: 'tablero', desde, hasta, errores, ...datos, grafs: JSON.stringify(grafs).replace(/</g, '\\u003c') });
});

module.exports = router;
