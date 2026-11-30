-- ============================================================================
-- 05_cambios_modelo.sql
-- Propósito: "Cambios al modelo" de la Fase 2 (el PDF exige documentarlos).
--   1) sp_agregar_bicicleta_reserva: sp_crear_reserva solo recibe UNA bicicleta, pero
--      RF-05 permite de 1 a 5 por reserva. Este procedimiento agrega las demás con las
--      mismas validaciones (RN-02, RN-03), congela sus precios (RN-17) y recalcula los montos.
--   2) Permiso para que el portal complete responsable y motivo en el historial de estados.
-- Se ejecuta como BICI_OWNER (o con run_05.bat, que usa SYSDBA y no pide contraseñas).
-- ============================================================================

CREATE OR REPLACE PROCEDURE sp_agregar_bicicleta_reserva (
    p_id_reserva   IN NUMBER,
    p_id_bicicleta IN NUMBER
)
IS
    v_inicio      TIMESTAMP;
    v_fin         TIMESTAMP;
    v_estado      VARCHAR2(20);
    v_id_origen   NUMBER(5);
    v_permite_res CHAR(1);
    v_id_tipo     NUMBER(5);
    v_id_suc_bici NUMBER(5);
    v_total_bicis NUMBER;
    v_traslapes   NUMBER;
    v_precio_hora NUMBER(8,2);
    v_precio_dia  NUMBER(8,2);
    v_deposito    NUMBER(8,2);
    v_pct_temp    NUMBER(5,2) := 0;
    v_costo       NUMBER(10,2);
    v_subtotal    NUMBER(10,2);
    v_inc_temp    NUMBER(10,2);
BEGIN
    SAVEPOINT sp_inicio_agregar;

    SELECT fecha_inicio_programada, fecha_fin_programada, estado_reserva, id_sucursal_origen
      INTO v_inicio, v_fin, v_estado, v_id_origen
      FROM reserva
     WHERE id_reserva = p_id_reserva
       FOR UPDATE;

    IF v_estado != 'PENDIENTE_PAGO' THEN
        RAISE_APPLICATION_ERROR(-20020, 'Solo se pueden agregar bicicletas a una reserva pendiente de pago.');
    END IF;

    SELECT COUNT(*) INTO v_total_bicis FROM detalle_reserva WHERE id_reserva = p_id_reserva;
    IF v_total_bicis >= 5 THEN
        RAISE_APPLICATION_ERROR(-20021, 'Una reserva puede incluir como máximo 5 bicicletas.');
    END IF;

    SELECT eb.permite_reserva, b.id_tipo_bicicleta, b.id_sucursal_actual
      INTO v_permite_res, v_id_tipo, v_id_suc_bici
      FROM bicicleta b
      JOIN estado_bicicleta eb ON b.id_estado = eb.id_estado
     WHERE b.id_bicicleta = p_id_bicicleta;

    IF v_permite_res != 'S' THEN
        RAISE_APPLICATION_ERROR(-20006, 'La bicicleta seleccionada no está disponible para reserva (en taller, renta o baja).');
    END IF;

    IF v_id_suc_bici != v_id_origen THEN
        RAISE_APPLICATION_ERROR(-20022, 'La bicicleta no se encuentra en la sucursal de recogida de la reserva.');
    END IF;

    -- RN-02: sin traslape con otras reservas activas (se excluye la propia reserva)
    SELECT COUNT(*) INTO v_traslapes
      FROM detalle_reserva dr
      JOIN reserva r ON dr.id_reserva = r.id_reserva
     WHERE dr.id_bicicleta = p_id_bicicleta
       AND r.id_reserva != p_id_reserva
       AND r.estado_reserva IN ('PENDIENTE_PAGO', 'CONFIRMADA', 'EN_CURSO')
       AND v_inicio < r.fecha_fin_programada
       AND v_fin > r.fecha_inicio_programada;

    IF v_traslapes > 0 THEN
        RAISE_APPLICATION_ERROR(-20007, 'La bicicleta ya se encuentra reservada en el horario seleccionado.');
    END IF;

    -- RN-17: congelar precios vigentes
    BEGIN
        SELECT precio_hora, precio_dia, deposito_garantia
          INTO v_precio_hora, v_precio_dia, v_deposito
          FROM tarifa
         WHERE id_tipo_bicicleta = v_id_tipo
           AND fecha_inicio_vigencia <= TRUNC(CAST(v_inicio AS DATE))
           AND (fecha_fin_vigencia IS NULL OR fecha_fin_vigencia >= TRUNC(CAST(v_inicio AS DATE)))
         FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20011, 'No existe una tarifa vigente configurada para el tipo de bicicleta.');
    END;

    SELECT NVL(MAX(porcentaje_incremento), 0) INTO v_pct_temp
      FROM temporada
     WHERE TRUNC(CAST(v_inicio AS DATE)) BETWEEN fecha_inicio AND fecha_fin;

    v_costo    := fn_calcular_costo(v_id_tipo, v_inicio, v_fin);
    v_subtotal := ROUND(v_costo / (1 + (v_pct_temp / 100)), 2);
    v_inc_temp := v_costo - v_subtotal;

    INSERT INTO detalle_reserva (
        id_reserva, id_bicicleta, precio_hora_aplicado, precio_dia_aplicado, deposito_aplicado, subtotal_bicicleta
    ) VALUES (
        p_id_reserva, p_id_bicicleta, v_precio_hora, v_precio_dia, v_deposito, v_subtotal
    );

    UPDATE reserva
       SET monto_subtotal        = monto_subtotal + v_subtotal,
           monto_incremento_temp = monto_incremento_temp + v_inc_temp,
           monto_total_estimado  = monto_total_estimado + v_costo
     WHERE id_reserva = p_id_reserva;

EXCEPTION
    WHEN NO_DATA_FOUND THEN
        ROLLBACK TO sp_inicio_agregar;
        RAISE_APPLICATION_ERROR(-20023, 'No se encontró la reserva o la bicicleta indicada.');
    WHEN OTHERS THEN
        ROLLBACK TO sp_inicio_agregar;
        RAISE;
END sp_agregar_bicicleta_reserva;
/

SHOW ERRORS PROCEDURE sp_agregar_bicicleta_reserva

GRANT EXECUTE ON sp_agregar_bicicleta_reserva TO BICI_APP;

-- El trigger del historial registra el cambio sin responsable; el portal lo completa
-- (solo esas dos columnas) con el empleado y el motivo del cambio manual.
GRANT UPDATE (id_empleado_responsable, justificacion) ON historial_estado_bicicleta TO BICI_APP;
