-- ============================================================================
-- 99_drop.sql
-- Propósito: Limpieza completa del esquema BICI_OWNER.
-- ============================================================================

DROP VIEW v_resumen_reservas;
DROP VIEW v_inventario_actual;

DROP PROCEDURE sp_crear_reserva;
DROP FUNCTION fn_calcular_costo;

DROP TABLE mantenimiento CASCADE CONSTRAINTS PURGE;
DROP TABLE detalle_revision CASCADE CONSTRAINTS PURGE;
DROP TABLE revision CASCADE CONSTRAINTS PURGE;
DROP TABLE punto_inspeccion CASCADE CONSTRAINTS PURGE;
DROP TABLE pago CASCADE CONSTRAINTS PURGE;
DROP TABLE detalle_reserva CASCADE CONSTRAINTS PURGE;
DROP TABLE reserva CASCADE CONSTRAINTS PURGE;
DROP TABLE historial_estado_bicicleta CASCADE CONSTRAINTS PURGE;
DROP TABLE bicicleta CASCADE CONSTRAINTS PURGE;
DROP TABLE estado_bicicleta CASCADE CONSTRAINTS PURGE;
DROP TABLE temporada CASCADE CONSTRAINTS PURGE;
DROP TABLE tarifa CASCADE CONSTRAINTS PURGE;
DROP TABLE tipo_bicicleta CASCADE CONSTRAINTS PURGE;
DROP TABLE empleado CASCADE CONSTRAINTS PURGE;
DROP TABLE horario_sucursal CASCADE CONSTRAINTS PURGE;
DROP TABLE sucursal CASCADE CONSTRAINTS PURGE;
DROP TABLE contacto_emergencia CASCADE CONSTRAINTS PURGE;
DROP TABLE usuario CASCADE CONSTRAINTS PURGE;