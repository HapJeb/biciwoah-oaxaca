// Lógica de reservas compartida por las rutas. Todas las consultas usan variables de enlace.
const { query, queryOne, transaction, q, oracledb } = require('../db');
const { AppError, DIAS, DT_RE, round2 } = require('../util');

const F = `'YYYY-MM-DD"T"HH24:MI'`; // formato de <input type="datetime-local">
const TS = (name) => `TO_TIMESTAMP(:${name}, ${F})`;
const DT = (name) => `TO_DATE(:${name}, ${F})`;

const TARIFA_VIGENTE = (alias, ini) => `
  ${alias}.fecha_inicio_vigencia <= TRUNC(${DT(ini)})
  AND (${alias}.fecha_fin_vigencia IS NULL OR ${alias}.fecha_fin_vigencia >= TRUNC(${DT(ini)}))`;

// RN-05: recogida y devolución dentro del horario de la sucursal.
async function validarHorario(idSucursal, dtStr, etiqueta) {
  const [y, m, d] = dtStr.slice(0, 10).split('-').map(Number);
  const dia = DIAS[new Date(y, m - 1, d).getDay()];
  const hora = dtStr.slice(11, 16);
  const h = await queryOne(
    `SELECT s.nombre, h.hora_apertura, h.hora_cierre
       FROM sucursal s LEFT JOIN horario_sucursal h ON h.id_sucursal = s.id_sucursal AND h.dia_semana = :dia
      WHERE s.id_sucursal = :id AND s.activa = 'S'`,
    { id: Number(idSucursal), dia }
  );
  if (!h) return `La sucursal elegida (${etiqueta}) no existe o está inactiva.`;
  if (!h.hora_apertura) return `La sucursal ${h.nombre} no abre el día elegido (${etiqueta}).`;
  if (hora < h.hora_apertura || hora > h.hora_cierre) {
    return `${etiqueta}: ${h.nombre} atiende de ${h.hora_apertura} a ${h.hora_cierre} ese día.`;
  }
  return null;
}

// Validaciones previas a buscar/cotizar (RN-04 y RN-05). El procedimiento vuelve a validar.
async function validarBusqueda(f) {
  const errs = [];
  if (!DT_RE.test(f.inicio || '') || !DT_RE.test(f.fin || '')) {
    return ['Indica la fecha y hora de inicio y de fin.'];
  }
  if (!f.origen || !f.destino) return ['Elige la sucursal de recogida y la de devolución.'];
  let d;
  try {
    d = await queryOne(
      `SELECT (${DT('fin')} - ${DT('ini')}) * 24 AS horas, (${DT('ini')} - SYSDATE) AS dias FROM dual`,
      { ini: f.inicio, fin: f.fin }
    );
  } catch (e) {
    return ['Fecha u hora no válida.'];
  }
  if (d.dias < -0.01) errs.push('La fecha y hora de inicio ya pasó.');
  if (d.horas < 1) errs.push('La duración mínima de renta es de 1 hora (el fin debe ser posterior al inicio).');
  if (d.horas > 168) errs.push('La duración máxima de renta es de 7 días.');
  if (d.dias > 60) errs.push('Solo se puede reservar con un máximo de 60 días de anticipación.');
  if (!errs.length) {
    const e1 = await validarHorario(f.origen, f.inicio, 'Recogida');
    const e2 = await validarHorario(f.destino, f.fin, 'Devolución');
    if (e1) errs.push(e1);
    if (e2) errs.push(e2);
  }
  return errs;
}

// Consulta 1 del PDF: bicicletas disponibles sin traslape, con el costo de fn_calcular_costo.
async function buscarDisponibles(f) {
  const binds = { ini: f.inicio, fin: f.fin, origen: Number(f.origen) };
  let filtroTipo = '';
  if (f.tipo) { filtroTipo = 'AND b.id_tipo_bicicleta = :tipo'; binds.tipo = Number(f.tipo); }
  return query(
    `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, b.marca, b.modelo, b.color, b.talla_cuadro,
            b.rodada, b.autonomia_km, b.url_fotografia,
            tf.precio_hora, tf.precio_dia, tf.deposito_garantia,
            CASE WHEN tf.id_tarifa IS NOT NULL
                 THEN fn_calcular_costo(b.id_tipo_bicicleta, ${TS('ini')}, ${TS('fin')}) END AS costo
       FROM bicicleta b
       JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
       JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
       LEFT JOIN tarifa tf ON tf.id_tipo_bicicleta = b.id_tipo_bicicleta AND ${TARIFA_VIGENTE('tf', 'ini')}
      WHERE b.id_sucursal_actual = :origen
        AND eb.permite_reserva = 'S'
        ${filtroTipo}
        AND NOT EXISTS (
              SELECT 1 FROM detalle_reserva dr JOIN reserva r ON r.id_reserva = dr.id_reserva
               WHERE dr.id_bicicleta = b.id_bicicleta
                 AND r.estado_reserva IN ('PENDIENTE_PAGO','CONFIRMADA','EN_CURSO')
                 AND ${TS('ini')} < r.fecha_fin_programada
                 AND ${TS('fin')} > r.fecha_inicio_programada)
      ORDER BY tb.nombre_tipo, b.codigo_inventario`,
    binds
  );
}

function normalizarIds(ids) {
  const arr = [].concat(ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(arr)];
}

// Cotización desglosada (RN-06, RN-07, RN-08, RN-09). El costo sale de fn_calcular_costo.
async function cotizar(f, idsRaw) {
  const ids = normalizarIds(idsRaw);
  if (ids.length < 1) throw new AppError('Selecciona al menos una bicicleta.');
  if (ids.length > 5) throw new AppError('Una reserva puede incluir como máximo 5 bicicletas.');
  const lineas = [];
  for (const id of ids) {
    const l = await queryOne(
      `SELECT b.id_bicicleta, b.codigo_inventario, b.marca, b.modelo, b.color, tb.nombre_tipo,
              tf.precio_hora, tf.precio_dia, tf.deposito_garantia,
              fn_calcular_costo(b.id_tipo_bicicleta, ${TS('ini')}, ${TS('fin')}) AS costo_total
         FROM bicicleta b
         JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
         JOIN tarifa tf ON tf.id_tipo_bicicleta = b.id_tipo_bicicleta AND ${TARIFA_VIGENTE('tf', 'ini')}
        WHERE b.id_bicicleta = :id AND b.id_sucursal_actual = :origen`,
      { id, origen: Number(f.origen), ini: f.inicio, fin: f.fin }
    );
    if (!l) throw new AppError('Una de las bicicletas elegidas ya no está en la sucursal de recogida.');
    lineas.push(l);
  }
  const temp = await queryOne(
    `SELECT id_temporada, nombre_temporada, porcentaje_incremento FROM temporada
      WHERE TRUNC(${DT('ini')}) BETWEEN fecha_inicio AND fecha_fin FETCH FIRST 1 ROWS ONLY`,
    { ini: f.inicio }
  );
  const pct = temp ? Number(temp.porcentaje_incremento) : 0;
  let total = 0, subtotal = 0, incremento = 0, deposito = 0;
  for (const l of lineas) {
    l.subtotal = round2(l.costo_total / (1 + pct / 100));
    l.incremento = round2(l.costo_total - l.subtotal);
    total += Number(l.costo_total); subtotal += l.subtotal; incremento += l.incremento; deposito += Number(l.deposito_garantia);
  }
  total = round2(total);
  const anticipo = round2(total * 0.30);
  return { ids, lineas, temp, pct, subtotal: round2(subtotal), incremento: round2(incremento), total, deposito: round2(deposito), anticipo, saldo: round2(total - anticipo) };
}

// Crea la reserva con sp_crear_reserva (1.ª bicicleta) y sp_agregar_bicicleta_reserva (las demás).
async function crearReserva(idCliente, f, idsRaw) {
  const ids = normalizarIds(idsRaw);
  if (ids.length < 1 || ids.length > 5) throw new AppError('Selecciona de 1 a 5 bicicletas.');
  const errs = await validarBusqueda(f);
  if (errs.length) throw new AppError(errs[0]);
  const ok = await queryOne(
    `SELECT COUNT(*) AS n FROM bicicleta WHERE id_sucursal_actual = :o AND id_bicicleta IN (${ids.map((_, i) => ':b' + i).join(',')})`,
    Object.assign({ o: Number(f.origen) }, ...ids.map((id, i) => ({ ['b' + i]: id })))
  );
  if (ok.n !== ids.length) throw new AppError('Una de las bicicletas elegidas no está en la sucursal de recogida.');

  for (let intento = 1; intento <= 3; intento++) {
    try {
      return await transaction(async (conn) => {
        const r = await conn.execute(
          `BEGIN sp_crear_reserva(:cli, :bici, :so, :sd, ${TS('ini')}, ${TS('fin')}, :folio); END;`,
          {
            cli: idCliente, bici: ids[0], so: Number(f.origen), sd: Number(f.destino), ini: f.inicio, fin: f.fin,
            folio: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 20 }
          }
        );
        const folio = r.outBinds.folio;
        if (ids.length > 1) {
          const [{ id_reserva }] = await q(conn, `SELECT id_reserva FROM reserva WHERE folio = :f`, { f: folio });
          for (const b of ids.slice(1)) {
            await conn.execute(`BEGIN sp_agregar_bicicleta_reserva(:r, :b); END;`, { r: id_reserva, b });
          }
        }
        return folio;
      });
    } catch (err) {
      if (/UQ_RESERVA_FOLIO/i.test(String(err.message)) && intento < 3) continue; // folio repetido: reintentar
      throw err;
    }
  }
}

const RESERVA_COLS = `
  r.id_reserva, r.folio, r.id_cliente, r.estado_reserva, r.id_sucursal_origen, r.id_sucursal_destino,
  so.nombre AS sucursal_origen, sd.nombre AS sucursal_destino,
  TO_CHAR(r.fecha_inicio_programada, 'DD/MM/YYYY HH24:MI') AS inicio_txt,
  TO_CHAR(r.fecha_fin_programada, 'DD/MM/YYYY HH24:MI') AS fin_txt,
  TO_CHAR(r.fecha_reserva, 'DD/MM/YYYY HH24:MI') AS creada_txt,
  TO_CHAR(r.fecha_entrega_real, 'DD/MM/YYYY HH24:MI') AS entrega_txt,
  TO_CHAR(r.fecha_devolucion_real, 'DD/MM/YYYY HH24:MI') AS devolucion_txt,
  r.monto_subtotal, r.monto_incremento_temp, r.monto_total_estimado,
  ROUND(r.monto_total_estimado * 0.30, 2) AS anticipo_requerido,
  t.nombre_temporada, t.porcentaje_incremento,
  ROUND((CAST(r.fecha_inicio_programada AS DATE) - SYSDATE) * 24, 2) AS horas_para_inicio`;

async function reservaPorFolio(folio) {
  return queryOne(
    `SELECT ${RESERVA_COLS}, u.nombre || ' ' || u.apellido_paterno AS cliente, u.email AS cliente_email,
            u.telefono AS cliente_telefono, u.tipo_identificacion, u.numero_identificacion, u.pais_origen
       FROM reserva r
       JOIN usuario u ON u.id_usuario = r.id_cliente
       JOIN sucursal so ON so.id_sucursal = r.id_sucursal_origen
       JOIN sucursal sd ON sd.id_sucursal = r.id_sucursal_destino
       LEFT JOIN temporada t ON t.id_temporada = r.id_temporada
      WHERE r.folio = :folio`,
    { folio }
  );
}

const bicisDeReserva = (idReserva) => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, b.marca, b.modelo, b.color, tb.nombre_tipo,
          dr.precio_hora_aplicado, dr.precio_dia_aplicado, dr.deposito_aplicado, dr.subtotal_bicicleta
     FROM detalle_reserva dr
     JOIN bicicleta b ON b.id_bicicleta = dr.id_bicicleta
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
    WHERE dr.id_reserva = :id ORDER BY b.codigo_inventario`, { id: idReserva });

const pagosDeReserva = (idReserva) => query(
  `SELECT id_pago, TO_CHAR(fecha_pago, 'DD/MM/YYYY HH24:MI') AS fecha_txt, monto, metodo_pago, concepto, referencia
     FROM pago WHERE id_reserva = :id ORDER BY fecha_pago, id_pago`, { id: idReserva });

const EGRESOS = ['DEVOLUCION_DEPOSITO', 'REEMBOLSO_ANTICIPO'];
const CONCEPTOS = {
  ANTICIPO: 'Anticipo', SALDO_RENTA: 'Saldo de renta', DEPOSITO: 'Depósito en garantía',
  DEVOLUCION_DEPOSITO: 'Devolución de depósito', RECARGO_RETRASO: 'Recargo por retraso',
  CARGO_DANO: 'Cargo por daños', PENALIZACION_CANCELACION: 'Penalización por cancelación', REEMBOLSO_ANTICIPO: 'Reembolso de anticipo'
};

function validarTarjeta(b) {
  const errs = [];
  const titular = String(b.titular || '').trim();
  const numero = String(b.numero || '').replace(/[\s-]/g, '');
  const venc = String(b.vencimiento || '').trim();
  const cvv = String(b.cvv || '').trim();
  if (titular.length < 3) errs.push('Escribe el nombre del titular.');
  if (!/^\d{13,19}$/.test(numero)) errs.push('El número de tarjeta debe tener entre 13 y 19 dígitos.');
  const m = venc.match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!m) errs.push('El vencimiento debe tener el formato MM/AA.');
  else {
    const hoy = new Date();
    const y = 2000 + Number(m[2]);
    if (y < hoy.getFullYear() || (y === hoy.getFullYear() && Number(m[1]) < hoy.getMonth() + 1)) errs.push('La tarjeta está vencida.');
  }
  if (!/^\d{3,4}$/.test(cvv)) errs.push('El CVV debe tener 3 o 4 dígitos.');
  return { errs, ultimos4: numero.slice(-4) };
}

// Pago simulado del anticipo (30 %): nunca se guarda el número completo ni el CVV.
async function pagarAnticipo(idCliente, folio, ultimos4) {
  return transaction(async (conn) => {
    const [r] = await q(conn,
      `SELECT id_reserva, estado_reserva, ROUND(monto_total_estimado * 0.30, 2) AS anticipo
         FROM reserva WHERE folio = :f AND id_cliente = :u FOR UPDATE`, { f: folio, u: idCliente });
    if (!r) throw new AppError('No se encontró la reserva.');
    if (r.estado_reserva !== 'PENDIENTE_PAGO') throw new AppError('Esta reserva ya no está pendiente de pago.');
    await conn.execute(
      `INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia)
       VALUES (:r, :m, 'TARJETA', 'ANTICIPO', :ref)`,
      { r: r.id_reserva, m: r.anticipo, ref: `Tarjeta simulada **** ${ultimos4}` });
    await conn.execute(`UPDATE reserva SET estado_reserva = 'CONFIRMADA' WHERE id_reserva = :r`, { r: r.id_reserva });
    return r.anticipo;
  });
}

// RN-10: con 24 h o más de anticipación se reembolsa el 100 % del anticipo; con menos, solo el 50 %.
function reembolsoPara(horasParaInicio, anticipoPagado) {
  const pct = horasParaInicio >= 24 ? 1 : 0.5;
  return { pct, monto: round2(anticipoPagado * pct) };
}

async function anticipoPagado(idReserva) {
  const r = await queryOne(
    `SELECT NVL(SUM(CASE WHEN concepto = 'ANTICIPO' THEN monto END), 0)
          - NVL(SUM(CASE WHEN concepto = 'REEMBOLSO_ANTICIPO' THEN monto END), 0) AS neto
       FROM pago WHERE id_reserva = :id`, { id: idReserva });
  return Number(r.neto);
}

async function cancelarReserva(idCliente, folio) {
  return transaction(async (conn) => {
    const [r] = await q(conn,
      `SELECT id_reserva, estado_reserva, ROUND((CAST(fecha_inicio_programada AS DATE) - SYSDATE) * 24, 2) AS horas
         FROM reserva WHERE folio = :f AND id_cliente = :u FOR UPDATE`, { f: folio, u: idCliente });
    if (!r) throw new AppError('No se encontró la reserva.');
    if (!['PENDIENTE_PAGO', 'CONFIRMADA'].includes(r.estado_reserva)) throw new AppError('Esta reserva ya no se puede cancelar.');
    let reembolso = 0;
    if (r.estado_reserva === 'CONFIRMADA') {
      const [p] = await q(conn,
        `SELECT NVL(SUM(monto), 0) AS pagado FROM pago WHERE id_reserva = :id AND concepto = 'ANTICIPO'`, { id: r.id_reserva });
      reembolso = reembolsoPara(r.horas, Number(p.pagado)).monto;
      if (reembolso > 0) {
        await conn.execute(
          `INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia)
           VALUES (:r, :m, 'TARJETA', 'REEMBOLSO_ANTICIPO', :ref)`,
          { r: r.id_reserva, m: reembolso, ref: r.horas >= 24 ? 'Cancelación con 24 h o más: reembolso 100 %' : 'Cancelación con menos de 24 h: reembolso 50 %' });
      }
    }
    await conn.execute(`UPDATE reserva SET estado_reserva = 'CANCELADA' WHERE id_reserva = :r`, { r: r.id_reserva });
    return reembolso;
  });
}

module.exports = {
  F, TS, DT, validarHorario, validarBusqueda, buscarDisponibles, cotizar, crearReserva, normalizarIds,
  reservaPorFolio, bicisDeReserva, pagosDeReserva, validarTarjeta, pagarAnticipo, reembolsoPara, anticipoPagado,
  cancelarReserva, EGRESOS, CONCEPTOS, RESERVA_COLS
};
