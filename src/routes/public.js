const express = require('express');
const { query } = require('../db');
const { DIAS_ORDEN, DIAS_LABEL } = require('../util');

const router = express.Router();

const TIPOS_SQL = `
  SELECT t.id_tipo_bicicleta AS id, t.nombre_tipo, t.descripcion, t.uso_sugerido, t.edad_estatura_rec, t.es_electrica,
         tf.precio_hora, tf.precio_dia, tf.deposito_garantia,
         (SELECT MIN(b.url_fotografia) FROM bicicleta b WHERE b.id_tipo_bicicleta = t.id_tipo_bicicleta) AS foto,
         (SELECT COUNT(*) FROM bicicleta b JOIN estado_bicicleta e ON e.id_estado = b.id_estado
           WHERE b.id_tipo_bicicleta = t.id_tipo_bicicleta AND e.permite_reserva = 'S') AS unidades
    FROM tipo_bicicleta t
    LEFT JOIN tarifa tf ON tf.id_tipo_bicicleta = t.id_tipo_bicicleta
     AND tf.fecha_inicio_vigencia <= TRUNC(SYSDATE)
     AND (tf.fecha_fin_vigencia IS NULL OR tf.fecha_fin_vigencia >= TRUNC(SYSDATE))
   ORDER BY t.id_tipo_bicicleta`;

router.get('/', async (req, res) => {
  const tipos = await query(TIPOS_SQL);
  const sucursales = await query(`SELECT id_sucursal, nombre, barrio_colonia FROM sucursal WHERE activa = 'S' ORDER BY id_sucursal`);
  res.render('home', { titulo: 'Inicio', tipos, sucursales });
});

router.get('/catalogo', async (req, res) => {
  const tipos = await query(TIPOS_SQL);
  const temporadas = await query(
    `SELECT nombre_temporada, porcentaje_incremento, TO_CHAR(fecha_inicio, 'DD/MM/YYYY') AS ini, TO_CHAR(fecha_fin, 'DD/MM/YYYY') AS fin
       FROM temporada WHERE fecha_fin >= TRUNC(SYSDATE) ORDER BY fecha_inicio`);
  res.render('catalogo', { titulo: 'Catálogo y tarifas', tipos, temporadas });
});

router.get('/sucursales', async (req, res) => {
  const sucursales = await query(`SELECT * FROM sucursal WHERE activa = 'S' ORDER BY id_sucursal`);
  const horarios = await query(`SELECT id_sucursal, dia_semana, hora_apertura, hora_cierre FROM horario_sucursal`);
  for (const s of sucursales) {
    s.horarios = DIAS_ORDEN.map((d) => {
      const h = horarios.find((x) => x.id_sucursal === s.id_sucursal && x.dia_semana === d);
      return { dia: DIAS_LABEL[d], texto: h ? `${h.hora_apertura} – ${h.hora_cierre}` : 'Cerrado' };
    });
  }
  res.render('sucursales', { titulo: 'Sucursales y horarios', sucursales });
});

router.get('/politicas', (req, res) => res.render('politicas', { titulo: 'Políticas de renta y cancelación' }));

module.exports = router;
