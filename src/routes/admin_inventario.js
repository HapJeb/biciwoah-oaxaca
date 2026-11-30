// Administración de inventario: bicicletas, tipos, tarifas y temporadas.
const express = require('express');
const { query, queryOne, transaction, q, oracledb } = require('../db');
const { requireRole } = require('../middleware/auth');
const U = require('../util');
const O = require('../services/operacion');

const router = express.Router();
router.use('/admin', requireRole('ADMIN'));

const noEncontrada = (res, what) => res.status(404).render('error', { titulo: 'No encontrado', mensaje: `No encontramos ${what}.` });
const hoy = async () => (await queryOne(`SELECT TO_CHAR(SYSDATE, 'YYYY-MM-DD') AS d, EXTRACT(YEAR FROM SYSDATE) AS y FROM dual`));
const fail = (err, res, render) => { const m = U.friendlyError(err); if (!m) throw err; return render(err.lista || [m]); };

// =============================================================== BICICLETAS
const catalogos = async () => ({
  tipos: await query(`SELECT id_tipo_bicicleta AS id, nombre_tipo, es_electrica FROM tipo_bicicleta ORDER BY nombre_tipo`),
  sucursales: await query(`SELECT id_sucursal AS id, nombre FROM sucursal ORDER BY nombre`),
  estados: await query(`SELECT id_estado AS id, nombre_estado, permite_reserva FROM estado_bicicleta ORDER BY id_estado`)
});

router.get('/admin/bicicletas', async (req, res) => {
  const cat = await catalogos();
  const f = { tipo: U.str(req.query.tipo, 6), sucursal: U.str(req.query.sucursal, 6), estado: U.str(req.query.estado, 6), q: U.str(req.query.q, 30) };
  const binds = {};
  let where = '1 = 1';
  if (/^\d+$/.test(f.tipo)) { where += ' AND b.id_tipo_bicicleta = :tipo'; binds.tipo = Number(f.tipo); }
  if (/^\d+$/.test(f.sucursal)) { where += ' AND b.id_sucursal_actual = :suc'; binds.suc = Number(f.sucursal); }
  if (/^\d+$/.test(f.estado)) { where += ' AND b.id_estado = :est'; binds.est = Number(f.estado); }
  if (f.q) { where += ` AND (UPPER(b.codigo_inventario) LIKE :q OR UPPER(b.marca || ' ' || b.modelo) LIKE :q)`; binds.q = `%${f.q.toUpperCase()}%`; }
  const bicis = await query(
    `SELECT b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, b.marca, b.modelo, b.color, s.nombre AS sucursal, eb.nombre_estado AS estado,
            TO_CHAR((SELECT MAX(r.fecha_revision) FROM revision r WHERE r.id_bicicleta = b.id_bicicleta), 'DD/MM/YYYY') AS ultima_revision
       FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual
       JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado WHERE ${where} ORDER BY b.codigo_inventario`, binds);
  res.render('admin_bicis', { titulo: 'Bicicletas', seccion: 'bicicletas', bicis, f, ...cat });
});

// Valida el formulario de bicicleta (servidor). El cliente repite lo esencial con atributos HTML.
async function validarBici(b, cat) {
  const errs = [];
  const v = {
    codigo_inventario: U.str(b.codigo_inventario, 15).toUpperCase(), numero_serie: U.str(b.numero_serie, 50), id_tipo: U.str(b.id_tipo, 6),
    id_sucursal: U.str(b.id_sucursal, 6), marca: U.str(b.marca, 40), modelo: U.str(b.modelo, 40), rodada: U.str(b.rodada, 10),
    talla_cuadro: U.str(b.talla_cuadro, 10), color: U.str(b.color, 25), anio: U.str(b.anio, 4), fecha_adquisicion: U.str(b.fecha_adquisicion, 10),
    costo_adquisicion: U.str(b.costo_adquisicion, 14), autonomia_km: U.str(b.autonomia_km, 5), capacidad_bateria: U.str(b.capacidad_bateria, 30),
    url_fotografia: U.str(b.url_fotografia, 255)
  };
  const t = await hoy();
  if (!/^[A-Z]{3}-[0-9]{3}$/.test(v.codigo_inventario)) errs.push('El código de inventario debe tener el formato AAA-000 (por ejemplo URB-021).');
  if (v.numero_serie.length < 3) errs.push('Escribe el número de serie (mínimo 3 caracteres).');
  const tipo = cat.tipos.find((x) => String(x.id) === v.id_tipo);
  if (!tipo) errs.push('Elige el tipo de bicicleta.');
  if (!cat.sucursales.some((x) => String(x.id) === v.id_sucursal)) errs.push('Elige la sucursal.');
  for (const [k, et] of [['marca', 'la marca'], ['modelo', 'el modelo'], ['rodada', 'la rodada'], ['talla_cuadro', 'la talla del cuadro'], ['color', 'el color']]) {
    if (!v[k]) errs.push(`Escribe ${et}.`);
  }
  const anio = U.parseEntero(v.anio, 1990, t.y + 1);
  if (anio === null) errs.push(`El año debe estar entre 1990 y ${t.y + 1}.`);
  if (!U.isIsoDate(v.fecha_adquisicion) || v.fecha_adquisicion > t.d) errs.push('La fecha de adquisición no es válida o está en el futuro.');
  const costo = U.parseMonto(v.costo_adquisicion, { min: 0.01, max: 99999999.99 });
  if (costo === null) errs.push('El costo de adquisición debe ser mayor a 0 (máximo 2 decimales).');
  let autonomia = null;
  if (v.autonomia_km !== '') {
    autonomia = U.parseEntero(v.autonomia_km, 1, 500);
    if (autonomia === null) errs.push('La autonomía debe ser un número de 1 a 500 km.');
  } else if (tipo && tipo.es_electrica === 'S') errs.push('Para una bicicleta eléctrica indica la autonomía en km.');
  if (v.url_fotografia && !/^(https?:\/\/|\/)/.test(v.url_fotografia)) errs.push('La URL de la fotografía debe empezar con http://, https:// o /.');
  return { errs, v, anio, costo, autonomia };
}

const FORM_BICI = { codigo_inventario: '', numero_serie: '', id_tipo: '', id_sucursal: '', marca: '', modelo: '', rodada: '', talla_cuadro: '', color: '', anio: '', fecha_adquisicion: '', costo_adquisicion: '', autonomia_km: '', capacidad_bateria: '', url_fotografia: '' };

router.get('/admin/bicicletas/nueva', async (req, res) => {
  res.render('admin_bici_form', { titulo: 'Nueva bicicleta', seccion: 'bicicletas', b: null, v: FORM_BICI, errores: [], ...(await catalogos()) });
});

router.post('/admin/bicicletas', async (req, res) => {
  const cat = await catalogos();
  const { errs, v, anio, costo, autonomia } = await validarBici(req.body || {}, cat);
  const mostrar = (errores, status = 400) => res.status(status).render('admin_bici_form', { titulo: 'Nueva bicicleta', seccion: 'bicicletas', b: null, v, errores, ...cat });
  if (errs.length) return mostrar(errs);
  try {
    const id = await transaction(async (conn) => {
      const idEst = await O.estadoId(conn, 'Disponible');
      const r = await conn.execute(
        `INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color,
                                anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria, url_fotografia)
         VALUES (:cod, :serie, :tipo, :suc, :est, :marca, :modelo, :rodada, :talla, :color, :anio, TO_DATE(:fadq, 'YYYY-MM-DD'), :costo, :aut, :bat, :url)
         RETURNING id_bicicleta INTO :id`,
        { cod: v.codigo_inventario, serie: v.numero_serie, tipo: Number(v.id_tipo), suc: Number(v.id_sucursal), est: idEst, marca: v.marca, modelo: v.modelo,
          rodada: v.rodada, talla: v.talla_cuadro, color: v.color, anio, fadq: v.fecha_adquisicion, costo, aut: autonomia, bat: v.capacidad_bateria || null,
          url: v.url_fotografia || null, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
      const idBici = r.outBinds.id[0];
      await conn.execute(
        `INSERT INTO historial_estado_bicicleta (id_bicicleta, id_estado_anterior, id_estado_nuevo, id_empleado_responsable, justificacion)
         VALUES (:b, NULL, :e, :emp, 'Alta de bicicleta en el inventario')`,
        { b: idBici, e: idEst, emp: req.session.user.id_empleado });
      return idBici;
    });
    U.flash(req, 'ok', `Bicicleta ${v.codigo_inventario} registrada como Disponible.`);
    res.redirect(`/admin/bicicletas/${id}`);
  } catch (err) { return fail(err, res, mostrar); }
});

async function detalleBici(req, res, id, { errores = [], v = null, status = 200 } = {}) {
  if (!/^\d+$/.test(String(id))) return noEncontrada(res, 'esa bicicleta');
  const b = await queryOne(
    `SELECT b.*, TO_CHAR(b.fecha_adquisicion, 'YYYY-MM-DD') AS fadq_iso, tb.nombre_tipo, tb.es_electrica, eb.nombre_estado AS estado, s.nombre AS sucursal
       FROM bicicleta b JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado
       JOIN sucursal s ON s.id_sucursal = b.id_sucursal_actual WHERE b.id_bicicleta = :id`, { id: Number(id) });
  if (!b) return noEncontrada(res, 'esa bicicleta');
  const historial = await query(
    `SELECT TO_CHAR(h.fecha_cambio, 'DD/MM/YYYY HH24:MI') AS fecha, ea.nombre_estado AS anterior, en.nombre_estado AS nuevo,
            NVL(u.nombre || ' ' || u.apellido_paterno, 'Sistema / trigger') AS responsable, h.justificacion
       FROM historial_estado_bicicleta h LEFT JOIN estado_bicicleta ea ON ea.id_estado = h.id_estado_anterior JOIN estado_bicicleta en ON en.id_estado = h.id_estado_nuevo
       LEFT JOIN empleado e ON e.id_empleado = h.id_empleado_responsable LEFT JOIN usuario u ON u.id_usuario = e.id_usuario
      WHERE h.id_bicicleta = :id ORDER BY h.fecha_cambio DESC, h.id_historial DESC FETCH FIRST 40 ROWS ONLY`, { id: b.id_bicicleta });
  const revisiones = await query(
    `SELECT TO_CHAR(r.fecha_revision, 'DD/MM/YYYY HH24:MI') AS fecha, r.tipo_revision, r.resultado_global, u.nombre || ' ' || u.apellido_paterno AS empleado
       FROM revision r JOIN empleado e ON e.id_empleado = r.id_empleado JOIN usuario u ON u.id_usuario = e.id_usuario
      WHERE r.id_bicicleta = :id ORDER BY r.fecha_revision DESC FETCH FIRST 10 ROWS ONLY`, { id: b.id_bicicleta });
  const ordenes = await query(
    `SELECT m.id_mantenimiento, m.tipo_mantenimiento, m.estado_orden, TO_CHAR(m.fecha_inicio, 'DD/MM/YYYY') AS inicio, TO_CHAR(m.fecha_fin, 'DD/MM/YYYY') AS fin, m.costo_total, m.descripcion_trabajo
       FROM mantenimiento m WHERE m.id_bicicleta = :id ORDER BY m.fecha_inicio DESC, m.id_mantenimiento DESC FETCH FIRST 10 ROWS ONLY`, { id: b.id_bicicleta });
  const form = v || { codigo_inventario: b.codigo_inventario, numero_serie: b.numero_serie, id_tipo: String(b.id_tipo_bicicleta), id_sucursal: String(b.id_sucursal_actual),
    marca: b.marca, modelo: b.modelo, rodada: b.rodada, talla_cuadro: b.talla_cuadro, color: b.color, anio: String(b.anio), fecha_adquisicion: b.fadq_iso,
    costo_adquisicion: String(b.costo_adquisicion), autonomia_km: b.autonomia_km == null ? '' : String(b.autonomia_km), capacidad_bateria: b.capacidad_bateria || '', url_fotografia: b.url_fotografia || '' };
  res.status(status).render('admin_bici_detalle', { titulo: b.codigo_inventario, seccion: 'bicicletas', b, v: form, errores, historial, revisiones, ordenes, ...(await catalogos()) });
}

router.get('/admin/bicicletas/:id', (req, res) => detalleBici(req, res, req.params.id));

router.post('/admin/bicicletas/:id', async (req, res) => {
  const id = req.params.id;
  if (!/^\d+$/.test(id)) return noEncontrada(res, 'esa bicicleta');
  const cat = await catalogos();
  const { errs, v, anio, costo, autonomia } = await validarBici(req.body || {}, cat);
  if (errs.length) return detalleBici(req, res, id, { errores: errs, v, status: 400 });
  try {
    await transaction(async (conn) => {
      const [act] = await q(conn, `SELECT b.id_sucursal_actual, eb.nombre_estado AS estado FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado WHERE b.id_bicicleta = :id FOR UPDATE`, { id: Number(id) });
      if (!act) throw new U.AppError('La bicicleta no existe.');
      if (act.estado === 'En renta' && act.id_sucursal_actual !== Number(v.id_sucursal)) throw new U.AppError('No se puede cambiar de sucursal una bicicleta que está en renta.');
      await conn.execute(
        `UPDATE bicicleta SET codigo_inventario = :cod, numero_serie = :serie, id_tipo_bicicleta = :tipo, id_sucursal_actual = :suc, marca = :marca, modelo = :modelo,
                rodada = :rodada, talla_cuadro = :talla, color = :color, anio = :anio, fecha_adquisicion = TO_DATE(:fadq, 'YYYY-MM-DD'), costo_adquisicion = :costo,
                autonomia_km = :aut, capacidad_bateria = :bat, url_fotografia = :url WHERE id_bicicleta = :id`,
        { cod: v.codigo_inventario, serie: v.numero_serie, tipo: Number(v.id_tipo), suc: Number(v.id_sucursal), marca: v.marca, modelo: v.modelo, rodada: v.rodada,
          talla: v.talla_cuadro, color: v.color, anio, fadq: v.fecha_adquisicion, costo, aut: autonomia, bat: v.capacidad_bateria || null, url: v.url_fotografia || null, id: Number(id) });
    });
    U.flash(req, 'ok', 'Datos de la bicicleta actualizados.');
    res.redirect(`/admin/bicicletas/${id}`);
  } catch (err) { return fail(err, res, (errores) => detalleBici(req, res, id, { errores, v, status: 400 })); }
});

// Cambio manual de estado con motivo obligatorio (RF-03).
router.post('/admin/bicicletas/:id/estado', async (req, res) => {
  const id = req.params.id;
  if (!/^\d+$/.test(id)) return noEncontrada(res, 'esa bicicleta');
  const nuevo = U.str(req.body.estado, 30);
  const motivo = U.str(req.body.motivo, 250);
  try {
    if (motivo.length < 5) throw new U.AppError('Escribe el motivo del cambio de estado (mínimo 5 caracteres).');
    const aviso = await transaction(async (conn) => {
      const [act] = await q(conn, `SELECT eb.nombre_estado AS estado FROM bicicleta b JOIN estado_bicicleta eb ON eb.id_estado = b.id_estado WHERE b.id_bicicleta = :id FOR UPDATE`, { id: Number(id) });
      if (!act) throw new U.AppError('La bicicleta no existe.');
      const [dest] = await q(conn, `SELECT nombre_estado, permite_reserva FROM estado_bicicleta WHERE nombre_estado = :n`, { n: nuevo });
      if (!dest) throw new U.AppError('Elige un estado válido.');
      if (act.estado === 'En renta') throw new U.AppError('La bicicleta está en renta; su estado cambia al registrar la devolución en mostrador.');
      if (dest.nombre_estado === 'En renta') throw new U.AppError('El estado «En renta» solo se asigna al entregar una reserva.');
      if (act.estado === dest.nombre_estado) throw new U.AppError('La bicicleta ya tiene ese estado.');
      await O.cambiarEstado(conn, Number(id), dest.nombre_estado, O.empleadoId(req.session.user), `Cambio manual: ${motivo}`);
      if (dest.permite_reserva === 'N') {
        const [fut] = await q(conn,
          `SELECT COUNT(*) AS n FROM detalle_reserva dr JOIN reserva r ON r.id_reserva = dr.id_reserva
            WHERE dr.id_bicicleta = :id AND r.estado_reserva IN ('PENDIENTE_PAGO','CONFIRMADA') AND r.fecha_fin_programada > SYSTIMESTAMP`, { id: Number(id) });
        if (fut.n) return `Atención: la bicicleta tiene ${fut.n} reserva(s) futura(s); reemplázala en mostrador antes de la entrega.`;
      }
      return null;
    });
    U.flash(req, aviso ? 'warn' : 'ok', aviso || `Estado cambiado a «${nuevo}».`);
  } catch (err) {
    const m = U.friendlyError(err);
    if (!m) throw err;
    U.flash(req, 'error', m);
  }
  res.redirect(`/admin/bicicletas/${id}`);
});

// =============================================================== TIPOS
async function pantallaTipos(req, res, { errores = [], v = null, editar = null, status = 200 } = {}) {
  const tipos = await query(
    `SELECT t.id_tipo_bicicleta AS id, t.nombre_tipo, t.descripcion, t.uso_sugerido, t.edad_estatura_rec, t.es_electrica,
            (SELECT COUNT(*) FROM bicicleta b WHERE b.id_tipo_bicicleta = t.id_tipo_bicicleta) AS bicis
       FROM tipo_bicicleta t ORDER BY t.id_tipo_bicicleta`);
  const sel = editar ? tipos.find((t) => String(t.id) === String(editar)) : null;
  const form = v || (sel ? { nombre_tipo: sel.nombre_tipo, descripcion: sel.descripcion, uso_sugerido: sel.uso_sugerido || '', edad_estatura_rec: sel.edad_estatura_rec || '', es_electrica: sel.es_electrica === 'S' } : { nombre_tipo: '', descripcion: '', uso_sugerido: '', edad_estatura_rec: '', es_electrica: false });
  res.status(status).render('admin_tipos', { titulo: 'Tipos de bicicleta', seccion: 'tipos', tipos, sel, v: form, errores });
}

function validarTipo(b) {
  const v = { nombre_tipo: U.str(b.nombre_tipo, 30), descripcion: U.str(b.descripcion, 250), uso_sugerido: U.str(b.uso_sugerido, 150), edad_estatura_rec: U.str(b.edad_estatura_rec, 100), es_electrica: b.es_electrica === 'on' };
  const errs = [];
  if (v.nombre_tipo.length < 2) errs.push('Escribe el nombre del tipo (mínimo 2 caracteres).');
  if (v.descripcion.length < 5) errs.push('Escribe una descripción (mínimo 5 caracteres).');
  return { v, errs };
}

router.get('/admin/tipos', (req, res) => pantallaTipos(req, res, { editar: req.query.editar }));

router.post('/admin/tipos', async (req, res) => {
  const { v, errs } = validarTipo(req.body || {});
  if (errs.length) return pantallaTipos(req, res, { errores: errs, v, status: 400 });
  try {
    await transaction((conn) => conn.execute(
      `INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica) VALUES (:n, :d, :u, :e, :el)`,
      { n: v.nombre_tipo, d: v.descripcion, u: v.uso_sugerido || null, e: v.edad_estatura_rec || null, el: v.es_electrica ? 'S' : 'N' }));
    U.flash(req, 'ok', `Tipo «${v.nombre_tipo}» creado. Define su tarifa en la sección Tarifas para poder rentarlo.`);
    res.redirect('/admin/tipos');
  } catch (err) { return fail(err, res, (errores) => pantallaTipos(req, res, { errores, v, status: 400 })); }
});

router.post('/admin/tipos/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return noEncontrada(res, 'ese tipo');
  const { v, errs } = validarTipo(req.body || {});
  if (errs.length) return pantallaTipos(req, res, { errores: errs, v, editar: req.params.id, status: 400 });
  try {
    await transaction(async (conn) => {
      const r = await conn.execute(
        `UPDATE tipo_bicicleta SET nombre_tipo = :n, descripcion = :d, uso_sugerido = :u, edad_estatura_rec = :e, es_electrica = :el WHERE id_tipo_bicicleta = :id`,
        { n: v.nombre_tipo, d: v.descripcion, u: v.uso_sugerido || null, e: v.edad_estatura_rec || null, el: v.es_electrica ? 'S' : 'N', id: Number(req.params.id) });
      if (!r.rowsAffected) throw new U.AppError('El tipo no existe.');
    });
    U.flash(req, 'ok', 'Tipo actualizado.');
    res.redirect('/admin/tipos');
  } catch (err) { return fail(err, res, (errores) => pantallaTipos(req, res, { errores, v, editar: req.params.id, status: 400 })); }
});

// =============================================================== TARIFAS (RN-17: nunca se sobrescriben)
async function pantallaTarifas(req, res, { errores = [], v = null, status = 200 } = {}) {
  const tipoFiltro = /^\d+$/.test(String(req.query.tipo || '')) ? Number(req.query.tipo) : null;
  const tipos = await query(`SELECT id_tipo_bicicleta AS id, nombre_tipo FROM tipo_bicicleta ORDER BY id_tipo_bicicleta`);
  const tarifas = await query(
    `SELECT tf.id_tarifa, tb.nombre_tipo, tf.id_tipo_bicicleta AS id_tipo, tf.precio_hora, tf.precio_dia, tf.deposito_garantia,
            TO_CHAR(tf.fecha_inicio_vigencia, 'DD/MM/YYYY') AS desde, TO_CHAR(tf.fecha_fin_vigencia, 'DD/MM/YYYY') AS hasta,
            CASE WHEN tf.fecha_inicio_vigencia <= TRUNC(SYSDATE) AND (tf.fecha_fin_vigencia IS NULL OR tf.fecha_fin_vigencia >= TRUNC(SYSDATE)) THEN 1 ELSE 0 END AS vigente
       FROM tarifa tf JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = tf.id_tipo_bicicleta
      ORDER BY tb.id_tipo_bicicleta, tf.fecha_inicio_vigencia DESC`);
  // Comprobación RN-17: precio congelado en las rentas vs tarifa vigente hoy.
  const binds = {};
  let filtro = '';
  if (tipoFiltro) { filtro = 'AND tb.id_tipo_bicicleta = :tipo'; binds.tipo = tipoFiltro; }
  const rentas = await query(
    `SELECT r.folio, tb.nombre_tipo, b.codigo_inventario, TO_CHAR(r.fecha_reserva, 'DD/MM/YYYY HH24:MI') AS fecha,
            dr.precio_hora_aplicado, dr.precio_dia_aplicado, tf.precio_hora AS hora_actual, tf.precio_dia AS dia_actual
       FROM detalle_reserva dr JOIN reserva r ON r.id_reserva = dr.id_reserva JOIN bicicleta b ON b.id_bicicleta = dr.id_bicicleta
       JOIN tipo_bicicleta tb ON tb.id_tipo_bicicleta = b.id_tipo_bicicleta
       LEFT JOIN tarifa tf ON tf.id_tipo_bicicleta = tb.id_tipo_bicicleta AND tf.fecha_inicio_vigencia <= TRUNC(SYSDATE)
            AND (tf.fecha_fin_vigencia IS NULL OR tf.fecha_fin_vigencia >= TRUNC(SYSDATE))
      WHERE r.estado_reserva <> 'CANCELADA' ${filtro}
      ORDER BY r.fecha_reserva DESC, r.id_reserva DESC FETCH FIRST 10 ROWS ONLY`, binds);
  const t = await hoy();
  res.status(status).render('admin_tarifas', { titulo: 'Tarifas', seccion: 'tarifas', tipos, tarifas, rentas, tipoFiltro, hoy: t.d, errores,
    v: v || { id_tipo: tipoFiltro ? String(tipoFiltro) : '', precio_hora: '', precio_dia: '', deposito_garantia: '', desde: t.d } });
}

router.get('/admin/tarifas', (req, res) => pantallaTarifas(req, res));

router.post('/admin/tarifas', async (req, res) => {
  const b = req.body || {};
  const v = { id_tipo: U.str(b.id_tipo, 6), precio_hora: U.str(b.precio_hora, 12), precio_dia: U.str(b.precio_dia, 12), deposito_garantia: U.str(b.deposito_garantia, 12), desde: U.str(b.desde, 10) };
  const errs = [];
  const ph = U.parseMonto(v.precio_hora, { min: 0.01, max: 999999.99 });
  const pd = U.parseMonto(v.precio_dia, { min: 0.01, max: 999999.99 });
  const dep = U.parseMonto(v.deposito_garantia, { min: 0, max: 999999.99 });
  if (!/^\d+$/.test(v.id_tipo)) errs.push('Elige el tipo de bicicleta.');
  if (ph === null) errs.push('La tarifa por hora debe ser mayor a 0.');
  if (pd === null) errs.push('La tarifa por día debe ser mayor a 0.');
  if (ph !== null && pd !== null && pd <= ph) errs.push('La tarifa por día debe ser mayor que la tarifa por hora.');
  if (dep === null) errs.push('El depósito en garantía debe ser 0 o más.');
  if (!U.isIsoDate(v.desde)) errs.push('Indica la fecha desde la cual aplica la nueva tarifa.');
  if (errs.length) return pantallaTarifas(req, res, { errores: errs, v, status: 400 });
  try {
    await transaction(async (conn) => {
      const [t] = await q(conn, `SELECT TO_CHAR(SYSDATE, 'YYYY-MM-DD') AS hoy FROM dual`);
      if (v.desde < t.hoy) throw new U.AppError('La nueva tarifa no puede empezar en una fecha pasada.');
      const [tipo] = await q(conn, `SELECT id_tipo_bicicleta FROM tipo_bicicleta WHERE id_tipo_bicicleta = :id FOR UPDATE`, { id: Number(v.id_tipo) });
      if (!tipo) throw new U.AppError('El tipo de bicicleta no existe.');
      const [fut] = await q(conn,
        `SELECT COUNT(*) AS n FROM tarifa WHERE id_tipo_bicicleta = :id AND fecha_inicio_vigencia >= TO_DATE(:d, 'YYYY-MM-DD')`, { id: Number(v.id_tipo), d: v.desde });
      if (fut.n) throw new U.AppError('Ya existe una tarifa que empieza en esa fecha o después; elige una fecha posterior.');
      const [abierta] = await q(conn,
        `SELECT id_tarifa, TO_CHAR(fecha_inicio_vigencia, 'YYYY-MM-DD') AS ini, TO_CHAR(fecha_inicio_vigencia + 2, 'DD/MM/YYYY') AS minimo
           FROM tarifa WHERE id_tipo_bicicleta = :id AND fecha_fin_vigencia IS NULL FOR UPDATE`, { id: Number(v.id_tipo) });
      if (abierta) {
        // Se cierra la tarifa anterior (queda en el historial); nunca se borra ni se cambia su precio.
        const [ok] = await q(conn, `SELECT CASE WHEN TO_DATE(:d, 'YYYY-MM-DD') - 1 > fecha_inicio_vigencia THEN 1 ELSE 0 END AS ok FROM tarifa WHERE id_tarifa = :t`, { d: v.desde, t: abierta.id_tarifa });
        if (!ok.ok) throw new U.AppError(`La tarifa vigente inició el ${abierta.ini.split('-').reverse().join('/')}; para conservar el historial, la nueva debe empezar el ${abierta.minimo} o después.`);
        await conn.execute(`UPDATE tarifa SET fecha_fin_vigencia = TO_DATE(:d, 'YYYY-MM-DD') - 1 WHERE id_tarifa = :t`, { d: v.desde, t: abierta.id_tarifa });
      }
      await conn.execute(
        `INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia)
         VALUES (:tipo, :ph, :pd, :dep, TO_DATE(:d, 'YYYY-MM-DD'))`,
        { tipo: Number(v.id_tipo), ph, pd, dep, d: v.desde });
    });
    U.flash(req, 'ok', 'Nueva tarifa registrada. La anterior se conserva en el historial y las rentas ya hechas mantienen su precio (RN-17).');
    res.redirect(`/admin/tarifas?tipo=${encodeURIComponent(v.id_tipo)}`);
  } catch (err) { return fail(err, res, (errores) => pantallaTarifas(req, res, { errores, v, status: 400 })); }
});

// =============================================================== TEMPORADAS
async function pantallaTemporadas(req, res, { errores = [], v = null, editar = null, status = 200 } = {}) {
  const temporadas = await query(
    `SELECT id_temporada AS id, nombre_temporada, porcentaje_incremento, TO_CHAR(fecha_inicio, 'DD/MM/YYYY') AS ini, TO_CHAR(fecha_fin, 'DD/MM/YYYY') AS fin,
            TO_CHAR(fecha_inicio, 'YYYY-MM-DD') AS ini_iso, TO_CHAR(fecha_fin, 'YYYY-MM-DD') AS fin_iso
       FROM temporada ORDER BY fecha_inicio DESC`);
  const sel = editar ? temporadas.find((t) => String(t.id) === String(editar)) : null;
  const form = v || (sel ? { nombre_temporada: sel.nombre_temporada, porcentaje_incremento: String(sel.porcentaje_incremento), fecha_inicio: sel.ini_iso, fecha_fin: sel.fin_iso }
    : { nombre_temporada: '', porcentaje_incremento: '', fecha_inicio: '', fecha_fin: '' });
  res.status(status).render('admin_temporadas', { titulo: 'Temporadas', seccion: 'temporadas', temporadas, sel, v: form, errores });
}

function validarTemporada(b) {
  const v = { nombre_temporada: U.str(b.nombre_temporada, 60), porcentaje_incremento: U.str(b.porcentaje_incremento, 6), fecha_inicio: U.str(b.fecha_inicio, 10), fecha_fin: U.str(b.fecha_fin, 10) };
  const errs = [];
  if (v.nombre_temporada.length < 3) errs.push('Escribe el nombre de la temporada (mínimo 3 caracteres).');
  const pct = U.parseMonto(v.porcentaje_incremento, { min: 0, max: 200 });
  if (pct === null) errs.push('El porcentaje de incremento debe estar entre 0 y 200.');
  if (!U.isIsoDate(v.fecha_inicio) || !U.isIsoDate(v.fecha_fin)) errs.push('Indica la fecha de inicio y de fin.');
  else if (v.fecha_fin < v.fecha_inicio) errs.push('La fecha de fin no puede ser anterior a la de inicio.');
  return { v, errs, pct };
}

router.get('/admin/temporadas', (req, res) => pantallaTemporadas(req, res, { editar: req.query.editar }));

router.post('/admin/temporadas', async (req, res) => {
  const { v, errs, pct } = validarTemporada(req.body || {});
  if (errs.length) return pantallaTemporadas(req, res, { errores: errs, v, status: 400 });
  try {
    await transaction((conn) => conn.execute(
      `INSERT INTO temporada (nombre_temporada, porcentaje_incremento, fecha_inicio, fecha_fin) VALUES (:n, :p, TO_DATE(:i, 'YYYY-MM-DD'), TO_DATE(:f, 'YYYY-MM-DD'))`,
      { n: v.nombre_temporada, p: pct, i: v.fecha_inicio, f: v.fecha_fin }));
    U.flash(req, 'ok', 'Temporada registrada. Se aplicará a las reservas cuyo inicio caiga en esas fechas.');
    res.redirect('/admin/temporadas');
  } catch (err) { return fail(err, res, (errores) => pantallaTemporadas(req, res, { errores, v, status: 400 })); }
});

router.post('/admin/temporadas/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return noEncontrada(res, 'esa temporada');
  const { v, errs, pct } = validarTemporada(req.body || {});
  if (errs.length) return pantallaTemporadas(req, res, { errores: errs, v, editar: req.params.id, status: 400 });
  try {
    await transaction(async (conn) => {
      const r = await conn.execute(
        `UPDATE temporada SET nombre_temporada = :n, porcentaje_incremento = :p, fecha_inicio = TO_DATE(:i, 'YYYY-MM-DD'), fecha_fin = TO_DATE(:f, 'YYYY-MM-DD') WHERE id_temporada = :id`,
        { n: v.nombre_temporada, p: pct, i: v.fecha_inicio, f: v.fecha_fin, id: Number(req.params.id) });
      if (!r.rowsAffected) throw new U.AppError('La temporada no existe.');
    });
    U.flash(req, 'ok', 'Temporada actualizada. Las reservas ya creadas conservan sus montos.');
    res.redirect('/admin/temporadas');
  } catch (err) { return fail(err, res, (errores) => pantallaTemporadas(req, res, { errores, v, editar: req.params.id, status: 400 })); }
});

module.exports = router;
