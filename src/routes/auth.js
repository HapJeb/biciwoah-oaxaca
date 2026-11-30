const express = require('express');
const bcrypt = require('bcryptjs');
const { query, queryOne, run, transaction, oracledb } = require('../db');
const { requireLogin } = require('../middleware/auth');
const U = require('../util');

const router = express.Router();
const TIPOS_ID = ['INE', 'PASAPORTE', 'LICENCIA', 'OTRA'];

// --- Límite sencillo de intentos de acceso (en memoria): 5 fallos => 15 min de bloqueo ---
const intentos = new Map();
const MAX = 5, VENTANA = 15 * 60 * 1000;
function bloqueado(key) {
  const e = intentos.get(key);
  if (!e) return false;
  if (Date.now() - e.desde > VENTANA) { intentos.delete(key); return false; }
  return e.n >= MAX;
}
function falla(key) {
  const e = intentos.get(key);
  if (!e || Date.now() - e.desde > VENTANA) intentos.set(key, { n: 1, desde: Date.now() });
  else e.n++;
}

const regenerate = (req) => new Promise((ok, no) => req.session.regenerate((e) => (e ? no(e) : ok())));

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(U.homeFor(req.session.user.rol));
  res.render('login', { titulo: 'Iniciar sesión', error: null, email: '' });
});

router.post('/login', async (req, res) => {
  const email = U.str(req.body.email, 100).toLowerCase();
  const password = String(req.body.password || '');
  const key = `${req.ip}|${email}`;
  const fail = (status, error) => res.status(status).render('login', { titulo: 'Iniciar sesión', error, email });
  if (bloqueado(key)) return fail(429, 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.');

  const u = await queryOne(
    `SELECT id_usuario, nombre, apellido_paterno, email, rol, password_hash, estatus FROM usuario WHERE LOWER(email) = :email`,
    { email });
  let ok = false;
  if (u) { try { ok = await bcrypt.compare(password, u.password_hash); } catch (_) { ok = false; } }
  if (!u || !ok) { falla(key); return fail(401, 'Correo o contraseña incorrectos.'); }
  if (u.estatus !== 'A') return fail(403, 'Tu cuenta está bloqueada. Contacta a la tienda.');

  let staff = null;
  if (u.rol !== 'CLIENTE') {
    staff = await queryOne(
      `SELECT e.id_empleado, e.id_sucursal, e.puesto, e.activo, s.nombre AS sucursal
         FROM empleado e JOIN sucursal s ON s.id_sucursal = e.id_sucursal WHERE e.id_usuario = :id`, { id: u.id_usuario });
    if (!staff || staff.activo !== 'S') return fail(403, 'Tu cuenta de personal no está activa.');
  }
  intentos.delete(key);
  const next = U.safeNext(req.session.next);
  await regenerate(req);
  req.session.user = {
    id: u.id_usuario, nombre: u.nombre, apellido: u.apellido_paterno, email: u.email, rol: u.rol,
    id_empleado: staff ? staff.id_empleado : null, id_sucursal: staff ? staff.id_sucursal : null,
    sucursal: staff ? staff.sucursal : null, puesto: staff ? staff.puesto : null
  };
  await run(`UPDATE usuario SET ultimo_acceso = SYSTIMESTAMP WHERE id_usuario = :id`, { id: u.id_usuario });
  U.flash(req, 'ok', `¡Bienvenido(a), ${u.nombre}!`);
  res.redirect(next || U.homeFor(u.rol));
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ------------------------------ Registro ------------------------------
const FORM_VACIO = {
  nombre: '', apellido_paterno: '', apellido_materno: '', email: '', telefono: '', tipo_identificacion: 'INE',
  numero_identificacion: '', pais_origen: 'México', fecha_nacimiento: '', contacto_nombre: '', contacto_parentesco: '', contacto_telefono: ''
};

router.get('/registro', (req, res) => {
  if (req.session.user) return res.redirect(U.homeFor(req.session.user.rol));
  res.render('registro', { titulo: 'Crear cuenta', errores: [], v: FORM_VACIO, TIPOS_ID });
});

router.post('/registro', async (req, res) => {
  const b = req.body || {};
  const v = {
    nombre: U.str(b.nombre, 50), apellido_paterno: U.str(b.apellido_paterno, 50), apellido_materno: U.str(b.apellido_materno, 50),
    email: U.str(b.email, 100).toLowerCase(), telefono: U.str(b.telefono, 20), tipo_identificacion: U.str(b.tipo_identificacion, 20),
    numero_identificacion: U.str(b.numero_identificacion, 30), pais_origen: U.str(b.pais_origen, 50), fecha_nacimiento: U.str(b.fecha_nacimiento, 10),
    contacto_nombre: U.str(b.contacto_nombre, 100), contacto_parentesco: U.str(b.contacto_parentesco, 30), contacto_telefono: U.str(b.contacto_telefono, 20)
  };
  const password = String(b.password || '');
  const errores = [];
  if (v.nombre.length < 2) errores.push('Escribe tu nombre.');
  if (v.apellido_paterno.length < 2) errores.push('Escribe tu apellido paterno.');
  if (!U.isEmail(v.email)) errores.push('El correo electrónico no es válido.');
  if (!U.isPhone(v.telefono)) errores.push('El teléfono debe tener entre 8 y 20 dígitos (puede incluir + y espacios).');
  if (!TIPOS_ID.includes(v.tipo_identificacion)) errores.push('Elige un tipo de identificación.');
  if (v.numero_identificacion.length < 4) errores.push('Escribe el número de tu identificación.');
  if (v.pais_origen.length < 2) errores.push('Escribe tu país de origen.');
  if (!U.isIsoDate(v.fecha_nacimiento)) errores.push('La fecha de nacimiento no es válida.');
  else if (v.fecha_nacimiento > new Date().toISOString().slice(0, 10)) errores.push('La fecha de nacimiento no puede ser futura.');
  if (v.contacto_nombre.length < 3) errores.push('Escribe el nombre de tu contacto de emergencia.');
  if (v.contacto_parentesco.length < 3) errores.push('Escribe el parentesco del contacto de emergencia.');
  if (!U.isPhone(v.contacto_telefono)) errores.push('El teléfono del contacto de emergencia no es válido.');
  const pwErr = U.passwordProblem(password);
  if (pwErr) errores.push(pwErr);
  if (password !== String(b.password2 || '')) errores.push('Las contraseñas no coinciden.');

  if (!errores.length) {
    try {
      const hash = await bcrypt.hash(password, 12);
      await transaction(async (conn) => {
        const r = await conn.execute(
          `INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion,
                                numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
           VALUES (:nombre, :ap, :am, :email, :tel, :tipo, :num, :pais, TO_DATE(:fnac, 'YYYY-MM-DD'), :hash, 'CLIENTE')
           RETURNING id_usuario INTO :id`,
          { nombre: v.nombre, ap: v.apellido_paterno, am: v.apellido_materno || null, email: v.email, tel: v.telefono,
            tipo: v.tipo_identificacion, num: v.numero_identificacion, pais: v.pais_origen, fnac: v.fecha_nacimiento, hash,
            id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
        await conn.execute(
          `INSERT INTO contacto_emergencia (id_usuario, nombre_completo, parentesco, telefono) VALUES (:u, :n, :p, :t)`,
          { u: r.outBinds.id[0], n: v.contacto_nombre, p: v.contacto_parentesco, t: v.contacto_telefono });
      });
      U.flash(req, 'ok', 'Cuenta creada. Ya puedes iniciar sesión.');
      return res.redirect('/login');
    } catch (err) {
      const msg = U.friendlyError(err);
      if (!msg) throw err;
      errores.push(msg);
    }
  }
  res.status(400).render('registro', { titulo: 'Crear cuenta', errores, v, TIPOS_ID });
});

// ------------------------------ Perfil ------------------------------
async function cargarPerfil(id) {
  const u = await queryOne(
    `SELECT id_usuario, nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion,
            pais_origen, TO_CHAR(fecha_nacimiento, 'DD/MM/YYYY') AS nacimiento, rol,
            TO_CHAR(fecha_registro, 'DD/MM/YYYY') AS registro, TO_CHAR(ultimo_acceso, 'DD/MM/YYYY HH24:MI') AS acceso
       FROM usuario WHERE id_usuario = :id`, { id });
  const c = await queryOne(`SELECT nombre_completo, parentesco, telefono FROM contacto_emergencia WHERE id_usuario = :id FETCH FIRST 1 ROWS ONLY`, { id });
  return { u, c };
}

router.get('/perfil', requireLogin, async (req, res) => {
  const { u, c } = await cargarPerfil(req.session.user.id);
  res.render('perfil', { titulo: 'Mi perfil', p: u, c, errores: [], errPw: [] });
});

router.post('/perfil', requireLogin, async (req, res) => {
  const id = req.session.user.id;
  const b = req.body || {};
  const telefono = U.str(b.telefono, 20), pais = U.str(b.pais_origen, 50);
  const cn = U.str(b.contacto_nombre, 100), cp = U.str(b.contacto_parentesco, 30), ct = U.str(b.contacto_telefono, 20);
  const errores = [];
  if (!U.isPhone(telefono)) errores.push('El teléfono no es válido.');
  if (pais.length < 2) errores.push('Escribe tu país de origen.');
  const esCliente = req.session.user.rol === 'CLIENTE';
  if (esCliente) {
    if (cn.length < 3) errores.push('Escribe el nombre del contacto de emergencia.');
    if (cp.length < 3) errores.push('Escribe el parentesco del contacto.');
    if (!U.isPhone(ct)) errores.push('El teléfono del contacto no es válido.');
  }
  if (!errores.length) {
    await transaction(async (conn) => {
      await conn.execute(`UPDATE usuario SET telefono = :t, pais_origen = :p WHERE id_usuario = :id`, { t: telefono, p: pais, id });
      if (esCliente) {
        const r = await conn.execute(
          `UPDATE contacto_emergencia SET nombre_completo = :n, parentesco = :pa, telefono = :t WHERE id_usuario = :id`,
          { n: cn, pa: cp, t: ct, id });
        if (!r.rowsAffected) {
          await conn.execute(`INSERT INTO contacto_emergencia (id_usuario, nombre_completo, parentesco, telefono) VALUES (:id, :n, :pa, :t)`,
            { id, n: cn, pa: cp, t: ct });
        }
      }
    });
    U.flash(req, 'ok', 'Perfil actualizado.');
    return res.redirect('/perfil');
  }
  const { u, c } = await cargarPerfil(id);
  res.status(400).render('perfil', { titulo: 'Mi perfil', p: u, c, errores, errPw: [] });
});

router.post('/perfil/password', requireLogin, async (req, res) => {
  const id = req.session.user.id;
  const actual = String(req.body.actual || ''), nueva = String(req.body.nueva || '');
  const errPw = [];
  const row = await queryOne(`SELECT password_hash FROM usuario WHERE id_usuario = :id`, { id });
  let ok = false;
  try { ok = await bcrypt.compare(actual, row.password_hash); } catch (_) { ok = false; }
  if (!ok) errPw.push('La contraseña actual no es correcta.');
  const pwErr = U.passwordProblem(nueva);
  if (pwErr) errPw.push(pwErr);
  if (nueva !== String(req.body.nueva2 || '')) errPw.push('Las contraseñas nuevas no coinciden.');
  if (!errPw.length) {
    await run(`UPDATE usuario SET password_hash = :h WHERE id_usuario = :id`, { h: await bcrypt.hash(nueva, 12), id });
    U.flash(req, 'ok', 'Contraseña actualizada.');
    return res.redirect('/perfil');
  }
  const { u, c } = await cargarPerfil(id);
  res.status(400).render('perfil', { titulo: 'Mi perfil', p: u, c, errores: [], errPw });
});

module.exports = router;
