class AppError extends Error {
  constructor(message) { super(message); this.name = 'AppError'; }
}

// Convierte errores de Oracle/aplicación en un mensaje en español para el usuario.
function friendlyError(err) {
  if (!err) return null;
  if (err instanceof AppError) return err.message;
  const msg = String(err.message || err);
  const m = msg.match(/ORA-(20\d{3}):\s*([^\n]*)/);
  if (m) return m[2].trim();
  if (/ORA-00001/.test(msg)) {
    if (/UQ_USUARIO_EMAIL/i.test(msg)) return 'Ese correo electrónico ya está registrado.';
    if (/UQ_USUARIO_NUM_ID/i.test(msg)) return 'Ese número de identificación ya está registrado.';
    if (/UQ_RESERVA_FOLIO/i.test(msg)) return 'No se pudo generar el folio; intenta de nuevo.';
    if (/UQ_SUCURSAL_NOMBRE|UQ_TIPO_BICI_NOMBRE|UQ_BICI_/i.test(msg)) return 'Ya existe un registro con ese nombre o código.';
    return 'Ya existe un registro con esos datos.';
  }
  if (/ORA-02290/.test(msg)) return 'Algún dato no cumple las reglas de validación de la base de datos.';
  if (/ORA-02292/.test(msg)) return 'No se puede eliminar: hay registros que dependen de este.';
  if (/ORA-12899/.test(msg)) return 'Alguno de los textos es demasiado largo.';
  if (/ORA-01839|ORA-01843|ORA-01861|ORA-01830|ORA-01847|ORA-01858/.test(msg)) return 'Fecha u hora no válida.';
  return null;
}

const money = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const ESTADOS_RESERVA = {
  PENDIENTE_PAGO: 'Pendiente de pago',
  CONFIRMADA: 'Confirmada',
  EN_CURSO: 'En curso',
  FINALIZADA: 'Finalizada',
  CANCELADA: 'Cancelada',
  NO_PRESENTADA: 'No presentada'
};
const estadoReserva = (e) => ESTADOS_RESERVA[e] || e;

const DIAS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
const DIAS_ORDEN = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];
const DIAS_LABEL = { LUNES: 'Lunes', MARTES: 'Martes', MIERCOLES: 'Miércoles', JUEVES: 'Jueves', VIERNES: 'Viernes', SABADO: 'Sábado', DOMINGO: 'Domingo' };

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const isEmail = (s) => EMAIL_RE.test(s) && s.length <= 100;
const isPhone = (s) => /^\+?[0-9 ()-]{8,20}$/.test(s);
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00'));
const DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function edadEn(fechaIso, hoy = new Date()) {
  const [y, m, d] = fechaIso.split('-').map(Number);
  let edad = hoy.getFullYear() - y;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) edad--;
  return edad;
}

function passwordProblem(pw) {
  if (pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'La contraseña debe incluir letras y números.';
  if (pw.length > 72) return 'La contraseña es demasiado larga (máximo 72 caracteres).';
  return null;
}

const str = (v, max = 255) => String(v == null ? '' : v).trim().slice(0, max);

// Importe en pesos: acepta "1234.5" o "1,234.50"; devuelve null si no es válido (máx. 2 decimales).
function parseMonto(v, { min = 0, max = 99999999.99 } = {}) {
  const t = String(v == null ? '' : v).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}
const parseEntero = (v, min, max) => {
  const t = String(v == null ? '' : v).trim();
  if (!/^-?\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
};

function flash(req, type, text) { req.session.flash = { type, text }; }

const homeFor = (rol) => (rol === 'ADMIN' ? '/admin' : rol === 'EMPLEADO' ? '/mostrador' : '/mis-reservas');
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : null);

module.exports = {
  AppError, friendlyError, money, round2, estadoReserva, ESTADOS_RESERVA, DIAS, DIAS_ORDEN, DIAS_LABEL,
  isEmail, isPhone, isIsoDate, DT_RE, edadEn, passwordProblem, str, parseMonto, parseEntero, flash, homeFor, safeNext
};
