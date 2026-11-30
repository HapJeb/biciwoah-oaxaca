// Asigna contraseñas bcrypt reales a los usuarios de prueba de 02_dml_datos.sql
// (que traen un hash de relleno). Solo toca filas con ese hash de relleno: es seguro repetirlo.
// Uso:  npm run seed      (o: node scripts/seed_passwords.js)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { initPool, closePool, run, query } = require('../src/db');

const DEMO = process.env.DEMO_PASSWORD || 'Oaxaca2026!';

(async () => {
  await initPool();
  const hash = await bcrypt.hash(DEMO, 12);
  const r = await run(`UPDATE usuario SET password_hash = :h WHERE password_hash LIKE '$2b$12$hash%'`, { h: hash });
  console.log(`Usuarios actualizados: ${r.rowsAffected}`);
  const rows = await query(`SELECT rol, email FROM usuario WHERE id_usuario IN (1,2,3,4,5,6,7) ORDER BY id_usuario`);
  console.log(`\nContraseña de demostración para todos los usuarios de prueba: ${DEMO}\n`);
  rows.forEach((u) => console.log(`  ${u.rol.padEnd(9)} ${u.email}`));
  await closePool();
})().catch(async (e) => { console.error(e); await closePool(); process.exit(1); });
