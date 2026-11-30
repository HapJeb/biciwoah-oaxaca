// Administración: sucursales (con horarios) y usuarios.
const express = require('express');
const bcrypt = require('bcryptjs');
const { query, queryOne, transaction, q, oracledb } = require('../db');
const { requireRole } = require('../middleware/auth');
const U = require('../util');

const router = express.Router();
router.use('/admin', requireRole('ADMIN'));

const noEncontrada = (res, what) => res.status(404).render('error', { titulo: 'No encontrado', mensaje: `No encontramos ${what}.` });
const fail = (err, res, render) => { const m = U.friendlyError(err); if (!m) throw err; return render(err.lista || [m]); };
const TIPOS_ID = ['INE', 'PASAPORTE', 'LICENCIA', 'OTRA'];
const HORA_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const PUESTOS = { EMPLEADO: ['MOSTRADOR', 'MECANICO', 'GERENTE'], ADMIN: ['ADMINISTRADOR'] };

// =============================================================== SUCURSALES
const VACIA_SUC = { nombre: '', calle_numero: '', barrio_colonia: '', codigo_postal: '', telefono: '', latitud: '', longitud: '', capacidad_maxima: '30', activa: true };

async function pantallaSucursales(req, res, { errores = [], v = null, hor = null, editar = null, status = 200 } = {}) {
  const sucursales = await query(
    `SELECT s.id_sucursal AS id, s.nombre, s.calle_numero, s.barrio_colonia, s.codigo_postal, s.telefono, s.latitud, s.longitud, s.capacidad_maxima, s.activa,
            (SELECT COUNT(*) FROM bicicleta b WHERE b.id_sucursal_actual = s.id_sucursal) AS bicis,
            (SELECT COUNT(*) FROM empleado e WHERE e.id_sucursal = s.id_sucursal AND e.activo = 'S') AS empleados
       FROM sucursal s ORDER BY s.id_sucursal`);
  const sel = editar ? sucursales.find((s) => String(s.id) === String(editar)) : null;
  let horarios = hor;
  if (!horarios) {
    horarios = {};
    const rows = sel ? await query(`SELECT dia_semana, hora_apertura, hora_cierre FROM horario_sucursal WHERE id_sucursal = :id`, { id: sel.id }) : [];
    for (const d of U.DIAS_ORDEN) {
      const r = rows.find((x) => x.dia_semana === d);
      horarios[d] = r ? { abre: true, ap: r.hora_apertura, ci: r.hora_cierre } : { abre: !sel, ap: '09:00', ci: '19:00' };
    }
  }
  const form = v || (sel ? { nombre: sel.nombre, calle_numero: sel.calle_numero, barrio_colonia: sel.barrio_colonia, codigo_postal: sel.codigo_postal, telefono: sel.telefono,
    latitud: sel.latitud == null ? '' : String(sel.latitud), longitud: sel.longitud == null ? '' : String(sel.longitud), capacidad_maxima: String(sel.capacidad_maxima), activa: sel.activa === 'S' } : VACIA_SUC);
  res.status(status).render('admin_sucursales', { titulo: 'Sucursales', seccion: 'sucursales', sucursales, sel, v: form, horarios, DIAS_ORDEN: U.DIAS_ORDEN, DIAS_LABEL: U.DIAS_LABEL, errores });
}

function validarSucursal(b) {
  const v = {
    nombre: U.str(b.nombre, 50), calle_numero: U.str(b.calle_numero, 100), barrio_colonia: U.str(b.barrio_colonia, 50), codigo_postal: U.str(b.codigo_postal, 5),
    telefono: U.str(b.telefono, 20), latitud: U.str(b.latitud, 12), longitud: U.str(b.longitud, 12), capacidad_maxima: U.str(b.capacidad_maxima, 4), activa: b.activa === 'on'
  };
  const errs = [];
  if (v.nombre.length < 3) errs.push('Escribe el nombre de la sucursal.');
  if (v.calle_numero.length < 3) errs.push('Escribe la calle y el número.');
  if (v.barrio_colonia.length < 3) errs.push('Escribe el barrio o la colonia.');
  if (!/^[0-9]{5}$/.test(v.codigo_postal)) errs.push('El código postal debe tener 5 dígitos.');
  if (!U.isPhone(v.telefono)) errs.push('El teléfono no es válido.');
  const num = (s, min, max) => (s === '' ? undefined : (/^-?\d+(\.\d{1,6})?$/.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : null));
  const lat = num(v.latitud, -90, 90), lon = num(v.longitud, -180, 180);
  if (lat === null) errs.push('La latitud debe estar entre -90 y 90.');
  if (lon === null) errs.push('La longitud debe estar entre -180 y 180.');
  const cap = U.parseEntero(v.capacidad_maxima, 1, 9999);
  if (cap === null) errs.push('La capacidad máxima debe ser un número de 1 a 9999.');
  const hor = {};
  let abiertos = 0;
  for (const d of U.DIAS_ORDEN) {
    const abre = b[`abre_${d}`] === 'on';
    const ap = U.str(b[`ap_${d}`], 5), ci = U.str(b[`ci_${d}`], 5);
    hor[d] = { abre, ap, ci };
    if (abre) {
      abiertos++;
      if (!HORA_RE.test(ap) || !HORA_RE.test(ci)) errs.push(`${U.DIAS_LABEL[d]}: indica horas válidas (HH:MM).`);
      else if (ci <= ap) errs.push(`${U.DIAS_LABEL[d]}: la hora de cierre debe ser posterior a la de apertura.`);
    }
  }
  if (!abiertos) errs.push('La sucursal debe abrir al menos un día de la semana.');
  return { v, errs, hor, lat: lat === undefined ? null : lat, lon: lon === undefined ? null : lon, cap };
}

async function guardarHorarios(conn, idSucursal, hor) {
  await conn.execute(`DELETE FROM horario_sucursal WHERE id_sucursal = :id`, { id: idSucursal });
  for (const d of U.DIAS_ORDEN) {
    if (!hor[d].abre) continue;
    await conn.execute(`INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (:s, :d, :a, :c)`,
      { s: idSucursal, d, a: hor[d].ap, c: hor[d].ci });
  }
}

router.get('/admin/sucursales', (req, res) => pantallaSucursales(req, res, { editar: req.query.editar }));

router.post('/admin/sucursales', async (req, res) => {
  const { v, errs, hor, lat, lon, cap } = validarSucursal(req.body || {});
  if (errs.length) return pantallaSucursales(req, res, { errores: errs, v, hor, status: 400 });
  try {
    await transaction(async (conn) => {
      const r = await conn.execute(
        `INSERT INTO sucursal (nombre, calle_numero, barrio_colonia, codigo_postal, telefono, latitud, longitud, capacidad_maxima, activa)
         VALUES (:n, :c, :b, :cp, :t, :lat, :lon, :cap, :act) RETURNING id_sucursal INTO :id`,
        { n: v.nombre, c: v.calle_numero, b: v.barrio_colonia, cp: v.codigo_postal, t: v.telefono, lat, lon, cap, act: v.activa ? 'S' : 'N', id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
      await guardarHorarios(conn, r.outBinds.id[0], hor);
    });
    U.flash(req, 'ok', 'Sucursal registrada.');
    res.redirect('/admin/sucursales');
  } catch (err) { return fail(err, res, (errores) => pantallaSucursales(req, res, { errores, v, hor, status: 400 })); }
});

router.post('/admin/sucursales/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return noEncontrada(res, 'esa sucursal');
  const { v, errs, hor, lat, lon, cap } = validarSucursal(req.body || {});
  if (errs.length) return pantallaSucursales(req, res, { errores: errs, v, hor, editar: req.params.id, status: 400 });
  const id = Number(req.params.id);
  try {
    await transaction(async (conn) => {
      const r = await conn.execute(
        `UPDATE sucursal SET nombre = :n, calle_numero = :c, barrio_colonia = :b, codigo_postal = :cp, telefono = :t, latitud = :lat, longitud = :lon, capacidad_maxima = :cap, activa = :act
          WHERE id_sucursal = :id`,
        { n: v.nombre, c: v.calle_numero, b: v.barrio_colonia, cp: v.codigo_postal, t: v.telefono, lat, lon, cap, act: v.activa ? 'S' : 'N', id });
      if (!r.rowsAffected) throw new U.AppError('La sucursal no existe.');
      await guardarHorarios(conn, id, hor);
    });
    U.flash(req, 'ok', 'Sucursal actualizada.');
    res.redirect('/admin/sucursales');
  } catch (err) { return fail(err, res, (errores) => pantallaSucursales(req, res, { errores, v, hor, editar: req.params.id, status: 400 })); }
});

// =============================================================== USUARIOS
const VACIO_USR = { nombre: '', apellido_paterno: '', apellido_materno: '', email: '', telefono: '', tipo_identificacion: 'INE', numero_identificacion: '', pais_origen: 'México',
  fecha_nacimiento: '', rol: 'EMPLEADO', id_sucursal: '', puesto: 'MOSTRADOR' };

async function pantallaUsuarios(req, res, { errores = [], v = null, editar = null, status = 200 } = {}) {
  const f = { rol: U.str(req.query.rol, 10), q: U.str(req.query.q, 40) };
  const binds = {};
  let where = '1 = 1';
  if (['CLIENTE', 'EMPLEADO', 'ADMIN'].includes(f.rol)) { where += ' AND u.rol = :rol'; binds.rol = f.rol; }
  if (f.q) { where += ` AND (UPPER(u.nombre || ' ' || u.apellido_paterno) LIKE :q OR UPPER(u.email) LIKE :q)`; binds.q = `%${f.q.toUpperCase()}%`; }
  const usuarios = await query(
    `SELECT u.id_usuario AS id, u.nombre, u.apellido_paterno, u.apellido_materno, u.email, u.telefono, u.rol, u.estatus, u.pais_origen,
            TO_CHAR(u.ultimo_acceso, 'DD/MM/YYYY HH24:MI') AS acceso, e.id_empleado, e.id_sucursal, e.puesto, e.activo, s.nombre AS sucursal
       FROM usuario u LEFT JOIN empleado e ON e.id_usuario = u.id_usuario LEFT JOIN sucursal s ON s.id_sucursal = e.id_sucursal
      WHERE ${where} ORDER BY u.rol, u.apellido_paterno, u.nombre FETCH FIRST 100 ROWS ONLY`, binds);
  const sucursales = await query(`SELECT id_sucursal AS id, nombre FROM sucursal WHERE activa = 'S' ORDER BY nombre`);
  let sel = null;
  if (editar && /^\d+$/.test(String(editar))) sel = usuarios.find((u) => String(u.id) === String(editar)) || null;
  if (editar && !sel && /^\d+$/.test(String(editar))) {
    const r = await query(
      `SELECT u.id_usuario AS id, u.nombre, u.apellido_paterno, u.apellido_materno, u.email, u.telefono, u.rol, u.estatus, u.pais_origen, e.id_empleado, e.id_sucursal, e.puesto, e.activo, s.nombre AS sucursal
         FROM usuario u LEFT JOIN empleado e ON e.id_usuario = u.id_usuario LEFT JOIN sucursal s ON s.id_sucursal = e.id_sucursal WHERE u.id_usuario = :id`, { id: Number(editar) });
    sel = r[0] || null;
  }
  const form = v || (sel ? { telefono: sel.telefono, estatus: sel.estatus, id_sucursal: sel.id_sucursal ? String(sel.id_sucursal) : '', puesto: sel.puesto || '', activo: sel.activo !== 'N' } : VACIO_USR);
  res.status(status).render('admin_usuarios', { titulo: 'Usuarios', seccion: 'usuarios', usuarios, sucursales, sel, v: form, f, errores, TIPOS_ID, PUESTOS, yo: req.session.user.id });
}

router.get('/admin/usuarios', (req, res) => pantallaUsuarios(req, res, { editar: req.query.editar }));

// Alta de personal (los clientes se registran solos desde el portal).
router.post('/admin/usuarios', async (req, res) => {
  const b = req.body || {};
  const v = {
    nombre: U.str(b.nombre, 50), apellido_paterno: U.str(b.apellido_paterno, 50), apellido_materno: U.str(b.apellido_materno, 50), email: U.str(b.email, 100).toLowerCase(),
    telefono: U.str(b.telefono, 20), tipo_identificacion: U.str(b.tipo_identificacion, 20), numero_identificacion: U.str(b.numero_identificacion, 30), pais_origen: U.str(b.pais_origen, 50) || 'México',
    fecha_nacimiento: U.str(b.fecha_nacimiento, 10), rol: U.str(b.rol, 10), id_sucursal: U.str(b.id_sucursal, 6), puesto: U.str(b.puesto, 20)
  };
  const password = String(b.password || '');
  const errs = [];
  if (v.nombre.length < 2) errs.push('Escribe el nombre.');
  if (v.apellido_paterno.length < 2) errs.push('Escribe el apellido paterno.');
  if (!U.isEmail(v.email)) errs.push('El correo electrónico no es válido.');
  if (!U.isPhone(v.telefono)) errs.push('El teléfono no es válido.');
  if (!TIPOS_ID.includes(v.tipo_identificacion)) errs.push('Elige el tipo de identificación.');
  if (v.numero_identificacion.length < 4) errs.push('Escribe el número de identificación.');
  if (!U.isIsoDate(v.fecha_nacimiento)) errs.push('La fecha de nacimiento no es válida.');
  else if (U.edadEn(v.fecha_nacimiento) < 18) errs.push('El personal debe ser mayor de 18 años.');
  if (!PUESTOS[v.rol]) errs.push('Elige el rol (Empleado o Administrador).');
  else if (!PUESTOS[v.rol].includes(v.puesto)) errs.push('El puesto no corresponde al rol elegido.');
  if (!/^\d+$/.test(v.id_sucursal)) errs.push('Elige la sucursal del empleado.');
  const pwErr = U.passwordProblem(password);
  if (pwErr) errs.push(pwErr);
  if (errs.length) return pantallaUsuarios(req, res, { errores: errs, v, status: 400 });
  try {
    const hash = await bcrypt.hash(password, 12);
    await transaction(async (conn) => {
      const r = await conn.execute(
        `INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
         VALUES (:n, :ap, :am, :em, :t, :ti, :ni, :p, TO_DATE(:f, 'YYYY-MM-DD'), :h, :rol) RETURNING id_usuario INTO :id`,
        { n: v.nombre, ap: v.apellido_paterno, am: v.apellido_materno || null, em: v.email, t: v.telefono, ti: v.tipo_identificacion, ni: v.numero_identificacion, p: v.pais_origen,
          f: v.fecha_nacimiento, h: hash, rol: v.rol, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
      await conn.execute(`INSERT INTO empleado (id_usuario, id_sucursal, puesto) VALUES (:u, :s, :p)`, { u: r.outBinds.id[0], s: Number(v.id_sucursal), p: v.puesto });
    });
    U.flash(req, 'ok', `Cuenta de ${v.rol === 'ADMIN' ? 'administrador' : 'empleado'} creada para ${v.nombre}.`);
    res.redirect('/admin/usuarios');
  } catch (err) { return fail(err, res, (errores) => pantallaUsuarios(req, res, { errores, v, status: 400 })); }
});

// Edición: teléfono, bloqueo/desbloqueo (RN-01), datos de empleado y restablecer contraseña.
router.post('/admin/usuarios/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return noEncontrada(res, 'ese usuario');
  const id = Number(req.params.id);
  const b = req.body || {};
  const v = { telefono: U.str(b.telefono, 20), estatus: b.estatus === 'B' ? 'B' : 'A', id_sucursal: U.str(b.id_sucursal, 6), puesto: U.str(b.puesto, 20), activo: b.activo === 'on' };
  const nueva = String(b.password || '');
  const errs = [];
  if (!U.isPhone(v.telefono)) errs.push('El teléfono no es válido.');
  if (id === req.session.user.id && v.estatus === 'B') errs.push('No puedes bloquear tu propia cuenta.');
  if (nueva) { const pe = U.passwordProblem(nueva); if (pe) errs.push(pe); }
  try {
    const hash = nueva && !errs.length ? await bcrypt.hash(nueva, 12) : null;
    await transaction(async (conn) => {
      const [u] = await q(conn, `SELECT u.rol, e.id_empleado FROM usuario u LEFT JOIN empleado e ON e.id_usuario = u.id_usuario WHERE u.id_usuario = :id`, { id });
      if (!u) throw new U.AppError('El usuario no existe.');
      if (u.id_empleado) {
        if (!/^\d+$/.test(v.id_sucursal)) errs.push('Elige la sucursal.');
        if (!(PUESTOS[u.rol] || []).includes(v.puesto)) errs.push('El puesto no corresponde al rol del usuario.');
      }
      if (errs.length) { const e = new U.AppError(errs[0]); e.lista = errs; throw e; }
      await conn.execute(`UPDATE usuario SET telefono = :t, estatus = :e${hash ? ', password_hash = :h' : ''} WHERE id_usuario = :id`,
        hash ? { t: v.telefono, e: v.estatus, h: hash, id } : { t: v.telefono, e: v.estatus, id });
      if (u.id_empleado) {
        await conn.execute(`UPDATE empleado SET id_sucursal = :s, puesto = :p, activo = :a WHERE id_empleado = :id`,
          { s: Number(v.id_sucursal), p: v.puesto, a: v.activo ? 'S' : 'N', id: u.id_empleado });
      }
    });
    U.flash(req, 'ok', 'Usuario actualizado.' + (v.estatus === 'B' ? ' La cuenta quedó bloqueada: ya no podrá iniciar sesión.' : ''));
    res.redirect('/admin/usuarios');
  } catch (err) { return fail(err, res, (errores) => pantallaUsuarios(req, res, { errores, v, editar: req.params.id, status: 400 })); }
});

module.exports = router;
