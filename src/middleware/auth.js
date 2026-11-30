function requireLogin(req, res, next) {
  if (req.session.user) return next();
  req.session.flash = { type: 'warn', text: 'Inicia sesión para continuar.' };
  if (req.method === 'GET') req.session.next = req.originalUrl;
  return res.redirect('/login');
}

// Control de acceso por rol: un cliente no entra a pantallas de empleado o administrador.
function requireRole(...roles) {
  return (req, res, next) => {
    const u = req.session.user;
    if (!u) return requireLogin(req, res, next);
    if (!roles.includes(u.rol)) {
      return res.status(403).render('error', {
        titulo: 'Acceso denegado',
        mensaje: 'No tienes permiso para ver esta pantalla.'
      });
    }
    return next();
  };
}

module.exports = { requireLogin, requireRole };
