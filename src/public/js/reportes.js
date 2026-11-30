// Gráficas del tablero (Chart.js). Si la librería no carga, las tablas siguen mostrando los mismos datos.
(function () {
  var nodo = document.getElementById('datos-graficas');
  if (!nodo || typeof Chart === 'undefined') return;
  var d = JSON.parse(nodo.textContent);
  var PAL = ['#c2185b', '#f2b705', '#4f7942', '#1b6ca8', '#8e5ea2', '#e46a2e'];
  var peso = function (v) { return '$' + Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 }); };
  Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  Chart.defaults.color = '#4a4036';

  function barra(id, datos, opts) {
    var el = document.getElementById(id); if (!el || !datos.labels.length) return;
    new Chart(el, {
      type: 'bar',
      data: { labels: datos.labels, datasets: [{ data: datos.valores, backgroundColor: opts.colores || PAL[0], borderRadius: 4 }] },
      options: {
        indexAxis: opts.horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return opts.fmt ? opts.fmt(c.parsed[opts.horizontal ? 'x' : 'y']) : c.parsed[opts.horizontal ? 'x' : 'y']; } } } },
        scales: (function () {
          var v = { beginAtZero: true, ticks: { callback: function (x) { return opts.fmt ? opts.fmt(x) : x; } }, grid: { color: '#eadfc4' } };
          if (opts.max) v.max = opts.max;
          return opts.horizontal ? { x: v, y: { grid: { display: false } } } : { y: v, x: { grid: { display: false } } };
        })()
      }
    });
  }

  barra('g-mes', d.mes, { fmt: peso });
  barra('g-tipo', d.tipo, { fmt: peso, horizontal: true, colores: PAL.slice(0, Math.max(d.tipo.labels.length, 1)) });
  barra('g-ocupacion', d.ocupacion, { fmt: function (v) { return v + ' %'; }, max: 100, colores: PAL[2] });
  barra('g-rentadas', d.rentadas, { fmt: function (v) { return v + ' rentas'; }, horizontal: true, colores: PAL[1] });

  var s = document.getElementById('g-sucursal');
  if (s && d.sucursal.labels.length) {
    new Chart(s, {
      type: 'doughnut',
      data: { labels: d.sucursal.labels, datasets: [{ data: d.sucursal.valores, backgroundColor: PAL, borderColor: '#fff8e7', borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: function (c) { return c.label + ': ' + peso(c.parsed); } } } } }
    });
  }
})();
