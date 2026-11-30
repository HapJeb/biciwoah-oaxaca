-- ============================================================================
-- 00_usuarios.sql
-- Propósito: Creación del esquema propietario (BICI_OWNER) y usuario de
--            aplicación con privilegios mínimos (BICI_APP).
-- ============================================================================

-- Ajusta el nombre del tablespace si tu PDB usa USERS o DATA
CREATE USER BICI_OWNER IDENTIFIED BY "BiciWoahOwner2026#"
  DEFAULT TABLESPACE USERS
  TEMPORARY TABLESPACE TEMP
  QUOTA UNLIMITED ON USERS;

GRANT CREATE SESSION,
      CREATE TABLE,
      CREATE VIEW,
      CREATE SEQUENCE,
      CREATE PROCEDURE,
      CREATE TRIGGER
TO BICI_OWNER;

-- Usuario limitado para la conexión desde el portal web
CREATE USER BICI_APP IDENTIFIED BY "BiciWoahApp2026#"
  DEFAULT TABLESPACE USERS
  TEMPORARY TABLESPACE TEMP;

GRANT CREATE SESSION TO BICI_APP;