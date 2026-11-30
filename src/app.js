const express = require('express');
const session = require('express-session');
const path = require('path');
require('dotenv').config();

const brand = require('./config/brand');
const { initPool, getConnection, closePool } = require('./db');
const U = require('./util');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev_secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 4 * 60 * 60 * 1000 }
}));

// Variables disponibles en todas las vistas.
app.use((req, res, next) => {
  res.locals.brand = brand;
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.money = U.money;
  res.locals.estadoReserva = U.estadoReserva;
  res.locals.titulo = '';
  res.locals.ruta = req.path;
  next();
});

app.get('/api/health', async (req, res) => {
  let conn;
  try {
    conn = await getConnection();
    const result = await conn.execute(
      `SELECT USER AS usuario_bd, COUNT(*) AS total_bicis FROM BICI_OWNER.bicicleta`
    );
    res.json({ ok: true, datos: result.rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    if (conn) {
      try { await conn.close(); } catch (_) {}
    }
  }
});

app.use('/', require('./routes/public'));
app.use('/', require('./routes/auth'));
app.use('/', require('./routes/reservar'));
app.use('/', require('./routes/cliente'));
app.use('/', require('./routes/mostrador'));
app.use('/', require('./routes/taller'));
app.use('/', require('./routes/reportes'));
app.use('/', require('./routes/admin_inventario'));
app.use('/', require('./routes/admin_gestion'));

app.use((req, res) => {
  res.status(404).render('error', { titulo: 'No encontrada', mensaje: 'La página que buscas no existe.' });
});

// Manejo central de errores: mensajes amigables para errores de negocio (ORA-20xxx), sin filtrar detalles internos.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}\n`, err);
  const amigable = U.friendlyError(err);
  res.status(amigable ? 400 : 500).render('error', {
    titulo: 'Algo salió mal',
    mensaje: amigable || 'Ocurrió un error inesperado. Inténtalo de nuevo; si continúa, avisa al personal de la tienda.'
  });
});

const PORT = process.env.PORT || 3000;

initPool()
  .then(() => {
    const server = app.listen(PORT, () => {
      console.log(`Portal ${brand.tienda} en http://localhost:${PORT}`);
    });
    process.on('SIGINT', async () => {
      server.close(async () => {
        await closePool();
        process.exit(0);
      });
    });
  })
  .catch((err) => {
    console.error('Error al iniciar el pool de Oracle:', err);
    process.exit(1);
  });
