# BiciWoah Oaxaca — Portal web de reservas de bicicletas

Portal en **Node.js + Express + EJS** que se conecta a **Oracle 19c** con el usuario de aplicación `BICI_APP`
(esquema `BICI_OWNER`). Cubre los cuatro roles: Visitante, Cliente, Empleado y Administrador.

## 1. Puesta en marcha

1. **Base de datos** (una sola vez, ya hecho si `/api/health` responde `ok`):
   `00_usuarios.sql` → `01_ddl.sql` → `02_dml_datos.sql` → `03_consultas_rutinas.sql` → `04_permisos.sql`.
2. **Cambios al modelo** (ver sección 5): doble clic en `biciwoah\run_05.bat` (o ejecutar `05_cambios_modelo.sql` como `BICI_OWNER`).
3. **Variables de entorno**: copia `.env.example` a `.env` y ajusta. La contraseña con `#` va **entre comillas**:
   ```
   PORT=3000
   SESSION_SECRET=cambia_esta_clave
   DB_USER=BICI_APP
   DB_PASSWORD="BiciWoahApp2026#"
   DB_CONNECT_STRING=localhost:1521/ORCLPDB
   ```
4. En `02_portal_web`:
   ```
   npm install
   npm run seed     # pone contraseña a los usuarios de demostración (los hashes del DML son de relleno)
   npm start        # http://localhost:3000   (npm run dev reinicia al guardar)
   ```

### Cuentas de demostración (contraseña `Oaxaca2026!`, cámbiala con `DEMO_PASSWORD=... npm run seed`)

| Rol | Correo | Notas |
|---|---|---|
| Administrador | `admin@biciwoah.mx` | Tablero, CRUD, reportes |
| Empleado (mostrador) | `lupita.ruiz@biciwoah.mx` | Sucursal Centro Histórico |
| Empleado (mostrador) | `tono.perez@biciwoah.mx` | Sucursal El Llano |
| Empleado (mostrador) | `citlali.mendoza@biciwoah.mx` | Sucursal Jalatlaco |
| Empleado (taller) | `braulio.taller@biciwoah.mx` | Mecánico |
| Cliente | `emma.s@correo.de` | Turista alemana del guion |

## 2. Estructura

```
src/
  app.js                 servidor, sesión, rutas
  db.js                  pool de Oracle, query/run/transaction (variables de enlace)
  util.js                validaciones, mensajes ORA-20xxx en español, formato MXN
  middleware/auth.js     requireLogin / requireRole (rutas protegidas por rol)
  services/
    reservas.js          búsqueda, cotización (fn_calcular_costo), sp_crear_reserva, pago, cancelación
    operacion.js         entrega, devolución, checklist, taller, estados de bicicleta, RN-11/12/14/16
    reportes.js          consultas RF-09
  routes/                public, auth, reservar, cliente, mostrador, taller, reportes, admin_*
  views/                 plantillas EJS
  public/                css y js (validación en cliente, gráficas con Chart.js)
scripts/seed_passwords.js
```

## 3. Dónde vive cada regla de negocio

| Regla | Base de datos | Portal |
|---|---|---|
| RN-01 (≥ 18 años, cuenta activa) | `sp_crear_reserva` | registro, login (cuenta bloqueada) |
| RN-02 (sin traslapes) | `sp_crear_reserva`, `sp_agregar_bicicleta_reserva` | la búsqueda excluye bicicletas ocupadas |
| RN-03 (solo estados que permiten reserva) | procedimientos | búsqueda y entrega |
| RN-04 (1 h a 7 días, 60 días) | procedimiento | validación en servidor y cliente |
| RN-05 (horario de sucursal) | procedimiento | validación previa |
| RN-06 / RN-07 (costo y temporada) | `fn_calcular_costo` | cotización y búsqueda llaman a la función |
| RN-08 (anticipo 30 %) | — | pago del anticipo y cobro del saldo en entrega |
| RN-09 (depósito) | — | cobro en entrega, liquidación en devolución |
| RN-10 (cancelación 100 % / 50 %) | — | `cancelarReserva` y vista previa del reembolso |
| RN-11 (no presentada a los 60 min) | — | `marcarNoPresentadas()` al abrir agenda, búsqueda y tablero |
| RN-12 (retraso: 15 min + 50 %) | — | `calcularLiquidacion` |
| RN-13 (revisión de entrega/devolución) | — | checklist obligatorio en ambos flujos |
| RN-14 (falla → mantenimiento) | trigger `trg_falla_a_mantenimiento` | el flujo lo usa y lo informa |
| RN-15 (15 días sin revisión) | — | alerta en el tablero y en Taller; revisión periódica |
| RN-16 (ubicación = sucursal de devolución) | — | `devolver()` |
| RN-17 (tarifas inmutables) | `detalle_reserva` congela precios | una nueva tarifa cierra la anterior; nunca se sobrescribe |

## 4. Guion de demostración (PDF §5.2) en el portal

1. **Registro** de la turista (`/registro`, país Alemania, pasaporte) y **login**.
2. **Reservar** → mañana 10:00–13:40, 2 bicicletas Urbanas, recoge en *Centro Histórico*, devuelve en *El Llano* → *Cotización* (2 × $200 = $400, anticipo $120, depósito $1,000).
3. Con otra cuenta cliente intenta reservar la misma bicicleta en ese horario → el procedimiento responde RN-02 en español.
4. **Crear reserva y pagar anticipo** (tarjeta ficticia `4242 4242 4242 4242`, vence a futuro, CVV 123) → **comprobante** imprimible.
5. **Mostrador Centro** (`lupita.ruiz`) → *Entregar*: verifica identificación, checklist, cobra saldo y depósito → bicicletas **En renta**, reserva **En curso**.
6. **Mostrador El Llano** (`tono.perez`) → *Devolución*: pon la hora real 50 min después del fin, marca **Falla** en frenos de una bicicleta, captura un cargo por daño → *Calcular liquidación* (recargo RN-12) → *Confirmar*.
7. Resultado: depósito liquidado, la bicicleta con falla queda **En mantenimiento** (RN-14) y ambas pasan a **El Llano** (RN-16).
8. **Taller** (`braulio.taller`): *Abrir orden* para la bicicleta, luego *Seguimiento / cerrar* → vuelve a **Disponible**.
9. **Admin → Tarifas**: registra nueva tarifa para Urbana; la tabla *Comprobación RN-17* muestra que la renta anterior conserva su precio.
10. **Admin → Tablero**: ingresos por mes/sucursal/tipo, ocupación, más y menos rentadas, fallas, canceladas, retrasos y **alerta RN-15**.

## 5. Cambios al modelo (`05_cambios_modelo.sql`)

No se modificó ninguna tabla. Se agregaron dos objetos y un permiso, todos justificados por requisitos del PDF:

| Cambio | Justificación |
|---|---|
| Procedimiento `sp_agregar_bicicleta_reserva(p_id_reserva, p_id_bicicleta)` + `GRANT EXECUTE` a `BICI_APP` | RF-05 permite de 1 a 5 bicicletas por reserva, pero `sp_crear_reserva` recibe una sola. El portal crea la reserva con la primera y agrega las demás con este procedimiento (misma transacción). Valida: reserva *Pendiente de pago*, máximo 5, bicicleta reservable, misma sucursal de recogida, sin traslape (RN-02), congela tarifa y recalcula montos con `fn_calcular_costo` (RN-17). Errores −20020 a −20023. |
| `GRANT UPDATE (id_empleado_responsable, justificacion) ON historial_estado_bicicleta TO BICI_APP` | RF-03: el historial debe guardar motivo y usuario. El trigger `trg_historial_estado_bici` inserta la fila sin esos datos; el portal completa la fila más reciente en la misma transacción. Solo se permiten esas dos columnas. |

Además, `seed_passwords.js` reemplaza los hashes de relleno del DML por hashes bcrypt reales (solo a usuarios que aún tienen el hash falso).

## 6. Decisiones de diseño e interpretaciones

- **Recargo por retraso (RN-12):** pasada la tolerancia de 15 min, se cobran `CEIL(minutos de retraso / 60)` horas por bicicleta a `precio_hora_aplicado × 1.5` (precio congelado de la renta). Con 50 min: 1 hora.
- **Liquidación del depósito:** se registran `RECARGO_RETRASO` y `CARGO_DANO` como cobros y `DEVOLUCION_DEPOSITO = depósito − cargos`. Si los cargos exceden el depósito se avisa el excedente a cobrar.
- **Checklist:** puntos `CON_CAMBIOS` aplican a todas las bicicletas salvo las infantiles; `ELECTRICA` solo a bicicletas con asistencia eléctrica. Una falla exige comentario.
- **Falla en la entrega:** la bicicleta pasa a mantenimiento, la entrega no se realiza y el mostrador puede reemplazarla por otra del mismo tipo (mismos precios).
- **No presentada (RN-11):** se aplica al consultar agenda/búsqueda/tablero (equivale al job opcional de `DBMS_SCHEDULER`); el anticipo se conserva y las bicicletas quedan libres porque ya no cuentan en el traslape.
- **Fecha y hora real:** entrega y devolución proponen la hora actual y son editables (necesario para demostrar retrasos).
- **Pago simulado:** solo se guardan los últimos 4 dígitos; nunca el número completo ni el CVV.
- **Administrador:** tiene ficha de empleado (sucursal Centro) y puede operar mostrador y taller en cualquier sucursal.

## 7. Seguridad y calidad

- Todas las consultas usan **variables de enlace**; ninguna concatena texto del usuario.
- Transacciones con `COMMIT`/`ROLLBACK`; errores `ORA-20xxx` se muestran como mensajes amigables.
- Validación en cliente (atributos HTML, `app.js`) **y** en servidor.
- Contraseñas con bcrypt (costo 12), sesión `httpOnly`, límite de 5 intentos fallidos por 15 min, rutas protegidas por rol.
- `.env` está en `.gitignore`; no lo subas al repositorio.

## 8. Git

```
git init
git add .
git commit -m "Portal BiciWoah Oaxaca"
```
