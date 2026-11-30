-- ============================================================================
-- 02_dml_datos.sql
-- Propósito: Poblamiento inicial con contexto oaxaqueño cumpliendo todas las
--            cantidades mínimas exigidas en E6.
-- ============================================================================

-- 1. ESTADOS DE BICICLETA (7 estados operativos)
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('Disponible', 'Lista para renta inmediata en sucursal', 'S');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('Reservada', 'Asignada a una reserva confirmada próxima', 'S');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('En renta', 'Actualmente en posesión de un cliente', 'N');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('En revisión', 'En proceso de inspección de entrega o devolución', 'N');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('En mantenimiento', 'En taller por falla o servicio preventivo', 'N');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('Fuera de servicio', 'Suspendida temporalmente por daño mayor', 'N');
INSERT INTO estado_bicicleta (nombre_estado, descripcion, permite_reserva) VALUES ('Dada de baja', 'Retirada definitivamente del inventario', 'N');

-- 2. SUCURSALES (3 sucursales en Oaxaca de Juárez)
INSERT INTO sucursal (nombre, calle_numero, barrio_colonia, codigo_postal, telefono, latitud, longitud, capacidad_maxima, activa)
VALUES ('Centro Histórico', 'Macedonio Alcalá 403', 'Centro', '68000', '9515141001', 17.065420, -96.725360, 40, 'S');

INSERT INTO sucursal (nombre, calle_numero, barrio_colonia, codigo_postal, telefono, latitud, longitud, capacidad_maxima, activa)
VALUES ('El Llano', 'Av. Benito Juárez 702', 'Barrio de Jalatlaco / El Llano', '68000', '9515141002', 17.069150, -96.718940, 35, 'S');

INSERT INTO sucursal (nombre, calle_numero, barrio_colonia, codigo_postal, telefono, latitud, longitud, capacidad_maxima, activa)
VALUES ('Jalatlaco', '5 de Mayo 214', 'Barrio de Jalatlaco', '68080', '9515141003', 17.067210, -96.715890, 30, 'S');

-- 3. HORARIOS DE SUCURSALES (Lunes a Domingo para las 3 sucursales = 21 registros)
BEGIN
  FOR s IN 1..3 LOOP
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'LUNES', '08:00', '20:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'MARTES', '08:00', '20:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'MIERCOLES', '08:00', '20:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'JUEVES', '08:00', '20:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'VIERNES', '08:00', '21:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'SABADO', '08:00', '21:00');
    INSERT INTO horario_sucursal (id_sucursal, dia_semana, hora_apertura, hora_cierre) VALUES (s, 'DOMINGO', '09:00', '19:00');
  END LOOP;
END;
/

-- 4. TIPOS DE BICICLETA (6 tipos)
INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Urbana', 'Bicicleta cómoda de cuadro bajo, canastilla y salpicaderas', 'Centro Histórico, andadores y barrios', '14+ años / 1.50m - 1.90m', 'N');

INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Montaña', 'Doble suspensión, frenos de disco y llantas de agarre', 'Caminos de terracería y alrededores', '16+ años / 1.55m - 1.95m', 'N');

INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Ruta', 'Cuadro ligero de aluminio, manubrio drop y 18 velocidades', 'Ciclistas con experiencia y carretera', '18+ años / 1.60m - 1.95m', 'N');

INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Eléctrica', 'Asistencia al pedaleo 350W, batería de litio 48V', 'Subidas (Cerro del Fortín) y recorridos largos', '18+ años / 1.55m - 1.95m', 'S');

INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Tándem', 'Bicicleta doble para dos ciclistas sincronizados', 'Parejas y paseos recreativos', '16+ años / 1.50m - 1.90m', 'N');

INSERT INTO tipo_bicicleta (nombre_tipo, descripcion, uso_sugerido, edad_estatura_rec, es_electrica)
VALUES ('Infantil', 'Rodada 20 con frenos V-Brake seguros y timbre', 'Niñas y niños acompañados de un adulto', '6 a 12 años / 1.15m - 1.45m', 'N');

-- 5. TARIFAS (8 registros: 6 vigentes + 2 históricas para demostrar RN-17)
-- Historial cerrado de Urbana y Eléctrica
INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (1, 40.00, 250.00, 400.00, DATE '2025-01-01', DATE '2026-06-30');

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (4, 100.00, 650.00, 2500.00, DATE '2025-01-01', DATE '2026-06-30');

-- Tarifas actuales vigentes (Anexo B)
INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (1, 50.00, 300.00, 500.00, DATE '2026-07-01', NULL);

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (2, 70.00, 450.00, 1000.00, DATE '2026-01-01', NULL);

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (3, 80.00, 500.00, 1500.00, DATE '2026-01-01', NULL);

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (4, 120.00, 750.00, 3000.00, DATE '2026-07-01', NULL);

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (5, 100.00, 600.00, 1500.00, DATE '2026-01-01', NULL);

INSERT INTO tarifa (id_tipo_bicicleta, precio_hora, precio_dia, deposito_garantia, fecha_inicio_vigencia, fecha_fin_vigencia)
VALUES (6, 35.00, 200.00, 300.00, DATE '2026-01-01', NULL);

-- 6. TEMPORADAS (3 temporadas altas en Oaxaca)
INSERT INTO temporada (nombre_temporada, porcentaje_incremento, fecha_inicio, fecha_fin)
VALUES ('Guelaguetza 2026', 20.00, DATE '2026-07-15', DATE '2026-07-31');

INSERT INTO temporada (nombre_temporada, porcentaje_incremento, fecha_inicio, fecha_fin)
VALUES ('Día de Muertos 2026', 20.00, DATE '2026-10-28', DATE '2026-11-04');

INSERT INTO temporada (nombre_temporada, porcentaje_incremento, fecha_inicio, fecha_fin)
VALUES ('Vacaciones Decembrinas 2026', 15.00, DATE '2026-12-18', DATE '2027-01-03');

-- 7. PUNTOS DE INSPECCIÓN (9 puntos del Anexo C)
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Frenos delantero y trasero', 'Respuesta de palancas, desgaste de balatas o pastillas', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Llantas y presión', 'Presión adecuada, ponchaduras, desgaste, cámara', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Cadena', 'Lubricación, tensión, eslabones dañados', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Cambios (transmisión)', 'Paso correcto entre velocidades', 'CON_CAMBIOS', 'N');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Luces y reflejantes', 'Luz delantera, trasera y reflejantes', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Asiento y manubrio', 'Ajuste, altura, apriete de tornillos', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Cuadro y horquilla', 'Golpes, fisuras, alineación', 'TODAS', 'S');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Timbre y candado', 'Funcionamiento y presencia de accesorios', 'TODAS', 'N');
INSERT INTO punto_inspeccion (nombre_punto, descripcion, aplica_a, es_critico) VALUES ('Batería y motor', 'Porcentaje de carga, asistencia del motor, display', 'ELECTRICA', 'S');

-- 8. USUARIOS: 1 Admin + 4 Empleados + 15 Clientes (nacionales y extranjeros) = 20 usuarios
-- Admin (ID 1)
INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Mateo', 'Hernández', 'López', 'admin@biciwoah.mx', '9511000001', 'INE', 'HRLPMT85041220H100', 'México', DATE '1985-04-12', '$2b$12$hashAdminEjemplo00000000001', 'ADMIN');

-- Empleados (IDs 2 a 5)
INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Lupita', 'Ruiz', 'Sánchez', 'lupita.ruiz@biciwoah.mx', '9511000002', 'INE', 'RUSNLP94082120M200', 'México', DATE '1994-08-21', '$2b$12$hashEmpEjemplo000000000002', 'EMPLEADO');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Toño', 'Pérez', 'Gómez', 'tono.perez@biciwoah.mx', '9511000003', 'INE', 'PEGTAN92031520H300', 'México', DATE '1992-03-15', '$2b$12$hashEmpEjemplo000000000003', 'EMPLEADO');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Citlali', 'Mendoza', 'Cruz', 'citlali.mendoza@biciwoah.mx', '9511000004', 'INE', 'MECCCT96110220M400', 'México', DATE '1996-11-02', '$2b$12$hashEmpEjemplo000000000004', 'EMPLEADO');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Braulio', 'Jiménez', 'Ortiz', 'braulio.taller@biciwoah.mx', '9511000005', 'INE', 'JIOBBR89071920H500', 'México', DATE '1989-07-19', '$2b$12$hashEmpEjemplo000000000005', 'EMPLEADO');

-- Clientes (IDs 6 a 20 - 15 clientes nacionales y extranjeros)
INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Emma', 'Schneider', NULL, 'emma.s@correo.de', '+491512345678', 'PASAPORTE', 'C4F7X92K1', 'Alemania', DATE '1993-03-14', '$2b$12$hashCli06', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Carlos', 'Ramírez', 'Vega', 'carlos.rv@gmail.com', '5512345601', 'INE', 'RAVC90011009H100', 'México', DATE '1990-01-10', '$2b$12$hashCli07', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Claire', 'Dubois', NULL, 'claire.dubois@orange.fr', '+33612345678', 'PASAPORTE', '19FR88412', 'Francia', DATE '1988-06-22', '$2b$12$hashCli08', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Sofía', 'Castellanos', 'Mora', 'sofia.cast@hotmail.com', '9512233445', 'INE', 'CAMS95091220M200', 'México', DATE '1995-09-12', '$2b$12$hashCli09', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Liam', 'OConnor', NULL, 'liam.oconnor@mail.ca', '+14165550199', 'PASAPORTE', 'GA891234', 'Canadá', DATE '1991-12-05', '$2b$12$hashCli10', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Diego', 'Navarro', 'Silva', 'diego.navarro@yahoo.com', '3314567890', 'INE', 'NASD87053014H300', 'México', DATE '1987-05-30', '$2b$12$hashCli11', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Hannah', 'Miller', NULL, 'hmiller@usmail.com', '+12125550144', 'PASAPORTE', '562398410', 'Estados Unidos', DATE '1997-02-18', '$2b$12$hashCli12', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Valeria', 'Torres', 'Ríos', 'val.torres@gmail.com', '2223456789', 'INE', 'TORV98081421M100', 'México', DATE '1998-08-14', '$2b$12$hashCli13', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Kenji', 'Takahashi', NULL, 'kenji.t@jp-mail.jp', '+819012345678', 'PASAPORTE', 'TZ4512980', 'Japón', DATE '1986-10-09', '$2b$12$hashCli14', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Fernanda', 'Guzmán', 'Paz', 'fer.guzman@gmail.com', '9513344556', 'INE', 'GUPF92042520M300', 'México', DATE '1992-04-25', '$2b$12$hashCli15', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Lucía', 'Moreno', 'Alba', 'lucia.moreno@correo.es', '+34611223344', 'PASAPORTE', 'PAA987123', 'España', DATE '1994-07-07', '$2b$12$hashCli16', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Andrés', 'Delgado', 'Soto', 'andres.ds@outlook.com', '5598765432', 'INE', 'DESA84111909H200', 'México', DATE '1984-11-19', '$2b$12$hashCli17', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Giulia', 'Conti', NULL, 'giulia.conti@italia.it', '+393401234567', 'PASAPORTE', 'YA4561239', 'Italia', DATE '1996-01-29', '$2b$12$hashCli18', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Rodrigo', 'Salazar', 'Núñez', 'rod.salazar@gmail.com', '9514455667', 'INE', 'SANR99060320H100', 'México', DATE '1999-06-03', '$2b$12$hashCli19', 'CLIENTE');

INSERT INTO usuario (nombre, apellido_paterno, apellido_materno, email, telefono, tipo_identificacion, numero_identificacion, pais_origen, fecha_nacimiento, password_hash, rol)
VALUES ('Camila', 'Rojas', 'Flores', 'camila.rojas@mail.cl', '+56987654321', 'PASAPORTE', 'CL9988776', 'Chile', DATE '1990-09-20', '$2b$12$hashCli20', 'CLIENTE');

-- 9. EMPLEADOS (1 Admin + 4 Empleados = 5 registros)
INSERT INTO empleado (id_usuario, id_sucursal, puesto, fecha_ingreso, activo) VALUES (1, 1, 'ADMINISTRADOR', DATE '2024-01-10', 'S');
INSERT INTO empleado (id_usuario, id_sucursal, puesto, fecha_ingreso, activo) VALUES (2, 1, 'MOSTRADOR', DATE '2024-03-01', 'S');
INSERT INTO empleado (id_usuario, id_sucursal, puesto, fecha_ingreso, activo) VALUES (3, 2, 'MOSTRADOR', DATE '2024-05-15', 'S');
INSERT INTO empleado (id_usuario, id_sucursal, puesto, fecha_ingreso, activo) VALUES (4, 3, 'MOSTRADOR', DATE '2025-01-20', 'S');
INSERT INTO empleado (id_usuario, id_sucursal, puesto, fecha_ingreso, activo) VALUES (5, 1, 'MECANICO', DATE '2024-02-10', 'S');

-- 10. CONTACTOS DE EMERGENCIA (15 contactos, uno por cada cliente)
BEGIN
  FOR c IN 6..20 LOOP
    INSERT INTO contacto_emergencia (id_usuario, nombre_completo, parentesco, telefono)
    VALUES (c, 'Contacto Emergencia Cliente ' || c, 'Familiar', '95190000' || LPAD(c, 2, '0'));
  END LOOP;
END;
/

-- 11. BICICLETAS (30 bicicletas: 5 por cada uno de los 6 tipos, repartidas en las 3 sucursales)
-- Tipo 1: Urbana (URB-001 a URB-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('URB-001', 'SN-URB-2025-001', 1, 1, 1, 'Benotto', 'Clásica City', '26', 'M', 'Azul Cobalto', 2025, DATE '2025-02-10', 4800.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('URB-002', 'SN-URB-2025-002', 1, 1, 1, 'Benotto', 'Clásica City', '26', 'L', 'Verde Cantera', 2025, DATE '2025-02-10', 4800.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('URB-003', 'SN-URB-2025-003', 1, 2, 1, 'Alubike', 'Paseo', '26', 'M', 'Terracota', 2025, DATE '2025-03-15', 5200.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('URB-004', 'SN-URB-2025-004', 1, 2, 1, 'Alubike', 'Paseo', '26', 'S', 'Crema', 2025, DATE '2025-03-15', 5200.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('URB-005', 'SN-URB-2025-005', 1, 3, 5, 'Benotto', 'Clásica City', '26', 'M', 'Amarillo', 2025, DATE '2025-04-01', 4800.00); -- En mantenimiento

-- Tipo 2: Montaña (MTN-001 a MTN-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('MTN-001', 'SN-MTN-2025-001', 2, 1, 1, 'Trek', 'Marlin 5', '29', 'M', 'Negro Mate', 2025, DATE '2025-01-20', 11500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('MTN-002', 'SN-MTN-2025-002', 2, 1, 1, 'Trek', 'Marlin 5', '29', 'L', 'Gris', 2025, DATE '2025-01-20', 11500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('MTN-003', 'SN-MTN-2025-003', 2, 2, 1, 'Specialized', 'Rockhopper', '29', 'M', 'Rojo', 2025, DATE '2025-02-15', 12800.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('MTN-004', 'SN-MTN-2025-004', 2, 3, 1, 'Specialized', 'Rockhopper', '27.5', 'S', 'Azul', 2025, DATE '2025-02-15', 12800.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('MTN-005', 'SN-MTN-2025-005', 2, 3, 5, 'Trek', 'Marlin 6', '29', 'L', 'Verde', 2025, DATE '2025-05-10', 13200.00); -- En mantenimiento

-- Tipo 3: Ruta (RUT-001 a RUT-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('RUT-001', 'SN-RUT-2025-001', 3, 1, 1, 'Giant', 'Contend 3', '700c', '54', 'Blanco', 2025, DATE '2025-03-01', 15000.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('RUT-002', 'SN-RUT-2025-002', 3, 1, 1, 'Giant', 'Contend 3', '700c', '56', 'Negro', 2025, DATE '2025-03-01', 15000.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('RUT-003', 'SN-RUT-2025-003', 3, 2, 1, 'Alubike', 'RC-200', '700c', '52', 'Naranja', 2025, DATE '2025-04-10', 13500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('RUT-004', 'SN-RUT-2025-004', 3, 2, 1, 'Alubike', 'RC-200', '700c', '54', 'Plata', 2025, DATE '2025-04-10', 13500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('RUT-005', 'SN-RUT-2025-005', 3, 3, 6, 'Giant', 'Contend 3', '700c', '54', 'Azul', 2024, DATE '2024-06-01', 14200.00); -- Fuera de servicio

-- Tipo 4: Eléctrica (ELE-001 a ELE-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria)
VALUES ('ELE-001', 'SN-ELE-2025-001', 4, 1, 1, 'Mercurio', 'E-Volt', '27.5', 'M', 'Negro', 2025, DATE '2025-05-01', 24000.00, 60, '48V 13Ah');
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria)
VALUES ('ELE-002', 'SN-ELE-2025-002', 4, 1, 1, 'Mercurio', 'E-Volt', '27.5', 'L', 'Gris', 2025, DATE '2025-05-01', 24000.00, 60, '48V 13Ah');
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria)
VALUES ('ELE-003', 'SN-ELE-2025-003', 4, 2, 1, 'Benotto', 'E-City', '26', 'M', 'Blanco', 2025, DATE '2025-06-15', 22500.00, 50, '36V 12Ah');
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria)
VALUES ('ELE-004', 'SN-ELE-2025-004', 4, 3, 1, 'Benotto', 'E-City', '26', 'M', 'Verde', 2025, DATE '2025-06-15', 22500.00, 50, '36V 12Ah');
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion, autonomia_km, capacidad_bateria)
VALUES ('ELE-005', 'SN-ELE-2025-005', 4, 1, 5, 'Mercurio', 'E-Volt', '27.5', 'M', 'Rojo', 2025, DATE '2025-07-01', 24000.00, 60, '48V 13Ah'); -- En mantenimiento

-- Tipo 5: Tándem (TAN-001 a TAN-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('TAN-001', 'SN-TAN-2025-001', 5, 1, 1, 'Schwinn', 'Tango Tandem', '26', 'U', 'Rojo Vino', 2025, DATE '2025-02-20', 14500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('TAN-002', 'SN-TAN-2025-002', 5, 2, 1, 'Schwinn', 'Tango Tandem', '26', 'U', 'Azul Marino', 2025, DATE '2025-02-20', 14500.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('TAN-003', 'SN-TAN-2025-003', 5, 2, 1, 'Kent', 'Dual Drive', '26', 'U', 'Plata', 2025, DATE '2025-04-05', 13000.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('TAN-004', 'SN-TAN-2025-004', 5, 3, 1, 'Kent', 'Dual Drive', '26', 'U', 'Verde', 2025, DATE '2025-04-05', 13000.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('TAN-005', 'SN-TAN-2025-005', 5, 3, 1, 'Schwinn', 'Tango Tandem', '26', 'U', 'Negro', 2025, DATE '2025-05-12', 14500.00);

-- Tipo 6: Infantil (INF-001 a INF-005)
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('INF-001', 'SN-INF-2025-001', 6, 1, 1, 'Benotto', 'Kid 20', '20', 'XS', 'Rosa', 2025, DATE '2025-01-15', 3200.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('INF-002', 'SN-INF-2025-002', 6, 1, 1, 'Benotto', 'Kid 20', '20', 'XS', 'Azul', 2025, DATE '2025-01-15', 3200.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('INF-003', 'SN-INF-2025-003', 6, 2, 1, 'Mercurio', 'Ranger 20', '20', 'XS', 'Verde Limón', 2025, DATE '2025-02-28', 3100.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('INF-004', 'SN-INF-2025-004', 6, 3, 1, 'Mercurio', 'Ranger 20', '20', 'XS', 'Naranja', 2025, DATE '2025-02-28', 3100.00);
INSERT INTO bicicleta (codigo_inventario, numero_serie, id_tipo_bicicleta, id_sucursal_actual, id_estado, marca, modelo, rodada, talla_cuadro, color, anio, fecha_adquisicion, costo_adquisicion)
VALUES ('INF-005', 'SN-INF-2025-005', 6, 3, 7, 'Benotto', 'Kid 20', '20', 'XS', 'Amarillo', 2023, DATE '2023-06-10', 2900.00); -- Dada de baja

-- 12. RESERVAS (40 reservas cubriendo todos los estados y fechas históricas/actuales)
-- Incluye 25 FINALIZADAS, 4 CANCELADAS, 3 NO_PRESENTADA, 3 EN_CURSO, 3 CONFIRMADA, 2 PENDIENTE_PAGO
BEGIN
  FOR i IN 1..40 LOOP
    DECLARE
      v_cliente NUMBER := 6 + MOD(i, 15);
      v_suc_o   NUMBER := 1 + MOD(i, 3);
      v_suc_d   NUMBER := 1 + MOD(i + 1, 3);
      v_bici    NUMBER := 1 + MOD(i, 25);
      v_estado  VARCHAR2(20);
      v_inicio  TIMESTAMP;
      v_fin     TIMESTAMP;
      v_dev_real TIMESTAMP := NULL;
      v_temp    NUMBER := NULL;
      v_sub     NUMBER(10,2) := 200.00;
      v_inc     NUMBER(10,2) := 0.00;
    BEGIN
      IF i <= 25 THEN
        v_estado := 'FINALIZADA';
        v_inicio := TIMESTAMP '2026-09-01 09:00:00' + NUMTODSINTERVAL(i * 2, 'DAY');
        v_fin    := v_inicio + NUMTODSINTERVAL(4, 'HOUR');
        -- Algunas con retraso (i=5, 10, 15, 20)
        IF MOD(i, 5) = 0 THEN
          v_dev_real := v_fin + NUMTODSINTERVAL(45, 'MINUTE');
        ELSE
          v_dev_real := v_fin - NUMTODSINTERVAL(5, 'MINUTE');
        END IF;
      ELSIF i <= 29 THEN
        v_estado := 'CANCELADA';
        v_inicio := TIMESTAMP '2026-10-15 10:00:00' + NUMTODSINTERVAL(i, 'DAY');
        v_fin    := v_inicio + NUMTODSINTERVAL(3, 'HOUR');
      ELSIF i <= 32 THEN
        v_estado := 'NO_PRESENTADA';
        v_inicio := TIMESTAMP '2026-11-01 09:00:00' + NUMTODSINTERVAL(i - 29, 'DAY');
        v_fin    := v_inicio + NUMTODSINTERVAL(5, 'HOUR');
        v_temp   := 2; -- Día de Muertos
        v_inc    := 40.00;
      ELSIF i <= 35 THEN
        v_estado := 'EN_CURSO';
        v_inicio := TIMESTAMP '2026-11-20 09:00:00';
        v_fin    := TIMESTAMP '2026-11-20 18:00:00';
      ELSIF i <= 38 THEN
        v_estado := 'CONFIRMADA';
        v_inicio := TIMESTAMP '2026-11-22 10:00:00' + NUMTODSINTERVAL(i - 35, 'DAY');
        v_fin    := v_inicio + NUMTODSINTERVAL(4, 'HOUR');
      ELSE
        v_estado := 'PENDIENTE_PAGO';
        v_inicio := TIMESTAMP '2026-11-25 11:00:00' + NUMTODSINTERVAL(i - 38, 'DAY');
        v_fin    := v_inicio + NUMTODSINTERVAL(3, 'HOUR');
      END IF;

      INSERT INTO reserva (
        folio, id_cliente, id_sucursal_origen, id_sucursal_destino, id_temporada,
        fecha_reserva, fecha_inicio_programada, fecha_fin_programada,
        fecha_entrega_real, fecha_devolucion_real,
        monto_subtotal, monto_incremento_temp, monto_total_estimado, estado_reserva
      ) VALUES (
        'R-2026-' || LPAD(i, 4, '0'), v_cliente, v_suc_o, v_suc_d, v_temp,
        v_inicio - NUMTODSINTERVAL(2, 'DAY'), v_inicio, v_fin,
        CASE WHEN v_estado IN ('FINALIZADA', 'EN_CURSO') THEN v_inicio ELSE NULL END,
        v_dev_real,
        v_sub, v_inc, v_sub + v_inc, v_estado
      );

      INSERT INTO detalle_reserva (
        id_reserva, id_bicicleta, precio_hora_aplicado, precio_dia_aplicado, deposito_aplicado, subtotal_bicicleta
      ) VALUES (
        i, v_bici, 50.00, 300.00, 500.00, v_sub
      );
    END;
  END LOOP;
END;
/

-- 13. PAGOS (Más de 50 movimientos cubriendo todos los conceptos)
BEGIN
  FOR i IN 1..38 LOOP
    -- Anticipo 30%
    INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
    VALUES (i, 60.00, TIMESTAMP '2026-09-01 08:00:00' + NUMTODSINTERVAL(i, 'DAY'), 'TARJETA', 'ANTICIPO', 'TRX-ANT-' || i);

    IF i <= 25 THEN
      -- Saldo de renta
      INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
      VALUES (i, 140.00, TIMESTAMP '2026-09-01 09:00:00' + NUMTODSINTERVAL(i * 2, 'DAY'), 'EFECTIVO', 'SALDO_RENTA', 'EFE-SAL-' || i);

      -- Depósito en garantía
      INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
      VALUES (i, 500.00, TIMESTAMP '2026-09-01 09:00:00' + NUMTODSINTERVAL(i * 2, 'DAY'), 'TARJETA', 'DEPOSITO', 'TRX-DEP-' || i);

      -- Devolución de depósito
      INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
      VALUES (i, 500.00, TIMESTAMP '2026-09-01 13:00:00' + NUMTODSINTERVAL(i * 2, 'DAY'), 'TARJETA', 'DEVOLUCION_DEPOSITO', 'TRX-DEV-' || i);
    END IF;
  END LOOP;

  -- Recargos por retraso, cargos por daño y penalizaciones específicas
  INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
  VALUES (5, 75.00, TIMESTAMP '2026-09-11 13:50:00', 'EFECTIVO', 'RECARGO_RETRASO', 'RET-005');

  INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
  VALUES (10, 150.00, TIMESTAMP '2026-09-21 13:50:00', 'EFECTIVO', 'CARGO_DANO', 'DAN-010');

  INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
  VALUES (26, 30.00, TIMESTAMP '2026-10-16 09:00:00', 'TRANSFERENCIA', 'PENALIZACION_CANCELACION', 'PEN-026');

  INSERT INTO pago (id_reserva, monto, fecha_pago, metodo_pago, concepto, referencia)
  VALUES (27, 60.00, TIMESTAMP '2026-10-16 12:00:00', 'TARJETA', 'REEMBOLSO_ANTICIPO', 'REE-027');
END;
/

-- 14. REVISIONES Y DETALLES (60 revisiones con puntos de inspección)
BEGIN
  FOR r IN 1..60 LOOP
    DECLARE
      v_bici NUMBER := 1 + MOD(r, 30);
      v_res  NUMBER := CASE WHEN r <= 50 THEN 1 + MOD(r, 25) ELSE NULL END;
      v_tipo VARCHAR2(15) := CASE WHEN r <= 25 THEN 'ENTREGA' WHEN r <= 50 THEN 'DEVOLUCION' ELSE 'PERIODICA' END;
      v_glob VARCHAR2(20) := CASE WHEN r IN (5, 10, 15, 20, 55) THEN 'FALLA' ELSE 'APROBADA' END;
      v_fecha TIMESTAMP := CASE WHEN r <= 50 THEN TIMESTAMP '2026-11-05 10:00:00' + NUMTODSINTERVAL(r, 'HOUR')
                                ELSE TIMESTAMP '2026-10-01 10:00:00' END; -- Periódicas antiguas para probar RN-15
    BEGIN
      INSERT INTO revision (id_reserva, id_bicicleta, id_empleado, tipo_revision, fecha_revision, porcentaje_bateria, resultado_global, observaciones_generales)
      VALUES (v_res, v_bici, 2, v_tipo, v_fecha, CASE WHEN v_bici BETWEEN 16 AND 20 THEN 85 ELSE NULL END, v_glob, 'Revisión estándar de protocolo');

      -- Insertar detalle para los primeros 3 puntos críticos
      INSERT INTO detalle_revision (id_revision, id_punto, estado_evaluacion, observacion)
      VALUES (r, 1, CASE WHEN v_glob = 'FALLA' THEN 'FALLA' ELSE 'CORRECTO' END, CASE WHEN v_glob = 'FALLA' THEN 'Desgaste severo en balatas traseras' ELSE 'Frenado óptimo' END);

      INSERT INTO detalle_revision (id_revision, id_punto, estado_evaluacion, observacion)
      VALUES (r, 2, 'CORRECTO', 'Presión calibrada');

      INSERT INTO detalle_revision (id_revision, id_punto, estado_evaluacion, observacion)
      VALUES (r, 3, 'CORRECTO', 'Cadena lubricada');
    END;
  END LOOP;
END;
/

-- 15. ÓRDENES DE MANTENIMIENTO (5 órdenes)
INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, fecha_inicio, fecha_fin, descripcion_trabajo, refacciones, costo_total, estado_orden)
VALUES (5, 5, 5, 'CORRECTIVO', DATE '2026-11-06', NULL, 'Cambio de balatas traseras y purga de freno hidráulico', 'Juego balatas Shimano', 380.00, 'EN_PROCESO');

INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, fecha_inicio, fecha_fin, descripcion_trabajo, refacciones, costo_total, estado_orden)
VALUES (10, 10, 5, 'CORRECTIVO', DATE '2026-11-07', NULL, 'Ajuste de desviador trasero y cambio de chicote', 'Chicote acero inoxidable', 220.00, 'EN_PROCESO');

INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, fecha_inicio, fecha_fin, descripcion_trabajo, refacciones, costo_total, estado_orden)
VALUES (20, 20, 5, 'CORRECTIVO', DATE '2026-11-08', NULL, 'Diagnóstico de celdas de batería y sensor de pedaleo', 'Sensor PAS 12 imanes', 650.00, 'EN_PROCESO');

INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, fecha_inicio, fecha_fin, descripcion_trabajo, refacciones, costo_total, estado_orden)
VALUES (1, NULL, 5, 'PREVENTIVO', DATE '2026-10-10', DATE '2026-10-11', 'Servicio mayor de 6 meses, engrase de masas y centrado de rines', 'Grasa litio', 300.00, 'FINALIZADO');

INSERT INTO mantenimiento (id_bicicleta, id_revision_origen, id_empleado_mecanico, tipo_mantenimiento, fecha_inicio, fecha_fin, descripcion_trabajo, refacciones, costo_total, estado_orden)
VALUES (16, NULL, 5, 'PREVENTIVO', DATE '2026-10-15', DATE '2026-10-16', 'Revisión de sistema eléctrico y actualización de controlador', 'Ninguna', 250.00, 'FINALIZADO');

-- 16. HISTORIAL INICIAL DE ESTADOS
INSERT INTO historial_estado_bicicleta (id_bicicleta, id_estado_anterior, id_estado_nuevo, fecha_cambio, id_empleado_responsable, justificacion)
SELECT id_bicicleta, NULL, id_estado, SYSTIMESTAMP, 1, 'Carga inicial de inventario'
FROM bicicleta;

COMMIT;