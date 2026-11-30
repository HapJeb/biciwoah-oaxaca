-- ============================================================================
-- 04_permisos.sql
-- Propósito: Otorgar privilegios mínimos al usuario de aplicación BICI_APP.
-- ============================================================================

-- Permisos sobre tablas
GRANT SELECT, INSERT, UPDATE ON usuario TO BICI_APP;
GRANT SELECT, INSERT, UPDATE, DELETE ON contacto_emergencia TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON sucursal TO BICI_APP;
GRANT SELECT, INSERT, UPDATE, DELETE ON horario_sucursal TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON empleado TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON tipo_bicicleta TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON tarifa TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON temporada TO BICI_APP;
GRANT SELECT ON estado_bicicleta TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON bicicleta TO BICI_APP;
GRANT SELECT, INSERT ON historial_estado_bicicleta TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON reserva TO BICI_APP;
GRANT SELECT, INSERT, DELETE ON detalle_reserva TO BICI_APP;
GRANT SELECT, INSERT ON pago TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON punto_inspeccion TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON revision TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON detalle_revision TO BICI_APP;
GRANT SELECT, INSERT, UPDATE ON mantenimiento TO BICI_APP;

-- Permisos sobre vistas y rutinas PL/SQL
GRANT SELECT ON v_inventario_actual TO BICI_APP;
GRANT SELECT ON v_resumen_reservas TO BICI_APP;
GRANT EXECUTE ON fn_calcular_costo TO BICI_APP;
GRANT EXECUTE ON sp_crear_reserva TO BICI_APP;