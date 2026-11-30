// Operación de sucursal: entrega, devolución, checklist, taller y estados de bicicleta.
// Todas las consultas usan variables de enlace y las operaciones de varios pasos van en una sola transacción.
const { query, queryOne, run, transaction, q, oracledb } = require('../db');
const { AppError, DT_RE, round2, str, parseMonto, parseEntero } = require('../util');
const { TS, anticipoPagado } = require('./reservas');

const METODOS = ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'];
const RESULTADOS = ['CORRECTO', 'REQUIERE_AJUSTE', 'FALLA'];
const RESULTADO_LABEL = { CORRECTO: 'Correcto', REQUIERE_AJUSTE: 'Requiere ajuste', FALLA: 'Falla' };
const TOLERANCIA_MIN = 15;      // RN-12
const RECARGO_PCT = 0.5;        // RN-12: tarifa por hora + 50 %

// ---------------------------------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------------------------------

// RN-11: la reserva confirmada que no se recoge 60 min después del inicio pasa a No presentada.
// El anticipo se conserva completo (no se genera reembolso) y la bicicleta queda libre porque
// el traslape solo cuenta reservas Pendiente de pago / Confirmada / En curso.
async function marcarNoPresentadas() {
  const r = await run(
    `UPDATE reserva SET estado_reserva = 'NO_PRESENTADA'
      WHERE estado_reserva = 'CONFIRMADA'
        AND fecha_inicio_programada + INTERVAL '60' MINUTE < SYSTIMESTAMP`);
  return r.rowsAffected || 0;
}

// Empleado que opera: el admin también tiene ficha de empleado en el modelo.
function empleadoId(user) {
  if (!user || !user.id_empleado) throw new AppError('Tu cuenta no tiene una ficha de empleado; pide al administrador que la registre.');
  return user.id_empleado;
}

// Un empleado solo opera en su sucursal; el administrador puede operar en cualquiera.
function puedeOperar(user, idSucursal) {
  return user.rol === 'ADMIN' || Number(user.id_sucursal) === Number(idSucursal);
}

const estadoId = async (conn, nombre) => {
  const [e] = await q(conn, `SELECT id_estado FROM estado_bicicleta WHERE nombre_estado = :n`, { n: nombre });
  if (!e) throw new AppError(`El estado «${nombre}» no existe en el catálogo.`);
  return e.id_estado;
};

// El trigger trg_historial_estado_bici inserta la fila del historial sin responsable ni motivo;
// aquí se completa la fila más reciente de esa bicicleta (requiere el GRANT de 05_cambios_modelo.sql).
async function completarHistorial(conn, idBici, idEmpleado, motivo) {
  await conn.execute(
    `UPDATE historial_estado_bicicleta
        SET id_empleado_responsable = :emp, justificacion = :mot
      WHERE id_historial = (SELECT MAX(id_historial) FROM historial_estado_bicicleta WHERE id_bicicleta = :b)`,
    { emp: idEmpleado, mot: String(motivo).slice(0, 250), b: idBici });
}

// Cambia el estado de una bicicleta (el trigger registra el historial) y deja responsable + motivo.
async function cambiarEstado(conn, idBici, nombreEstado, idEmpleado, motivo) {
  const nuevo = await estadoId(conn, nombreEstado);
  const [b] = await q(conn, `SELECT id_estado FROM bicicleta WHERE id_bicicleta = :id FOR UPDATE`, { id: idBici });
  if (!b) throw new AppError('La bicicleta no existe.');
  if (b.id_estado === nuevo) return false;
  await conn.execute(`UPDATE bicicleta SET id_estado = :e WHERE id_bicicleta = :id`, { e: nuevo, id: idBici });
  await completarHistorial(conn, idBici, idEmpleado, motivo);
  return true;
}

const estadoActual = async (conn, idBici) => {
  const [r] = await q(conn,
    `SELECT eb.nombre_estado, b.id_sucursal_actual FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
      WHERE b.id_bicicleta = :id`, { id: idBici });
  return r;
};

// ---------------------------------------------------------------------------------------------
// Checklist (Anexo C)
// ---------------------------------------------------------------------------------------------

const puntosTodos = () => query(`SELECT id_punto, nombre_punto, descripcion, aplica_a, es_critico FROM punto_inspeccion ORDER BY id_punto`);

// CON_CAMBIOS aplica a todas menos las infantiles; ELECTRICA solo a bicicletas con asistencia.
function puntosAplicables(todos, bici) {
  return todos.filter((p) =>
    p.aplica_a === 'TODAS' ||
    (p.aplica_a === 'CON_CAMBIOS' && bici.nombre_tipo !== 'Infantil') ||
    (p.aplica_a === 'ELECTRICA' && bici.es_electrica === 'S'));
}

// Lee el formulario del checklist de una bicicleta. Campos: r_<bici>_<punto>, o_<bici>_<punto>, bat_<bici>, obsg_<bici>.
function leerChecklist(body, bici, puntos) {
  const errs = [];
  const items = [];
  for (const p of puntos) {
    const est = String(body[`r_${bici.id_bicicleta}_${p.id_punto}`] || '');
    const obs = str(body[`o_${bici.id_bicicleta}_${p.id_punto}`], 200);
    if (!RESULTADOS.includes(est)) { errs.push(`${bici.codigo_inventario}: evalúa «${p.nombre_punto}».`); continue; }
    if (est === 'FALLA' && obs.length < 3) errs.push(`${bici.codigo_inventario}: describe la falla en «${p.nombre_punto}».`);
    items.push({ id_punto: p.id_punto, nombre_punto: p.nombre_punto, estado: est, obs: obs || null });
  }
  let bateria = null;
  if (bici.es_electrica === 'S') {
    bateria = parseEntero(body[`bat_${bici.id_bicicleta}`], 0, 100);
    if (bateria === null) errs.push(`${bici.codigo_inventario}: indica el porcentaje de batería (0 a 100).`);
  }
  const global = items.some((i) => i.estado === 'FALLA') ? 'FALLA'
    : items.some((i) => i.estado === 'REQUIERE_AJUSTE') ? 'CON_AJUSTES' : 'APROBADA';
  return { items, bateria, global, obsGeneral: str(body[`obsg_${bici.id_bicicleta}`], 300) || null, errs };
}

// Inserta revision + detalle_revision. Si algún punto es FALLA, el trigger trg_falla_a_mantenimiento
// pasa la bicicleta a «En mantenimiento» (RN-14).
async function insertarRevision(conn, { idReserva, idBici, idEmpleado, tipo, chk }) {
  const r = await conn.execute(
    `INSERT INTO revision (id_reserva, id_bicicleta, id_empleado, tipo_revision, porcentaje_bateria, resultado_global, observaciones_generales)
     VALUES (:res, :b, :emp, :t, :bat, :g, :o) RETURNING id_revision INTO :id`,
    {
      res: idReserva, b: idBici, emp: idEmpleado, t: tipo, bat: chk.bateria, g: chk.global, o: chk.obsGeneral,
      id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
    });
  const idRev = r.outBinds.id[0];
  for (const it of chk.items) {
    await conn.execute(
      `INSERT INTO detalle_revision (id_revision, id_punto, estado_evaluacion, observacion) VALUES (:r, :p, :e, :o)`,
      { r: idRev, p: it.id_punto, e: it.estado, o: it.obs });
  }
  return idRev;
}

// ---------------------------------------------------------------------------------------------
// Consultas de apoyo para mostrador
// ---------------------------------------------------------------------------------------------

const bicisOperacion = (idReserva) => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, b.marca, b.modelo, b.color, tb.nombre_tipo, tb.es_electrica,
          eb.nombre_estado AS estado_actual, b.id_sucursal_actual, s.nombre AS sucursal_actual,
          dr.precio_hora_aplicado, dr.precio_dia_aplicado, dr.deposito_aplicado, dr.subtotal_bicicleta
     FROM detalle_reserva dr
     JOIN bicicleta b ON b.id_bicicleta = dr.id_bicicleta
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
     JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
    WHERE dr.id_reserva = :id ORDER BY b.codigo_inventario`, { id: idReserva });

// Bicicletas del mismo tipo, en la sucursal de recogida, libres en el horario de esta reserva (para reemplazar una con falla).
const alternativas = (reserva, bici) => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, b.marca, b.modelo, b.color
     FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
    WHERE b.id_tipo_bicicleta = (SELECT id_tipo_bicicleta FROM bicicleta WHERE id_bicicleta = :bici)
      AND b.id_sucursal_actual = :suc AND eb.permite_reserva = 'S'
      AND NOT EXISTS (
            SELECT 1 FROM detalle_reserva d JOIN reserva r ON r.id_reserva = d.id_reserva
             WHERE d.id_bicicleta = b.id_bicicleta AND r.id_reserva <> :res
               AND r.estado_reserva IN ('PENDIENTE_PAGO','CONFIRMADA','EN_CURSO')
               AND r.fecha_inicio_programada < (SELECT fecha_fin_programada FROM reserva WHERE id_reserva = :res)
               AND r.fecha_fin_programada > (SELECT fecha_inicio_programada FROM reserva WHERE id_reserva = :res))
    ORDER BY b.codigo_inventario`,
  { bici: bici.id_bicicleta, suc: reserva.id_sucursal_origen, res: reserva.id_reserva });

async function agendaDia(idSucursal, fecha) {
  const f = fecha || null;
  const dia = f ? `TO_DATE(:f, 'YYYY-MM-DD')` : `TRUNC(SYSDATE)`;
  const binds = f ? { s: Number(idSucursal), f } : { s: Number(idSucursal) };
  const base = `
    SELECT r.folio, r.estado_reserva, u.nombre || ' ' || u.apellido_paterno AS cliente, u.pais_origen,
           so.nombre AS sucursal_origen, sd.nombre AS sucursal_destino,
           TO_CHAR(r.fecha_inicio_programada, 'DD/MM HH24:MI') AS inicio_txt, TO_CHAR(r.fecha_fin_programada, 'DD/MM HH24:MI') AS fin_txt,
           (SELECT COUNT(*) FROM detalle_reserva d WHERE d.id_reserva = r.id_reserva) AS num_bicis,
           CASE WHEN r.estado_reserva = 'EN_CURSO' AND r.fecha_fin_programada + INTERVAL '15' MINUTE < SYSTIMESTAMP THEN 1 ELSE 0 END AS con_retraso
      FROM reserva r
      JOIN usuario u ON u.id_usuario = r.id_cliente
      JOIN sucursal so ON so.id_sucursal = r.id_sucursal_origen
      JOIN sucursal sd ON sd.id_sucursal = r.id_sucursal_destino`;
  const entregas = await query(
    `${base} WHERE r.id_sucursal_origen = :s AND TRUNC(r.fecha_inicio_programada) = ${dia}
        AND r.estado_reserva IN ('CONFIRMADA','EN_CURSO','FINALIZADA','NO_PRESENTADA','PENDIENTE_PAGO')
      ORDER BY r.fecha_inicio_programada`, binds);
  const devoluciones = await query(
    `${base} WHERE r.id_sucursal_destino = :s
        AND ((r.estado_reserva = 'EN_CURSO') OR (r.estado_reserva = 'FINALIZADA' AND TRUNC(r.fecha_fin_programada) = ${dia}))
      ORDER BY r.fecha_fin_programada`, binds);
  const proximas = await query(
    `${base} WHERE r.id_sucursal_origen = :s AND r.estado_reserva = 'CONFIRMADA'
        AND TRUNC(r.fecha_inicio_programada) > ${dia} AND r.fecha_inicio_programada < SYSTIMESTAMP + INTERVAL '7' DAY
      ORDER BY r.fecha_inicio_programada`, binds);
  return { entregas, devoluciones, proximas };
}

// ---------------------------------------------------------------------------------------------
// ENTREGA (RF-08, RN-08, RN-09, RN-13)
// ---------------------------------------------------------------------------------------------

function totalesEntrega(reserva, bicis, anticipo) {
  const deposito = round2(bicis.reduce((s, b) => s + Number(b.deposito_aplicado), 0));
  const saldo = round2(Math.max(0, Number(reserva.monto_total_estimado) - Number(anticipo)));
  return { deposito, saldo, total: round2(deposito + saldo) };
}

async function entregar(user, reserva, body) {
  const idEmp = empleadoId(user);
  if (!puedeOperar(user, reserva.id_sucursal_origen)) {
    throw new AppError(`Esta reserva se entrega en la sucursal ${reserva.sucursal_origen}.`);
  }
  if (body.identidad !== 'on') throw new AppError('Confirma que verificaste la identificación del cliente.');
  const metodo = String(body.metodo || '');
  if (!METODOS.includes(metodo)) throw new AppError('Elige el método de pago.');
  const entregaReal = DT_RE.test(String(body.entrega_real || '')) ? String(body.entrega_real) : null;
  if (!entregaReal) throw new AppError('Indica la fecha y hora real de entrega.');

  const bicis = await bicisOperacion(reserva.id_reserva);
  const todos = await puntosTodos();
  const checks = {};
  const errs = [];
  for (const b of bicis) {
    const c = leerChecklist(body, b, puntosAplicables(todos, b));
    checks[b.id_bicicleta] = c; errs.push(...c.errs);
  }
  if (errs.length) { const e = new AppError(errs[0]); e.lista = errs; throw e; }

  return transaction(async (conn) => {
    const [r] = await q(conn,
      `SELECT estado_reserva, monto_total_estimado,
              CASE WHEN ${TS('x')} BETWEEN fecha_inicio_programada - INTERVAL '1' DAY AND fecha_fin_programada THEN 1 ELSE 0 END AS fecha_ok
         FROM reserva WHERE id_reserva = :id FOR UPDATE`, { id: reserva.id_reserva, x: entregaReal });
    if (r.estado_reserva !== 'CONFIRMADA') throw new AppError('La reserva ya no está confirmada; no se puede entregar.');
    if (!r.fecha_ok) throw new AppError('La fecha real de entrega debe estar entre un día antes del inicio y el fin programado.');

    // Cada bicicleta debe estar libre y en la sucursal de recogida (RN-03).
    const previo = {};
    for (const b of bicis) {
      const e = await estadoActual(conn, b.id_bicicleta);
      const [perm] = await q(conn, `SELECT permite_reserva FROM estado_bicicleta WHERE nombre_estado = :n`, { n: e.nombre_estado });
      if (perm.permite_reserva !== 'S' || e.id_sucursal_actual !== reserva.id_sucursal_origen) {
        throw new AppError(`La bicicleta ${b.codigo_inventario} no está disponible en esta sucursal (estado: ${e.nombre_estado}). Reemplázala por otra del mismo tipo.`);
      }
      previo[b.id_bicicleta] = e.nombre_estado;
    }

    // RN-13: revisión de entrega de cada bicicleta antes de pasar a «En renta».
    const falladas = [];
    for (const b of bicis) {
      await cambiarEstado(conn, b.id_bicicleta, 'En revisión', idEmp, `Revisión de entrega, reserva ${reserva.folio}`);
      await insertarRevision(conn, { idReserva: reserva.id_reserva, idBici: b.id_bicicleta, idEmpleado: idEmp, tipo: 'ENTREGA', chk: checks[b.id_bicicleta] });
      if (checks[b.id_bicicleta].global === 'FALLA') {
        falladas.push(b.codigo_inventario);
        await completarHistorial(conn, b.id_bicicleta, idEmp, `Falla en revisión de entrega, reserva ${reserva.folio} (RN-14)`);
      }
    }
    if (falladas.length) {
      // No se entrega: las bicicletas sin falla regresan a su estado anterior; las que fallaron quedan en mantenimiento.
      for (const b of bicis) {
        if (!falladas.includes(b.codigo_inventario)) {
          await cambiarEstado(conn, b.id_bicicleta, previo[b.id_bicicleta], idEmp, `Entrega cancelada por falla en otra bicicleta, reserva ${reserva.folio}`);
        }
      }
      return { entregada: false, falladas };
    }

    // Cobros (RN-08, RN-09): saldo de la renta y depósito en garantía.
    const [ant] = await q(conn, `SELECT NVL(SUM(monto), 0) AS n FROM pago WHERE id_reserva = :id AND concepto = 'ANTICIPO'`, { id: reserva.id_reserva });
    const { deposito, saldo } = totalesEntrega(r, bicis, ant.n);
    if (saldo > 0) {
      await conn.execute(`INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia) VALUES (:r, :m, :mp, 'SALDO_RENTA', :ref)`,
        { r: reserva.id_reserva, m: saldo, mp: metodo, ref: 'Saldo cobrado en mostrador' });
    }
    if (deposito > 0) {
      await conn.execute(`INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia) VALUES (:r, :m, :mp, 'DEPOSITO', :ref)`,
        { r: reserva.id_reserva, m: deposito, mp: metodo, ref: 'Depósito en garantía' });
    }
    for (const b of bicis) await cambiarEstado(conn, b.id_bicicleta, 'En renta', idEmp, `Entrega al cliente, reserva ${reserva.folio}`);
    await conn.execute(
      `UPDATE reserva SET estado_reserva = 'EN_CURSO', fecha_entrega_real = ${TS('x')} WHERE id_reserva = :id`,
      { id: reserva.id_reserva, x: entregaReal });
    return { entregada: true, saldo, deposito };
  });
}

// Reemplaza una bicicleta (mismo tipo ⇒ mismos precios congelados) antes de entregar.
async function reemplazarBicicleta(user, reserva, idViejo, idNuevo) {
  const idEmp = empleadoId(user);
  if (!puedeOperar(user, reserva.id_sucursal_origen)) throw new AppError(`Esta reserva se atiende en ${reserva.sucursal_origen}.`);
  return transaction(async (conn) => {
    const [r] = await q(conn, `SELECT estado_reserva FROM reserva WHERE id_reserva = :id FOR UPDATE`, { id: reserva.id_reserva });
    if (r.estado_reserva !== 'CONFIRMADA') throw new AppError('Solo se puede reemplazar una bicicleta en reservas confirmadas.');
    const [ok] = await q(conn,
      `SELECT COUNT(*) AS n FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
        WHERE b.id_bicicleta = :n AND eb.permite_reserva = 'S' AND b.id_sucursal_actual = :s
          AND b.id_tipo_bicicleta = (SELECT id_tipo_bicicleta FROM bicicleta WHERE id_bicicleta = :v)
          AND NOT EXISTS (
                SELECT 1 FROM detalle_reserva d JOIN reserva x ON x.id_reserva = d.id_reserva
                 WHERE d.id_bicicleta = b.id_bicicleta AND x.id_reserva <> :res
                   AND x.estado_reserva IN ('PENDIENTE_PAGO','CONFIRMADA','EN_CURSO')
                   AND x.fecha_inicio_programada < (SELECT fecha_fin_programada FROM reserva WHERE id_reserva = :res)
                   AND x.fecha_fin_programada > (SELECT fecha_inicio_programada FROM reserva WHERE id_reserva = :res))`,
      { n: idNuevo, s: reserva.id_sucursal_origen, v: idViejo, res: reserva.id_reserva });
    if (!ok.n) throw new AppError('Esa bicicleta no está disponible o no es del mismo tipo.');
    await conn.execute(
      `INSERT INTO detalle_reserva (id_reserva, id_bicicleta, precio_hora_aplicado, precio_dia_aplicado, deposito_aplicado, subtotal_bicicleta)
       SELECT id_reserva, :n, precio_hora_aplicado, precio_dia_aplicado, deposito_aplicado, subtotal_bicicleta
         FROM detalle_reserva WHERE id_reserva = :res AND id_bicicleta = :v`,
      { n: idNuevo, res: reserva.id_reserva, v: idViejo });
    const del = await conn.execute(`DELETE FROM detalle_reserva WHERE id_reserva = :res AND id_bicicleta = :v`, { res: reserva.id_reserva, v: idViejo });
    if (!del.rowsAffected) throw new AppError('La bicicleta a reemplazar no pertenece a esta reserva.');
    return idEmp;
  });
}

// ---------------------------------------------------------------------------------------------
// DEVOLUCIÓN (RF-08, RN-12, RN-13, RN-14, RN-16)
// ---------------------------------------------------------------------------------------------

// Calcula retraso, recargo, cargo por daño y liquidación del depósito. No toca la base de datos.
async function calcularLiquidacion(reserva, bicis, body) {
  const devReal = String(body.devolucion_real || '');
  if (!DT_RE.test(devReal)) throw new AppError('Indica la fecha y hora real de devolución.');
  const d = await queryOne(
    `SELECT ROUND((CAST(${TS('x')} AS DATE) - CAST(fecha_fin_programada AS DATE)) * 1440) AS minutos,
            CASE WHEN ${TS('x')} >= NVL(fecha_entrega_real, fecha_inicio_programada) AND ${TS('x')} <= fecha_fin_programada + INTERVAL '7' DAY THEN 1 ELSE 0 END AS ok
       FROM reserva WHERE id_reserva = :id`, { id: reserva.id_reserva, x: devReal });
  if (!d.ok) throw new AppError('La devolución debe ser posterior a la entrega y no más de 7 días después del fin programado.');
  const minutos = Number(d.minutos);
  const horasRetraso = minutos > TOLERANCIA_MIN ? Math.ceil(minutos / 60) : 0;     // RN-12
  const lineas = [];
  const errs = [];
  let recargo = 0, danos = 0;
  for (const b of bicis) {
    const rec = round2(horasRetraso * Number(b.precio_hora_aplicado) * (1 + RECARGO_PCT));
    let dano = 0;
    const raw = String(body[`dano_${b.id_bicicleta}`] || '').trim();
    if (raw !== '') {
      dano = parseMonto(raw, { min: 0, max: 99999.99 });
      if (dano === null) { errs.push(`${b.codigo_inventario}: el cargo por daño debe ser un importe válido (máx. 2 decimales).`); dano = 0; }
    }
    recargo += rec; danos += dano;
    lineas.push({ id_bicicleta: b.id_bicicleta, codigo: b.codigo_inventario, recargo: rec, dano });
  }
  const [dep] = await query(`SELECT NVL(SUM(monto), 0) AS n FROM pago WHERE id_reserva = :id AND concepto = 'DEPOSITO'`, { id: reserva.id_reserva });
  const deposito = Number(dep.n);
  recargo = round2(recargo); danos = round2(danos);
  const cargos = round2(recargo + danos);
  return {
    devReal, minutos, horasRetraso, lineas, recargo, danos, cargos, deposito, errs,
    devolver: round2(Math.max(0, deposito - cargos)),
    excedente: round2(Math.max(0, cargos - deposito))
  };
}

async function devolver(user, reserva, body) {
  const idEmp = empleadoId(user);
  if (!puedeOperar(user, reserva.id_sucursal_destino)) {
    throw new AppError(`Esta reserva se devuelve en la sucursal ${reserva.sucursal_destino}.`);
  }
  const metodo = String(body.metodo || '');
  if (!METODOS.includes(metodo)) throw new AppError('Elige el método de pago/devolución.');
  const bicis = await bicisOperacion(reserva.id_reserva);
  const liq = await calcularLiquidacion(reserva, bicis, body);
  if (liq.errs.length) throw new AppError(liq.errs[0]);
  const todos = await puntosTodos();
  const checks = {};
  const errs = [];
  for (const b of bicis) {
    const c = leerChecklist(body, b, puntosAplicables(todos, b));
    checks[b.id_bicicleta] = c; errs.push(...c.errs);
  }
  if (errs.length) { const e = new AppError(errs[0]); e.lista = errs; throw e; }

  return transaction(async (conn) => {
    const [r] = await q(conn, `SELECT estado_reserva FROM reserva WHERE id_reserva = :id FOR UPDATE`, { id: reserva.id_reserva });
    if (r.estado_reserva !== 'EN_CURSO') throw new AppError('La reserva no está en curso; no se puede registrar la devolución.');

    const aMantenimiento = [];
    for (const b of bicis) {
      const e = await estadoActual(conn, b.id_bicicleta);
      if (e.nombre_estado !== 'En renta') throw new AppError(`La bicicleta ${b.codigo_inventario} no figura «En renta» (estado: ${e.nombre_estado}).`);
      await cambiarEstado(conn, b.id_bicicleta, 'En revisión', idEmp, `Revisión de devolución, reserva ${reserva.folio}`);
      await insertarRevision(conn, { idReserva: reserva.id_reserva, idBici: b.id_bicicleta, idEmpleado: idEmp, tipo: 'DEVOLUCION', chk: checks[b.id_bicicleta] });
      const despues = await estadoActual(conn, b.id_bicicleta);
      if (despues.nombre_estado === 'En mantenimiento') {
        // RN-14: el trigger ya la envió al taller; se deja el motivo en el historial.
        aMantenimiento.push(b.codigo_inventario);
        await completarHistorial(conn, b.id_bicicleta, idEmp, `Falla en revisión de devolución, reserva ${reserva.folio} (RN-14)`);
      } else {
        await cambiarEstado(conn, b.id_bicicleta, 'Disponible', idEmp, `Devolución aprobada, reserva ${reserva.folio}`);
      }
      // RN-16: la ubicación actual pasa a la sucursal de devolución.
      await conn.execute(`UPDATE bicicleta SET id_sucursal_actual = :s WHERE id_bicicleta = :id`, { s: reserva.id_sucursal_destino, id: b.id_bicicleta });
    }

    const ref = (t) => String(t).slice(0, 50);
    if (liq.recargo > 0) {
      await conn.execute(`INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia) VALUES (:r, :m, :mp, 'RECARGO_RETRASO', :ref)`,
        { r: reserva.id_reserva, m: liq.recargo, mp: metodo, ref: ref(`Retraso de ${liq.minutos} min (${liq.horasRetraso} h, RN-12)`) });
    }
    if (liq.danos > 0) {
      await conn.execute(`INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia) VALUES (:r, :m, :mp, 'CARGO_DANO', :ref)`,
        { r: reserva.id_reserva, m: liq.danos, mp: metodo, ref: 'Cargo por daños en revisión' });
    }
    if (liq.devolver > 0) {
      await conn.execute(`INSERT INTO pago (id_reserva, monto, metodo_pago, concepto, referencia) VALUES (:r, :m, :mp, 'DEVOLUCION_DEPOSITO', :ref)`,
        { r: reserva.id_reserva, m: liq.devolver, mp: metodo, ref: ref(liq.cargos > 0 ? 'Depósito menos cargos' : 'Depósito completo') });
    }
    await conn.execute(
      `UPDATE reserva SET estado_reserva = 'FINALIZADA', fecha_devolucion_real = ${TS('x')} WHERE id_reserva = :id`,
      { id: reserva.id_reserva, x: liq.devReal });
    return { liq, aMantenimiento };
  });
}

// ---------------------------------------------------------------------------------------------
// TALLER (RF-07)
// ---------------------------------------------------------------------------------------------

const ordenesAbiertas = () => query(
  `SELECT m.id_mantenimiento, b.codigo_inventario, tb.nombre_tipo, b.marca, b.modelo, s.nombre AS sucursal,
          m.tipo_mantenimiento, TO_CHAR(m.fecha_inicio, 'DD/MM/YYYY') AS inicio_txt, m.descripcion_trabajo,
          u.nombre || ' ' || u.apellido_paterno AS mecanico
     FROM mantenimiento m
     JOIN bicicleta b ON b.id_bicicleta = m.id_bicicleta
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
     JOIN empleado e ON e.id_empleado = m.id_empleado_mecanico
     JOIN usuario u ON u.id_usuario = e.id_usuario
    WHERE m.estado_orden = 'EN_PROCESO' ORDER BY m.fecha_inicio, m.id_mantenimiento`);

const ordenesCerradas = () => query(
  `SELECT m.id_mantenimiento, b.codigo_inventario, m.estado_orden, m.tipo_mantenimiento, m.costo_total,
          TO_CHAR(m.fecha_fin, 'DD/MM/YYYY') AS fin_txt, m.descripcion_trabajo
     FROM mantenimiento m JOIN bicicleta b ON b.id_bicicleta = m.id_bicicleta
    WHERE m.estado_orden <> 'EN_PROCESO' ORDER BY m.fecha_fin DESC, m.id_mantenimiento DESC FETCH FIRST 10 ROWS ONLY`);

// Bicicletas que están en mantenimiento pero aún no tienen una orden abierta, con los puntos que fallaron.
const sinOrden = () => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, b.marca, b.modelo, s.nombre AS sucursal,
          (SELECT MAX(r.id_revision) FROM revision r WHERE r.id_bicicleta = b.id_bicicleta AND r.resultado_global = 'FALLA') AS id_revision,
          (SELECT LISTAGG(pi.nombre_punto, ', ') WITHIN GROUP (ORDER BY pi.id_punto)
             FROM detalle_revision dr2 JOIN punto_inspeccion pi ON pi.id_punto = dr2.id_punto
            WHERE dr2.estado_evaluacion = 'FALLA'
              AND dr2.id_revision = (SELECT MAX(r.id_revision) FROM revision r WHERE r.id_bicicleta = b.id_bicicleta AND r.resultado_global = 'FALLA')) AS puntos_falla
     FROM bicicleta b
     JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
    WHERE eb.nombre_estado = 'En mantenimiento'
      AND NOT EXISTS (SELECT 1 FROM mantenimiento m WHERE m.id_bicicleta = b.id_bicicleta AND m.estado_orden = 'EN_PROCESO')
    ORDER BY b.codigo_inventario`);

const enRevisionOFuera = () => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, s.nombre AS sucursal, eb.nombre_estado AS estado
     FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
    WHERE eb.nombre_estado IN ('En revisión', 'Fuera de servicio') ORDER BY eb.nombre_estado, b.codigo_inventario`);

// RN-15: más de 15 días sin revisión PERIÓDICA.
const alertaSinRevision = () => query(
  `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, s.nombre AS sucursal_actual, eb.nombre_estado AS estado,
          TO_CHAR(MAX(r.fecha_revision), 'DD/MM/YYYY') AS ultima, TRUNC(SYSDATE - CAST(MAX(r.fecha_revision) AS DATE)) AS dias
     FROM bicicleta b
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
     JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
     LEFT JOIN revision r ON r.id_bicicleta = b.id_bicicleta AND r.tipo_revision = 'PERIODICA'
    WHERE eb.nombre_estado NOT IN ('Dada de baja')
    GROUP BY b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, s.nombre, eb.nombre_estado
   HAVING MAX(r.fecha_revision) IS NULL OR MAX(r.fecha_revision) < SYSTIMESTAMP - INTERVAL '15' DAY
    ORDER BY dias DESC NULLS FIRST, b.codigo_inventario`);

async function abrirOrden(user, b) {
  const idEmp = empleadoId(user);
  const idBici = parseEntero(b.id_bicicleta, 1, 999999999);
  const tipo = String(b.tipo_mantenimiento || '');
  const desc = str(b.descripcion, 480);
  const refacciones = str(b.refacciones, 300) || null;
  const errs = [];
  if (!idBici) errs.push('Elige la bicicleta.');
  if (!['PREVENTIVO', 'CORRECTIVO'].includes(tipo)) errs.push('Elige el tipo de mantenimiento.');
  if (desc.length < 10) errs.push('Describe el trabajo a realizar (mínimo 10 caracteres).');
  if (errs.length) { const e = new AppError(errs[0]); e.lista = errs; throw e; }
  return transaction(async (conn) => {
    const e = await estadoActual(conn, idBici);
    if (!e) throw new AppError('La bicicleta no existe.');
    if (e.nombre_estado === 'En renta') throw new AppError('La bicicleta está en renta; espera a que se devuelva.');
    const [abierta] = await q(conn, `SELECT COUNT(*) AS n FROM mantenimiento WHERE id_bicicleta = :b AND estado_orden = 'EN_PROCESO'`, { b: idBici });
    if (abierta.n) throw new AppError('Esa bicicleta ya tiene una orden de mantenimiento abierta.');
    const [rev] = await q(conn, `SELECT MAX(id_revision) AS id FROM revision WHERE id_bicicleta = :b AND resultado_global = 'FALLA'`, { b: idBici });
    const r = await conn.execute(
      `INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, descripcion_trabajo, refacciones)
       VALUES (:b, :rev, :emp, :t, :d, :ref) RETURNING id_mantenimiento INTO :id`,
      { b: idBici, rev: e.nombre_estado === 'En mantenimiento' ? rev.id : null, emp: idEmp, t: tipo, d: desc, ref: refacciones,
        id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
    if (e.nombre_estado !== 'En mantenimiento') {
      await cambiarEstado(conn, idBici, 'En mantenimiento', idEmp, `Orden de mantenimiento ${tipo.toLowerCase()} abierta`);
    }
    return r.outBinds.id[0];
  });
}

const ordenPorId = (id) => queryOne(
  `SELECT m.id_mantenimiento, m.id_bicicleta, m.id_revision_origen, m.tipo_mantenimiento, m.estado_orden, m.descripcion_trabajo, m.refacciones,
          m.costo_total, TO_CHAR(m.fecha_inicio, 'YYYY-MM-DD') AS inicio_iso, TO_CHAR(m.fecha_inicio, 'DD/MM/YYYY') AS inicio_txt,
          TO_CHAR(m.fecha_fin, 'DD/MM/YYYY') AS fin_txt, TO_CHAR(SYSDATE, 'YYYY-MM-DD') AS hoy,
          b.codigo_inventario, b.marca, b.modelo, tb.nombre_tipo, eb.nombre_estado AS estado_bici,
          u.nombre || ' ' || u.apellido_paterno AS mecanico
     FROM mantenimiento m JOIN bicicleta b ON b.id_bicicleta = m.id_bicicleta
     JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
     JOIN empleado e ON e.id_empleado = m.id_empleado_mecanico JOIN usuario u ON u.id_usuario = e.id_usuario
    WHERE m.id_mantenimiento = :id`, { id });

const fallasDeRevision = (idRev) => idRev ? query(
  `SELECT pi.nombre_punto, d.estado_evaluacion, d.observacion FROM detalle_revision d JOIN punto_inspeccion pi ON pi.id_punto = d.id_punto
    WHERE d.id_revision = :r AND d.estado_evaluacion <> 'CORRECTO' ORDER BY pi.id_punto`, { r: idRev }) : Promise.resolve([]);

// Cierre de la orden: la bicicleta vuelve a Disponible, o pasa a Fuera de servicio / Dada de baja si no tiene reparación.
async function cerrarOrden(user, id, b) {
  const idEmp = empleadoId(user);
  const o = await ordenPorId(id);
  if (!o) throw new AppError('La orden no existe.');
  if (o.estado_orden !== 'EN_PROCESO') throw new AppError('Esta orden ya está cerrada.');
  const resultado = String(b.resultado || '');
  const destino = resultado === 'REPARADA' ? 'Disponible' : String(b.destino || '');
  const errs = [];
  if (!['REPARADA', 'SIN_REPARACION'].includes(resultado)) errs.push('Indica si la bicicleta quedó reparada.');
  if (resultado === 'SIN_REPARACION' && !['Fuera de servicio', 'Dada de baja'].includes(destino)) errs.push('Elige el estado final: Fuera de servicio o Dada de baja.');
  const trabajo = str(b.trabajo_realizado, 200);
  if (trabajo.length < 5) errs.push('Describe el trabajo realizado.');
  const costo = parseMonto(b.costo_total, { min: 0, max: 999999.99 });
  if (costo === null) errs.push('El costo debe ser un importe válido (0 o más, máximo 2 decimales).');
  const fin = String(b.fecha_fin || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fin)) errs.push('Indica la fecha de término.');
  else if (fin < o.inicio_iso) errs.push('La fecha de término no puede ser anterior al inicio de la orden.');
  else if (fin > o.hoy) errs.push('La fecha de término no puede ser futura.');
  if (errs.length) { const e = new AppError(errs[0]); e.lista = errs; throw e; }
  const refacciones = str(b.refacciones, 300) || o.refacciones || null;
  const descripcion = `${o.descripcion_trabajo} | Realizado: ${trabajo}`.slice(0, 500);
  return transaction(async (conn) => {
    const upd = await conn.execute(
      `UPDATE mantenimiento SET fecha_fin = TO_DATE(:f, 'YYYY-MM-DD'), costo_total = :c, refacciones = :ref, descripcion_trabajo = :d,
              estado_orden = :est
        WHERE id_mantenimiento = :id AND estado_orden = 'EN_PROCESO'`,
      { f: fin, c: costo, ref: refacciones, d: descripcion, est: resultado === 'REPARADA' ? 'FINALIZADO' : 'IRREPARABLE', id });
    if (!upd.rowsAffected) throw new AppError('La orden ya fue cerrada por otra persona.');
    await cambiarEstado(conn, o.id_bicicleta, destino, idEmp, resultado === 'REPARADA'
      ? `Mantenimiento #${id} finalizado: bicicleta reparada` : `Mantenimiento #${id}: sin reparación, pasa a ${destino}`);
    return destino;
  });
}

// Revisión periódica (cada 15 días, RF-06 / RN-15).
async function revisionPeriodica(user, bici, body) {
  const idEmp = empleadoId(user);
  const todos = await puntosTodos();
  const chk = leerChecklist(body, bici, puntosAplicables(todos, bici));
  if (chk.errs.length) { const e = new AppError(chk.errs[0]); e.lista = chk.errs; throw e; }
  return transaction(async (conn) => {
    const e = await estadoActual(conn, bici.id_bicicleta);
    if (e.nombre_estado === 'En renta') throw new AppError('La bicicleta está en renta; no se puede revisar ahora.');
    await insertarRevision(conn, { idReserva: null, idBici: bici.id_bicicleta, idEmpleado: idEmp, tipo: 'PERIODICA', chk });
    if (chk.global === 'FALLA') {
      const despues = await estadoActual(conn, bici.id_bicicleta);
      if (despues.nombre_estado !== e.nombre_estado) await completarHistorial(conn, bici.id_bicicleta, idEmp, 'Falla en revisión periódica (RN-14)');
    }
    return chk.global;
  });
}

const biciBasica = (id) => queryOne(
  `SELECT b.id_bicicleta, b.codigo_inventario, b.marca, b.modelo, b.color, tb.nombre_tipo, tb.es_electrica, eb.nombre_estado AS estado, s.nombre AS sucursal
     FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
     JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
    WHERE b.id_bicicleta = :id`, { id });

module.exports = {
  METODOS, RESULTADOS, RESULTADO_LABEL, TOLERANCIA_MIN, RECARGO_PCT,
  marcarNoPresentadas, empleadoId, puedeOperar, cambiarEstado, completarHistorial, estadoId,
  puntosTodos, puntosAplicables, leerChecklist, insertarRevision,
  bicisOperacion, alternativas, agendaDia, totalesEntrega, entregar, reemplazarBicicleta,
  calcularLiquidacion, devolver,
  ordenesAbiertas, ordenesCerradas, sinOrden, enRevisionOFuera, alertaSinRevision, abrirOrden, ordenPorId, fallasDeRevision, cerrarOrden,
  revisionPeriodica, biciBasica, anticipoPagado
};
