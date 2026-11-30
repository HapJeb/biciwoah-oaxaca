-- ============================================================================
-- 03_consultas_rutinas.sql
-- Propósito: Vistas, función fn_calcular_costo, procedimiento sp_crear_reserva,
--            triggers (evitando ORA-04091) y las 10 consultas de negocio.
-- ============================================================================

-- ============================================================================
-- A. VISTAS OBLIGATORIAS (2 vistas)
-- ============================================================================

CREATE OR REPLACE VIEW v_inventario_actual AS
SELECT b.id_bicicleta,
       b.codigo_inventario,
       b.numero_serie,
       tb.nombre_tipo AS tipo_bicicleta,
       b.marca,
       b.modelo,
       b.color,
       s.nombre AS sucursal_actual,
       eb.nombre_estado AS estado_actual,
       eb.permite_reserva,
       (SELECT MAX(r.fecha_revision)
        FROM revision r
        WHERE r.id_bicicleta = b.id_bicicleta) AS ultima_revision
FROM bicicleta b
JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
JOIN sucursal s ON b.id_sucursal_actual = s.id_sucursal
JOIN estado_bicicleta eb ON b.id_estado = eb.id_estado;

CREATE OR REPLACE VIEW v_resumen_reservas AS
SELECT r.id_reserva,
       r.folio,
       u.nombre || ' ' || u.apellido_paterno AS cliente,
       u.pais_origen,
       so.nombre AS sucursal_origen,
       sd.nombre AS sucursal_destino,
       r.fecha_inicio_programada,
       r.fecha_fin_programada,
       r.monto_subtotal,
       r.monto_incremento_temp,
       r.monto_total_estimado,
       r.estado_reserva,
       NVL((SELECT SUM(p.monto)
            FROM pago p
            WHERE p.id_reserva = r.id_reserva
              AND p.concepto IN ('ANTICIPO', 'SALDO_RENTA', 'RECARGO_RETRASO', 'CARGO_DANO', 'PENALIZACION_CANCELACION')), 0) AS total_pagado_cliente
FROM reserva r
JOIN usuario u ON r.id_cliente = u.id_usuario
JOIN sucursal so ON r.id_sucursal_origen = so.id_sucursal
JOIN sucursal sd ON r.id_sucursal_destino = sd.id_sucursal;

-- ============================================================================
-- B. FUNCIÓN PL/SQL: fn_calcular_costo (Implementa RN-06 y RN-07)
-- ============================================================================

CREATE OR REPLACE FUNCTION fn_calcular_costo (
    p_id_tipo IN NUMBER,
    p_inicio  IN TIMESTAMP,
    p_fin     IN TIMESTAMP
) RETURN NUMBER
IS
    v_precio_hora   NUMBER(8,2);
    v_precio_dia    NUMBER(8,2);
    v_pct_temp      NUMBER(5,2) := 0;
    v_total_minutos NUMBER;
    v_dias          NUMBER;
    v_min_restantes NUMBER;
    v_horas_cobrar  NUMBER;
    v_costo_horas   NUMBER(10,2);
    v_costo_base    NUMBER(10,2);
    v_costo_final   NUMBER(10,2);
BEGIN
    IF p_fin <= p_inicio THEN
        RAISE_APPLICATION_ERROR(-20010, 'La fecha de fin debe ser posterior a la fecha de inicio.');
    END IF;

    -- Obtener tarifa vigente para la fecha de inicio (RN-17)
    SELECT precio_hora, precio_dia
    INTO v_precio_hora, v_precio_dia
    FROM tarifa
    WHERE id_tipo_bicicleta = p_id_tipo
      AND fecha_inicio_vigencia <= TRUNC(CAST(p_inicio AS DATE))
      AND (fecha_fin_vigencia IS NULL OR fecha_fin_vigencia >= TRUNC(CAST(p_inicio AS DATE)))
    FETCH FIRST 1 ROWS ONLY;

    -- Calcular duración total en minutos
    v_total_minutos := EXTRACT(DAY FROM (p_fin - p_inicio)) * 1440
                     + EXTRACT(HOUR FROM (p_fin - p_inicio)) * 60
                     + EXTRACT(MINUTE FROM (p_fin - p_inicio));

    -- Bloques completos de 24 horas (1440 min) - RN-06
    v_dias := FLOOR(v_total_minutos / 1440);
    v_min_restantes := MOD(v_total_minutos, 1440);

    -- Fracción mayor a 15 minutos cuenta como hora completa
    IF v_min_restantes > 0 THEN
        v_horas_cobrar := FLOOR(v_min_restantes / 60);
        IF MOD(v_min_restantes, 60) > 15 THEN
            v_horas_cobrar := v_horas_cobrar + 1;
        END IF;
    ELSE
        v_horas_cobrar := 0;
    END IF;

    v_costo_horas := v_horas_cobrar * v_precio_hora;

    -- Si el importe de las horas restantes supera la tarifa por día, se cobra 1 día completo
    IF v_costo_horas > v_precio_dia THEN
        v_costo_base := (v_dias + 1) * v_precio_dia;
    ELSE
        v_costo_base := (v_dias * v_precio_dia) + v_costo_horas;
    END IF;

    -- Verificar si la fecha de inicio cae en temporada alta (RN-07)
    SELECT NVL(MAX(porcentaje_incremento), 0)
    INTO v_pct_temp
    FROM temporada
    WHERE TRUNC(CAST(p_inicio AS DATE)) BETWEEN fecha_inicio AND fecha_fin;

    v_costo_final := ROUND(v_costo_base * (1 + (v_pct_temp / 100)), 2);
    RETURN v_costo_final;
EXCEPTION
    WHEN NO_DATA_FOUND THEN
        RAISE_APPLICATION_ERROR(-20011, 'No existe una tarifa vigente configurada para el tipo de bicicleta.');
END fn_calcular_costo;
/

-- Pruebas de validación de fn_calcular_costo con los casos del Anexo B:
SELECT fn_calcular_costo(1, TIMESTAMP '2026-08-10 10:00:00', TIMESTAMP '2026-08-10 13:40:00') AS caso_1_urbana_200,
       fn_calcular_costo(1, TIMESTAMP '2026-08-10 10:00:00', TIMESTAMP '2026-08-10 13:10:00') AS caso_2_urbana_150,
       fn_calcular_costo(2, TIMESTAMP '2026-08-10 08:00:00', TIMESTAMP '2026-08-10 16:00:00') AS caso_3_montana_450,
       fn_calcular_costo(4, TIMESTAMP '2026-08-10 08:00:00', TIMESTAMP '2026-08-12 11:00:00') AS caso_4_electrica_1860,
       fn_calcular_costo(4, TIMESTAMP '2026-07-20 08:00:00', TIMESTAMP '2026-07-22 11:00:00') AS caso_5_guelaguetza_2232
FROM dual;

-- ============================================================================
-- C. PROCEDIMIENTO ALMACENADO: sp_crear_reserva (Valida RN-01 a RN-04)
-- ============================================================================

CREATE OR REPLACE PROCEDURE sp_crear_reserva (
    p_id_cliente     IN  NUMBER,
    p_id_bicicleta   IN  NUMBER,
    p_id_suc_origen  IN  NUMBER,
    p_id_suc_destino IN  NUMBER,
    p_inicio         IN  TIMESTAMP,
    p_fin            IN  TIMESTAMP,
    p_folio_out      OUT VARCHAR2
)
IS
    v_fecha_nac      DATE;
    v_estatus_usr    CHAR(1);
    v_permite_res    CHAR(1);
    v_id_tipo        NUMBER(5);
    v_traslapes      NUMBER;
    v_duracion_horas NUMBER;
    v_precio_hora    NUMBER(8,2);
    v_precio_dia     NUMBER(8,2);
    v_deposito       NUMBER(8,2);
    v_costo_total    NUMBER(10,2);
    v_id_temporada   NUMBER(5);
    v_pct_temp       NUMBER(5,2) := 0;
    v_subtotal       NUMBER(10,2);
    v_inc_temp       NUMBER(10,2);
    v_id_reserva     NUMBER(10);
BEGIN
    SAVEPOINT sp_inicio_reserva;

    -- RN-01: Validar mayoría de edad (+18) y cuenta activa
    SELECT fecha_nacimiento, estatus
    INTO v_fecha_nac, v_estatus_usr
    FROM usuario
    WHERE id_usuario = p_id_cliente;

    IF v_estatus_usr != 'A' THEN
        RAISE_APPLICATION_ERROR(-20001, 'La cuenta del cliente se encuentra bloqueada.');
    END IF;

    IF MONTHS_BETWEEN(TRUNC(SYSDATE), v_fecha_nac) < 216 THEN
        RAISE_APPLICATION_ERROR(-20002, 'El titular de la reserva debe ser mayor de 18 años.');
    END IF;

    -- RN-04: Duración mínima 1h, máxima 7 días (168h), anticipación máxima 60 días
    v_duracion_horas := (CAST(p_fin AS DATE) - CAST(p_inicio AS DATE)) * 24;

    IF v_duracion_horas < 1 THEN
        RAISE_APPLICATION_ERROR(-20003, 'La duración mínima de renta es de 1 hora.');
    END IF;

    IF v_duracion_horas > 168 THEN
        RAISE_APPLICATION_ERROR(-20004, 'La duración máxima de renta es de 7 días (168 horas).');
    END IF;

    IF CAST(p_inicio AS DATE) > SYSDATE + 60 THEN
        RAISE_APPLICATION_ERROR(-20005, 'La anticipación máxima para reservar es de 60 días.');
    END IF;

    -- RN-03: Validar estado de la bicicleta (Disponible o Reservada sin traslape)
    SELECT eb.permite_reserva, b.id_tipo_bicicleta
    INTO v_permite_res, v_id_tipo
    FROM bicicleta b
    JOIN estado_bicicleta eb ON b.id_estado = eb.id_estado
    WHERE b.id_bicicleta = p_id_bicicleta;

    IF v_permite_res != 'S' THEN
        RAISE_APPLICATION_ERROR(-20006, 'La bicicleta seleccionada no está disponible para reserva (en taller, renta o baja).');
    END IF;

    -- RN-02: Verificar que no haya traslape de horarios con otras reservas activas
    SELECT COUNT(*)
    INTO v_traslapes
    FROM detalle_reserva dr
    JOIN reserva r ON dr.id_reserva = r.id_reserva
    WHERE dr.id_bicicleta = p_id_bicicleta
      AND r.estado_reserva IN ('PENDIENTE_PAGO', 'CONFIRMADA', 'EN_CURSO')
      AND p_inicio < r.fecha_fin_programada
      AND p_fin > r.fecha_inicio_programada;

    IF v_traslapes > 0 THEN
        RAISE_APPLICATION_ERROR(-20007, 'La bicicleta ya se encuentra reservada en el horario seleccionado.');
    END IF;

    -- Obtener tarifas vigentes para congelar precios (RN-17)
    SELECT precio_hora, precio_dia, deposito_garantia
    INTO v_precio_hora, v_precio_dia, v_deposito
    FROM tarifa
    WHERE id_tipo_bicicleta = v_id_tipo
      AND fecha_inicio_vigencia <= TRUNC(CAST(p_inicio AS DATE))
      AND (fecha_fin_vigencia IS NULL OR fecha_fin_vigencia >= TRUNC(CAST(p_inicio AS DATE)))
    FETCH FIRST 1 ROWS ONLY;

    -- Verificar temporada alta aplicable
    BEGIN
        SELECT id_temporada, porcentaje_incremento
        INTO v_id_temporada, v_pct_temp
        FROM temporada
        WHERE TRUNC(CAST(p_inicio AS DATE)) BETWEEN fecha_inicio AND fecha_fin
        FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            v_id_temporada := NULL;
            v_pct_temp := 0;
    END;

    -- Calcular costo total usando fn_calcular_costo
    v_costo_total := fn_calcular_costo(v_id_tipo, p_inicio, p_fin);
    v_subtotal := ROUND(v_costo_total / (1 + (v_pct_temp / 100)), 2);
    v_inc_temp := v_costo_total - v_subtotal;

    p_folio_out := 'R-' || TO_CHAR(SYSDATE, 'YYYY') || '-' || LPAD(TRUNC(DBMS_RANDOM.VALUE(1000, 9999)), 4, '0');

    INSERT INTO reserva (
        folio, id_cliente, id_sucursal_origen, id_sucursal_destino, id_temporada,
        fecha_inicio_programada, fecha_fin_programada,
        monto_subtotal, monto_incremento_temp, monto_total_estimado, estado_reserva
    ) VALUES (
        p_folio_out, p_id_cliente, p_id_suc_origen, p_id_suc_destino, v_id_temporada,
        p_inicio, p_fin, v_subtotal, v_inc_temp, v_costo_total, 'PENDIENTE_PAGO'
    ) RETURNING id_reserva INTO v_id_reserva;

    INSERT INTO detalle_reserva (
        id_reserva, id_bicicleta, precio_hora_aplicado, precio_dia_aplicado, deposito_aplicado, subtotal_bicicleta
    ) VALUES (
        v_id_reserva, p_id_bicicleta, v_precio_hora, v_precio_dia, v_deposito, v_subtotal
    );

EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK TO sp_inicio_reserva;
        RAISE;
END sp_crear_reserva;
/

-- ============================================================================
-- D. TRIGGERS OBLIGATORIOS (2 triggers, sin error ORA-04091)
-- ============================================================================

-- Trigger 1: Auditoría automática al cambiar el estado de una bicicleta
CREATE OR REPLACE TRIGGER trg_historial_estado_bici
AFTER UPDATE OF id_estado ON bicicleta
FOR EACH ROW
WHEN (OLD.id_estado != NEW.id_estado)
BEGIN
    INSERT INTO historial_estado_bicicleta (
        id_bicicleta, id_estado_anterior, id_estado_nuevo, fecha_cambio, justificacion
    ) VALUES (
        :NEW.id_bicicleta,
        :OLD.id_estado,
        :NEW.id_estado,
        SYSTIMESTAMP,
        'Cambio automático registrado por actualización de estado en bicicleta'
    );
END;
/

-- Trigger 2: Si en detalle_revision un punto resulta en FALLA, la bicicleta pasa
-- automáticamente a 'En mantenimiento' (RN-14). Al estar sobre la tabla hija
-- (detalle_revision) y actualizar la tabla padre (bicicleta), evita ORA-04091.
CREATE OR REPLACE TRIGGER trg_falla_a_mantenimiento
AFTER INSERT OR UPDATE OF estado_evaluacion ON detalle_revision
FOR EACH ROW
WHEN (NEW.estado_evaluacion = 'FALLA')
DECLARE
    v_id_bicicleta NUMBER(10);
    v_id_est_mant  NUMBER(3);
BEGIN
    SELECT id_bicicleta
    INTO v_id_bicicleta
    FROM revision
    WHERE id_revision = :NEW.id_revision;

    SELECT id_estado
    INTO v_id_est_mant
    FROM estado_bicicleta
    WHERE nombre_estado = 'En mantenimiento';

    UPDATE bicicleta
    SET id_estado = v_id_est_mant
    WHERE id_bicicleta = v_id_bicicleta
      AND id_estado != v_id_est_mant;
END;
/

-- ============================================================================
-- E. LAS 10 CONSULTAS OBLIGATORIAS DE NEGOCIO (E7)
-- ============================================================================

-- 1. Bicicletas disponibles de un tipo y sucursal dados para un rango de fecha y hora (sin traslape)
SELECT b.id_bicicleta,
       b.codigo_inventario,
       tb.nombre_tipo,
       b.marca,
       b.modelo,
       s.nombre AS sucursal
FROM bicicleta b
JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
JOIN sucursal s ON b.id_sucursal_actual = s.id_sucursal
JOIN estado_bicicleta eb ON b.id_estado = eb.id_estado
WHERE b.id_tipo_bicicleta = 1 -- Ej. Urbana
  AND b.id_sucursal_actual = 1 -- Ej. Centro Histórico
  AND eb.permite_reserva = 'S'
  AND NOT EXISTS (
      SELECT 1
      FROM detalle_reserva dr
      JOIN reserva r ON dr.id_reserva = r.id_reserva
      WHERE dr.id_bicicleta = b.id_bicicleta
        AND r.estado_reserva IN ('PENDIENTE_PAGO', 'CONFIRMADA', 'EN_CURSO')
        AND TIMESTAMP '2026-11-21 10:00:00' < r.fecha_fin_programada
        AND TIMESTAMP '2026-11-21 13:40:00' > r.fecha_inicio_programada
  );

-- 2. Ingresos por mes, por sucursal y por tipo de bicicleta (con ROLLUP para subtotales)
SELECT TO_CHAR(r.fecha_inicio_programada, 'YYYY-MM') AS mes,
       s.nombre AS sucursal,
       tb.nombre_tipo AS tipo_bicicleta,
       SUM(dr.subtotal_bicicleta) AS ingresos_mxn
FROM reserva r
JOIN detalle_reserva dr ON r.id_reserva = dr.id_reserva
JOIN bicicleta b ON dr.id_bicicleta = b.id_bicicleta
JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
JOIN sucursal s ON r.id_sucursal_origen = s.id_sucursal
WHERE r.estado_reserva = 'FINALIZADA'
GROUP BY ROLLUP (TO_CHAR(r.fecha_inicio_programada, 'YYYY-MM'), s.nombre, tb.nombre_tipo);

-- 3. Las 5 bicicletas más rentadas y las 5 menos rentadas
SELECT * FROM (
    SELECT b.codigo_inventario,
           tb.nombre_tipo,
           COUNT(dr.id_reserva) AS total_rentas,
           RANK() OVER (ORDER BY COUNT(dr.id_reserva) DESC) AS ranking_mas_rentadas
    FROM bicicleta b
    JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
    LEFT JOIN detalle_reserva dr ON b.id_bicicleta = dr.id_bicicleta
    GROUP BY b.codigo_inventario, tb.nombre_tipo
    ORDER BY total_rentas DESC
) FETCH FIRST 5 ROWS ONLY;

SELECT * FROM (
    SELECT b.codigo_inventario,
           tb.nombre_tipo,
           COUNT(dr.id_reserva) AS total_rentas,
           RANK() OVER (ORDER BY COUNT(dr.id_reserva) ASC) AS ranking_menos_rentadas
    FROM bicicleta b
    JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
    LEFT JOIN detalle_reserva dr ON b.id_bicicleta = dr.id_bicicleta
    GROUP BY b.codigo_inventario, tb.nombre_tipo
    ORDER BY total_rentas ASC
) FETCH FIRST 5 ROWS ONLY;

-- 4. Clientes con más reservas finalizadas y el monto total que han pagado
SELECT u.id_usuario,
       u.nombre || ' ' || u.apellido_paterno AS cliente,
       u.pais_origen,
       COUNT(DISTINCT r.id_reserva) AS reservas_finalizadas,
       NVL(SUM(p.monto), 0) AS monto_total_pagado
FROM usuario u
JOIN reserva r ON u.id_usuario = r.id_cliente
LEFT JOIN pago p ON r.id_reserva = p.id_reserva
  AND p.concepto IN ('ANTICIPO', 'SALDO_RENTA', 'RECARGO_RETRASO', 'CARGO_DANO')
WHERE r.estado_reserva = 'FINALIZADA'
GROUP BY u.id_usuario, u.nombre, u.apellido_paterno, u.pais_origen
ORDER BY reservas_finalizadas DESC, monto_total_pagado DESC;

-- 5. Bicicletas con al menos una revisión con resultado Falla en los últimos 30 días, indicando el punto que falló
SELECT DISTINCT b.codigo_inventario,
       tb.nombre_tipo,
       pi.nombre_punto AS punto_fallado,
       dr.observacion,
       rev.fecha_revision
FROM revision rev
JOIN bicicleta b ON rev.id_bicicleta = b.id_bicicleta
JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
JOIN detalle_revision dr ON rev.id_revision = dr.id_revision
JOIN punto_inspeccion pi ON dr.id_punto = pi.id_punto
WHERE dr.estado_evaluacion = 'FALLA'
  AND rev.fecha_revision >= SYSTIMESTAMP - INTERVAL '30' DAY
ORDER BY rev.fecha_revision DESC;

-- 6. Reservas canceladas y no presentadas con el monto retenido
SELECT r.folio,
       u.nombre || ' ' || u.apellido_paterno AS cliente,
       r.estado_reserva,
       r.monto_total_estimado,
       NVL(SUM(CASE WHEN p.concepto IN ('ANTICIPO', 'PENALIZACION_CANCELACION') THEN p.monto ELSE 0 END), 0)
       - NVL(SUM(CASE WHEN p.concepto = 'REEMBOLSO_ANTICIPO' THEN p.monto ELSE 0 END), 0) AS monto_retenido_mxn
FROM reserva r
JOIN usuario u ON r.id_cliente = u.id_usuario
LEFT JOIN pago p ON r.id_reserva = p.id_reserva
WHERE r.estado_reserva IN ('CANCELADA', 'NO_PRESENTADA')
GROUP BY r.folio, u.nombre, u.apellido_paterno, r.estado_reserva, r.monto_total_estimado;

-- 7. Porcentaje de ocupación por sucursal en un periodo
SELECT s.nombre AS sucursal,
       COUNT(DISTINCT b.id_bicicleta) AS flota_total,
       COUNT(DISTINCT dr.id_bicicleta) AS bicicletas_rentadas_periodo,
       ROUND((COUNT(DISTINCT dr.id_bicicleta) / NULLIF(COUNT(DISTINCT b.id_bicicleta), 0)) * 100, 2) AS porcentaje_ocupacion
FROM sucursal s
LEFT JOIN bicicleta b ON s.id_sucursal = b.id_sucursal_actual
LEFT JOIN detalle_reserva dr ON b.id_bicicleta = dr.id_bicicleta
LEFT JOIN reserva r ON dr.id_reserva = r.id_reserva
  AND r.estado_reserva IN ('CONFIRMADA', 'EN_CURSO', 'FINALIZADA')
  AND r.fecha_inicio_programada BETWEEN TIMESTAMP '2026-09-01 00:00:00' AND TIMESTAMP '2026-11-30 23:59:59'
GROUP BY s.nombre;

-- 8. Historial completo de estados de una bicicleta, con el usuario que hizo cada cambio
SELECT b.codigo_inventario,
       ea.nombre_estado AS estado_anterior,
       en.nombre_estado AS estado_nuevo,
       h.fecha_cambio,
       NVL(u.nombre || ' ' || u.apellido_paterno, 'Sistema / Trigger') AS responsable,
       h.justificacion
FROM historial_estado_bicicleta h
JOIN bicicleta b ON h.id_bicicleta = b.id_bicicleta
LEFT JOIN estado_bicicleta ea ON h.id_estado_anterior = ea.id_estado
JOIN estado_bicicleta en ON h.id_estado_nuevo = en.id_estado
LEFT JOIN empleado e ON h.id_empleado_responsable = e.id_empleado
LEFT JOIN usuario u ON e.id_usuario = u.id_usuario
WHERE b.codigo_inventario = 'URB-005'
ORDER BY h.fecha_cambio DESC;

-- 9. Bicicletas con más de 15 días sin revisión periódica (RN-15)
SELECT b.id_bicicleta,
       b.codigo_inventario,
       tb.nombre_tipo,
       s.nombre AS sucursal_actual,
       MAX(r.fecha_revision) AS ultima_revision_periodica,
       TRUNC(SYSDATE - CAST(MAX(r.fecha_revision) AS DATE)) AS dias_sin_revision
FROM bicicleta b
JOIN tipo_bicicleta tb ON b.id_tipo_bicicleta = tb.id_tipo_bicicleta
JOIN sucursal s ON b.id_sucursal_actual = s.id_sucursal
LEFT JOIN revision r ON b.id_bicicleta = r.id_bicicleta
  AND r.tipo_revision = 'PERIODICA'
GROUP BY b.id_bicicleta, b.codigo_inventario, tb.nombre_tipo, s.nombre
HAVING MAX(r.fecha_revision) IS NULL
    OR MAX(r.fecha_revision) < SYSTIMESTAMP - INTERVAL '15' DAY
ORDER BY dias_sin_revision DESC NULLS FIRST;

-- 10. Devoluciones con retraso, minutos de retraso y recargo cobrado
SELECT r.folio,
       u.nombre || ' ' || u.apellido_paterno AS cliente,
       r.fecha_fin_programada,
       r.fecha_devolucion_real,
       ROUND((CAST(r.fecha_devolucion_real AS DATE) - CAST(r.fecha_fin_programada AS DATE)) * 1440) AS minutos_retraso,
       NVL((SELECT SUM(p.monto)
            FROM pago p
            WHERE p.id_reserva = r.id_reserva
              AND p.concepto = 'RECARGO_RETRASO'), 0) AS recargo_cobrado_mxn
FROM reserva r
JOIN usuario u ON r.id_cliente = u.id_usuario
WHERE r.fecha_devolucion_real > r.fecha_fin_programada + INTERVAL '15' MINUTE
ORDER BY minutos_retraso DESC;

-- Verificación obligatoria de que todos los objetos PL/SQL quedaron VALID
SELECT object_name, object_type, status
FROM user_objects
WHERE object_type IN ('VIEW', 'FUNCTION', 'PROCEDURE', 'TRIGGER')
ORDER BY object_type, object_name;