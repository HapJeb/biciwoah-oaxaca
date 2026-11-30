const oracledb = require('oracledb');
require('dotenv').config();

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.autoCommit = false;

const SCHEMA = /^[A-Za-z][A-Za-z0-9_$#]*$/.test(process.env.DB_SCHEMA || '') ? process.env.DB_SCHEMA : 'BICI_OWNER';

async function initPool() {
  await oracledb.createPool({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING,
    poolMin: 1,
    poolMax: 10,
    poolIncrement: 1,
    queueTimeout: 15000,
    // Firma documentada: (connection, requestedTag, callbackFn). Debe llamar a callbackFn.
    // Zona horaria de la sesión (requisito del PDF) y esquema por defecto para no
    // tener que anteponer BICI_OWNER. a cada tabla (los permisos siguen siendo los de BICI_APP).
    sessionCallback: (connection, requestedTag, callbackFn) => {
      connection.execute(
        `BEGIN
           EXECUTE IMMEDIATE 'ALTER SESSION SET TIME_ZONE = ''America/Mexico_City''';
           EXECUTE IMMEDIATE 'ALTER SESSION SET CURRENT_SCHEMA = ${SCHEMA}';
         END;`,
        callbackFn
      );
    }
  });
  console.log('Pool de conexiones Oracle (BICI_APP) iniciado.');
}

async function getConnection() {
  return await oracledb.getConnection();
}

async function closePool() {
  try {
    await oracledb.getPool().close(0);
  } catch (_) { /* el pool no existía */ }
}

function lowerKeys(rows) {
  return (rows || []).map((r) => {
    const o = {};
    for (const k of Object.keys(r)) o[k.toLowerCase()] = r[k];
    return o;
  });
}

// SELECT con variables de enlace: devuelve filas con llaves en minúsculas.
async function query(sql, binds = {}, options = {}) {
  const conn = await oracledb.getConnection();
  try {
    const result = await conn.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT, ...options });
    return lowerKeys(result.rows);
  } finally {
    await conn.close().catch(() => {});
  }
}

async function queryOne(sql, binds = {}, options = {}) {
  const rows = await query(sql, binds, options);
  return rows[0] || null;
}

// DML de una sola sentencia con COMMIT.
async function run(sql, binds = {}, options = {}) {
  const conn = await oracledb.getConnection();
  try {
    return await conn.execute(sql, binds, { autoCommit: true, ...options });
  } finally {
    await conn.close().catch(() => {});
  }
}

// Transacción: COMMIT si todo sale bien, ROLLBACK si algo lanza error.
async function transaction(fn) {
  const conn = await oracledb.getConnection();
  try {
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    throw err;
  } finally {
    await conn.close().catch(() => {});
  }
}

// SELECT dentro de una transacción abierta.
async function q(conn, sql, binds = {}) {
  const result = await conn.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT });
  return lowerKeys(result.rows);
}

module.exports = { initPool, getConnection, closePool, query, queryOne, run, transaction, q, oracledb };
