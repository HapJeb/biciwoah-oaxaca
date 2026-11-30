// Menú móvil
document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-nav-toggle]');
  if (!t) return;
  var nav = document.getElementById('main-nav');
  var abierto = nav.classList.toggle('open');
  t.setAttribute('aria-expanded', abierto ? 'true' : 'false');
});

// Máximo 5 bicicletas por reserva (RF-05): se valida también en el servidor y en el procedimiento.
(function () {
  var form = document.querySelector('[data-selector-bicis]');
  if (!form) return;
  var cajas = form.querySelectorAll('input[name="bicis"]');
  var contador = form.querySelector('[data-contador]');
  var boton = form.querySelector('[data-enviar]');
  function actualizar() {
    var n = 0;
    cajas.forEach(function (c) { if (c.checked) n++; });
    cajas.forEach(function (c) { c.disabled = n >= 5 && !c.checked; });
    if (contador) contador.textContent = n + ' de 5 seleccionadas';
    if (boton) boton.disabled = n < 1;
  }
  cajas.forEach(function (c) { c.addEventListener('change', actualizar); });
  actualizar();
})();

// Confirmación antes de acciones destructivas: <form data-confirmar="¿Seguro?">
document.addEventListener('submit', function (e) {
  var msg = e.target.getAttribute && e.target.getAttribute('data-confirmar');
  if (msg && !window.confirm(msg)) e.preventDefault();
});

// Validación en el cliente: la fecha de fin debe ser posterior a la de inicio.
(function () {
  var ini = document.querySelector('input[name="inicio"]');
  var fin = document.querySelector('input[name="fin"]');
  if (!ini || !fin) return;
  function sync() { if (ini.value) fin.min = ini.value; }
  ini.addEventListener('change', sync); sync();
})();

// Imprimir comprobante
document.addEventListener('click', function (e) {
  if (e.target.closest('[data-imprimir]')) window.print();
});

// Botón «Volver» (conserva lo capturado en el formulario anterior)
document.addEventListener('click', function (e) {
  if (e.target.closest('[data-volver]')) { e.preventDefault(); window.history.back(); }
});

// Checklist: resalta la fila según el resultado y exige comentario cuando hay falla.
(function () {
  function pintar(sel) {
    var tr = sel.closest('tr'); if (!tr) return;
    tr.classList.remove('res-falla', 'res-ajuste');
    if (sel.value === 'FALLA') tr.classList.add('res-falla');
    else if (sel.value === 'REQUIERE_AJUSTE') tr.classList.add('res-ajuste');
    var obs = tr.querySelector('input[type="text"]');
    if (obs) obs.required = sel.value === 'FALLA';
  }
  document.querySelectorAll('.checklist select').forEach(function (s) { pintar(s); s.addEventListener('change', function () { pintar(s); }); });
})();
