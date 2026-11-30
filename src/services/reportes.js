// Reportes del administrador (RF-09). Todas las consultas usan variables de enlace.
const { query, queryOne } = require('../db');
const O = require('./operacion');

const D = (n) => `TO_DATE(:${n}, 'YYYY-MM-DD')`;
const COBROS = `('ANTICIPO','SALDO_RENTA','RECARGO_RETRASO','CARGO_DANO','PENALIZACION_CANCELACION')`;
const neto = (alias = 'p') => `SUM(CASE WHEN ${alias}.concepto IN ${COBROS} THEN ${alias}.monto WHEN ${alias}.concepto = 'REEMBOLSO_ANTICIPO' THEN -${alias}.monto ELSE 0 END)`;

async function periodoPorDefecto() {
  return queryOne(`SELECT TO_CHAR(ADD_MONTHS(TRUNC(SYSDATE), -12), 'YYYY-MM-DD') AS desde, TO_CHAR(TRUNC(SYSDATE), 'YYYY-MM-DD') AS hasta FROM dual`);
}

async function reportes(desde, hasta) {
  const p = { d: desde, h: hasta };
  const enPago = `p.fecha_pago >= ${D('d')} AND p.fecha_pago < ${D('h')} + 1`;
  const enInicio = `r.fecha_inicio_programada >= ${D('d')} AND r.fecha_inicio_programada < ${D('h')} + 1`;

  const [kpi, porMes, porSucursal, porTipo, masRentadas, menosRentadas, ocupacion, fallas, perdidas, retrasos, alerta, estados] = await Promise.all([
    queryOne(
      `SELECT NVL((SELECT ${neto()} FROM pago p WHERE ${enPago}), 0) AS ingresos,
              (SELECT COUNT(*) FROM reserva r WHERE r.estado_reserva = 'FINALIZADA' AND ${enInicio}) AS finalizadas,
              (SELECT COUNT(*) FROM reserva r WHERE r.estado_reserva = 'EN_CURSO') AS en_curso,
              (SELECT COUNT(*) FROM reserva r WHERE r.estado_reserva IN ('CANCELADA','NO_PRESENTADA') AND ${enInicio}) AS perdidas
         FROM dual`, p),
    query(`SELECT TO_CHAR(p.fecha_pago, 'YYYY-MM') AS mes, ${neto()} AS ingresos
             FROM pago p WHERE ${enPago} GROUP BY TO_CHAR(p.fecha_pago, 'YYYY-MM') ORDER BY 1`, p),
    query(`SELECT s.nombre AS sucursal, NVL(${neto()}, 0) AS ingresos
             FROM pago p JOIN reserva r ON r.id_reserva = p.id_reserva JOIN sucursal s ON s.id_sucursal = r.id_sucursal_origen
            WHERE ${enPago} GROUP BY s.nombre ORDER BY ingresos DESC`, p),
    query(`SELECT tb.nombre_tipo AS tipo, SUM(dr.subtotal_bicicleta) AS ingresos, COUNT(*) AS rentas
             FROM reserva r JOIN detalle_reserva dr ON dr.id_reserva = r.id_reserva
             JOIN bicicleta b ON b.id_bicicleta = dr.id_bicicleta JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
            WHERE r.estado_reserva = 'FINALIZADA' AND ${enInicio} GROUP BY tb.nombre_tipo ORDER BY ingresos DESC`, p),
    query(`SELECT b.codigo_inventario AS codigo, tb.nombre_tipo AS tipo, COUNT(r.id_reserva) AS rentas
             FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
             LEFT JOIN detalle_reserva dr ON dr.id_bicicleta = b.id_bicicleta
             LEFT JOIN reserva r ON r.id_reserva = dr.id_reserva AND r.estado_reserva IN ('EN_CURSO','FINALIZADA') AND ${enInicio}
            GROUP BY b.codigo_inventario, tb.nombre_tipo ORDER BY rentas DESC, b.codigo_inventario FETCH FIRST 5 ROWS ONLY`, p),
    query(`SELECT b.codigo_inventario AS codigo, tb.nombre_tipo AS tipo, COUNT(r.id_reserva) AS rentas
             FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
             JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado AND eb.nombre_estado <> 'Dada de baja'
             LEFT JOIN detalle_reserva dr ON dr.id_bicicleta = b.id_bicicleta
             LEFT JOIN reserva r ON r.id_reserva = dr.id_reserva AND r.estado_reserva IN ('EN_CURSO','FINALIZADA') AND ${enInicio}
            GROUP BY b.codigo_inventario, tb.nombre_tipo ORDER BY rentas ASC, b.codigo_inventario FETCH FIRST 5 ROWS ONLY`, p),
    query(`SELECT s.nombre AS sucursal, COUNT(DISTINCT b.id_bicicleta) AS flota, COUNT(DISTINCT r.id_reserva) AS reservas,
                  COUNT(DISTINCT CASE WHEN r.id_reserva IS NOT NULL THEN b.id_bicicleta END) AS rentadas,
                  ROUND(COUNT(DISTINCT CASE WHEN r.id_reserva IS NOT NULL THEN b.id_bicicleta END) / NULLIF(COUNT(DISTINCT b.id_bicicleta), 0) * 100, 1) AS ocupacion
             FROM sucursal s LEFT JOIN bicicleta b ON b.id_sucursal_actual = s.id_sucursal
             LEFT JOIN detalle_reserva dr ON dr.id_bicicleta = b.id_bicicleta
             LEFT JOIN reserva r ON r.id_reserva = dr.id_reserva AND r.estado_reserva IN ('CONFIRMADA','EN_CURSO','FINALIZADA') AND ${enInicio}
            WHERE s.activa = 'S' GROUP BY s.nombre ORDER BY s.nombre`, p),
    query(`SELECT * FROM (
             SELECT b.codigo_inventario AS codigo, tb.nombre_tipo AS tipo,
                    (SELECT COUNT(*) FROM detalle_revision d JOIN revision rv ON rv.id_revision = d.id_revision
                      WHERE rv.id_bicicleta = b.id_bicicleta AND d.estado_evaluacion = 'FALLA'
                        AND rv.fecha_revision >= ${D('d')} AND rv.fecha_revision < ${D('h')} + 1) AS fallas,
                    (SELECT NVL(SUM(m.costo_total), 0) FROM mantenimiento m WHERE m.id_bicicleta = b.id_bicicleta) AS costo_mant
               FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta)
            WHERE fallas > 0 OR costo_mant > 0 ORDER BY fallas DESC, costo_mant DESC FETCH FIRST 10 ROWS ONLY`, p),
    query(`SELECT r.folio, u.nombre || ' ' || u.apellido_paterno AS cliente, r.estado_reserva,
                  TO_CHAR(r.fecha_inicio_programada, 'DD/MM/YYYY') AS fecha, r.monto_total_estimado,
                  NVL(SUM(CASE WHEN pg.concepto IN ('ANTICIPO','PENALIZACION_CANCELACION') THEN pg.monto ELSE 0 END), 0)
                  - NVL(SUM(CASE WHEN pg.concepto = 'REEMBOLSO_ANTICIPO' THEN pg.monto ELSE 0 END), 0) AS retenido
             FROM reserva r JOIN usuario u ON u.id_usuario = r.id_cliente LEFT JOIN pago pg ON pg.id_reserva = r.id_reserva
            WHERE r.estado_reserva IN ('CANCELADA','NO_PRESENTADA') AND ${enInicio}
            GROUP BY r.folio, u.nombre, u.apellido_paterno, r.estado_reserva, r.fecha_inicio_programada, r.monto_total_estimado
            ORDER BY r.fecha_inicio_programada DESC FETCH FIRST 15 ROWS ONLY`, p),
    query(`SELECT r.folio, u.nombre || ' ' || u.apellido_paterno AS cliente, TO_CHAR(r.fecha_fin_programada, 'DD/MM/YYYY HH24:MI') AS programada,
                  TO_CHAR(r.fecha_devolucion_real, 'DD/MM/YYYY HH24:MI') AS devuelta,
                  ROUND((CAST(r.fecha_devolucion_real AS DATE) - CAST(r.fecha_fin_programada AS DATE)) * 1440) AS minutos,
                  NVL((SELECT SUM(pg.monto) FROM pago pg WHERE pg.id_reserva = r.id_reserva AND pg.concepto = 'RECARGO_RETRASO'), 0) AS recargo
             FROM reserva r JOIN usuario u ON u.id_usuario = r.id_cliente
            WHERE r.fecha_devolucion_real > r.fecha_fin_programada + INTERVAL '15' MINUTE
              AND r.fecha_devolucion_real >= ${D('d')} AND r.fecha_devolucion_real < ${D('h')} + 1
            ORDER BY minutos DESC FETCH FIRST 15 ROWS ONLY`, p),
    O.alertaSinRevision(),
    query(`SELECT eb.nombre_estado AS estado, COUNT(b.id_bicicleta) AS total
             FROM estado_bicicleta eb LEFT JOIN bicicleta b ON b.id_estado = eb.id_estado GROUP BY eb.nombre_estado, eb.id_estado ORDER BY eb.id_estado`)
  ]);
  return { kpi, porMes, porSucursal, porTipo, masRentadas, menosRentadas, ocupacion, fallas, perdidas, retrasos, alerta, estados };
}

module.exports = { periodoPorDefecto, reportes };
