-- ============================================================================
-- 01_ddl.sql
-- Propósito: Creación de las 18 tablas del modelo, llaves primarias IDENTITY,
--            llaves foráneas, restricciones CHECK/UNIQUE, índices y comentarios.
-- ============================================================================

ALTER SESSION SET TIME_ZONE = 'America/Mexico_City';

-- 1. USUARIO
CREATE TABLE usuario (
    id_usuario            NUMBER(10)    GENERATED ALWAYS AS IDENTITY,
    nombre                VARCHAR2(50)  NOT NULL,
    apellido_paterno      VARCHAR2(50)  NOT NULL,
    apellido_materno      VARCHAR2(50),
    email                 VARCHAR2(100) NOT NULL,
    telefono              VARCHAR2(20)  NOT NULL,
    tipo_identificacion   VARCHAR2(20)  NOT NULL,
    numero_identificacion VARCHAR2(30)  NOT NULL,
    pais_origen           VARCHAR2(50)  DEFAULT 'México' NOT NULL,
    fecha_nacimiento      DATE          NOT NULL,
    password_hash         VARCHAR2(255) NOT NULL,
    rol                   VARCHAR2(15)  DEFAULT 'CLIENTE' NOT NULL,
    fecha_registro        TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL,
    ultimo_acceso         TIMESTAMP,
    estatus               CHAR(1)       DEFAULT 'A' NOT NULL,
    CONSTRAINT pk_usuario PRIMARY KEY (id_usuario),
    CONSTRAINT uq_usuario_email UNIQUE (email),
    CONSTRAINT uq_usuario_num_id UNIQUE (numero_identificacion),
    CONSTRAINT chk_usuario_email CHECK (REGEXP_LIKE(email, '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')),
    CONSTRAINT chk_usuario_tipo_id CHECK (tipo_identificacion IN ('INE', 'PASAPORTE', 'LICENCIA', 'OTRA')),
    CONSTRAINT chk_usuario_rol CHECK (rol IN ('CLIENTE', 'EMPLEADO', 'ADMIN')),
    CONSTRAINT chk_usuario_estatus CHECK (estatus IN ('A', 'B')) -- Activa / Bloqueada
);

COMMENT ON TABLE usuario IS 'Usuarios registrados en el sistema (clientes, empleados y administradores)';
COMMENT ON COLUMN usuario.estatus IS 'Estado de la cuenta: A = Activa, B = Bloqueada';

-- 2. CONTACTO_EMERGENCIA
CREATE TABLE contacto_emergencia (
    id_contacto     NUMBER(10)    GENERATED ALWAYS AS IDENTITY,
    id_usuario      NUMBER(10)    NOT NULL,
    nombre_completo VARCHAR2(100) NOT NULL,
    parentesco      VARCHAR2(30)  NOT NULL,
    telefono        VARCHAR2(20)  NOT NULL,
    CONSTRAINT pk_contacto_emergencia PRIMARY KEY (id_contacto),
    CONSTRAINT fk_contacto_usuario FOREIGN KEY (id_usuario)
        REFERENCES usuario (id_usuario) ON DELETE CASCADE
);

CREATE INDEX ix_contacto_usuario ON contacto_emergencia (id_usuario);
COMMENT ON TABLE contacto_emergencia IS 'Contactos de emergencia asociados a los clientes';

-- 3. SUCURSAL
CREATE TABLE sucursal (
    id_sucursal      NUMBER(5)     GENERATED ALWAYS AS IDENTITY,
    nombre           VARCHAR2(50)  NOT NULL,
    calle_numero     VARCHAR2(100) NOT NULL,
    barrio_colonia   VARCHAR2(50)  NOT NULL,
    codigo_postal    VARCHAR2(5)   NOT NULL,
    telefono         VARCHAR2(20)  NOT NULL,
    latitud          NUMBER(10,6),
    longitud         NUMBER(10,6),
    capacidad_maxima NUMBER(4)     DEFAULT 30 NOT NULL,
    activa           CHAR(1)       DEFAULT 'S' NOT NULL,
    CONSTRAINT pk_sucursal PRIMARY KEY (id_sucursal),
    CONSTRAINT uq_sucursal_nombre UNIQUE (nombre),
    CONSTRAINT chk_sucursal_cp CHECK (REGEXP_LIKE(codigo_postal, '^[0-9]{5}$')),
    CONSTRAINT chk_sucursal_cap CHECK (capacidad_maxima > 0),
    CONSTRAINT chk_sucursal_activa CHECK (activa IN ('S', 'N'))
);

COMMENT ON TABLE sucursal IS 'Sucursales físicas de BiciWoahOaxaca';

-- 4. HORARIO_SUCURSAL
CREATE TABLE horario_sucursal (
    id_horario    NUMBER(5)    GENERATED ALWAYS AS IDENTITY,
    id_sucursal   NUMBER(5)    NOT NULL,
    dia_semana    VARCHAR2(10) NOT NULL,
    hora_apertura VARCHAR2(5)  NOT NULL,
    hora_cierre   VARCHAR2(5)  NOT NULL,
    CONSTRAINT pk_horario_sucursal PRIMARY KEY (id_horario),
    CONSTRAINT uq_horario_suc_dia UNIQUE (id_sucursal, dia_semana),
    CONSTRAINT fk_horario_sucursal FOREIGN KEY (id_sucursal)
        REFERENCES sucursal (id_sucursal) ON DELETE CASCADE,
    CONSTRAINT chk_horario_dia CHECK (dia_semana IN ('LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO')),
    CONSTRAINT chk_horario_formato CHECK (REGEXP_LIKE(hora_apertura, '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND REGEXP_LIKE(hora_cierre, '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
    CONSTRAINT chk_horario_horas CHECK (hora_cierre > hora_apertura)
);

CREATE INDEX ix_horario_sucursal ON horario_sucursal (id_sucursal);
COMMENT ON TABLE horario_sucursal IS 'Horarios de atención por día de la semana de cada sucursal';

-- 5. EMPLEADO
CREATE TABLE empleado (
    id_empleado   NUMBER(10)   GENERATED ALWAYS AS IDENTITY,
    id_usuario    NUMBER(10)   NOT NULL,
    id_sucursal   NUMBER(5)    NOT NULL,
    puesto        VARCHAR2(30) NOT NULL,
    fecha_ingreso DATE         DEFAULT SYSDATE NOT NULL,
    activo        CHAR(1)      DEFAULT 'S' NOT NULL,
    CONSTRAINT pk_empleado PRIMARY KEY (id_empleado),
    CONSTRAINT uq_empleado_usuario UNIQUE (id_usuario),
    CONSTRAINT fk_empleado_usuario FOREIGN KEY (id_usuario)
        REFERENCES usuario (id_usuario),
    CONSTRAINT fk_empleado_sucursal FOREIGN KEY (id_sucursal)
        REFERENCES sucursal (id_sucursal),
    CONSTRAINT chk_empleado_puesto CHECK (puesto IN ('MOSTRADOR', 'MECANICO', 'GERENTE', 'ADMINISTRADOR')),
    CONSTRAINT chk_empleado_activo CHECK (activo IN ('S', 'N'))
);

CREATE INDEX ix_empleado_sucursal ON empleado (id_sucursal);
COMMENT ON TABLE empleado IS 'Personal operativo y administrativo asignado a una sucursal';

-- 6. TIPO_BICICLETA
CREATE TABLE tipo_bicicleta (
    id_tipo_bicicleta   NUMBER(5)     GENERATED ALWAYS AS IDENTITY,
    nombre_tipo         VARCHAR2(30)  NOT NULL,
    descripcion         VARCHAR2(250) NOT NULL,
    uso_sugerido        VARCHAR2(150),
    edad_estatura_rec   VARCHAR2(100),
    es_electrica        CHAR(1)       DEFAULT 'N' NOT NULL,
    CONSTRAINT pk_tipo_bicicleta PRIMARY KEY (id_tipo_bicicleta),
    CONSTRAINT uq_tipo_bici_nombre UNIQUE (nombre_tipo),
    CONSTRAINT chk_tipo_elec CHECK (es_electrica IN ('S', 'N'))
);

COMMENT ON TABLE tipo_bicicleta IS 'Catálogo de categorías de bicicletas (Urbana, Montaña, Ruta, Eléctrica, Tándem, Infantil)';

-- 7. TARIFA
CREATE TABLE tarifa (
    id_tarifa             NUMBER(10)   GENERATED ALWAYS AS IDENTITY,
    id_tipo_bicicleta     NUMBER(5)    NOT NULL,
    precio_hora           NUMBER(8,2)  NOT NULL,
    precio_dia            NUMBER(8,2)  NOT NULL,
    deposito_garantia     NUMBER(8,2)  NOT NULL,
    fecha_inicio_vigencia DATE         DEFAULT TRUNC(SYSDATE) NOT NULL,
    fecha_fin_vigencia    DATE,
    CONSTRAINT pk_tarifa PRIMARY KEY (id_tarifa),
    CONSTRAINT fk_tarifa_tipo_bici FOREIGN KEY (id_tipo_bicicleta)
        REFERENCES tipo_bicicleta (id_tipo_bicicleta),
    CONSTRAINT chk_tarifa_precios CHECK (precio_hora > 0 AND precio_dia > precio_hora),
    CONSTRAINT chk_tarifa_deposito CHECK (deposito_garantia >= 0),
    CONSTRAINT chk_tarifa_vigencia CHECK (fecha_fin_vigencia IS NULL OR fecha_fin_vigencia > fecha_inicio_vigencia)
);

CREATE INDEX ix_tarifa_tipo ON tarifa (id_tipo_bicicleta);
COMMENT ON TABLE tarifa IS 'Historial y vigencia de tarifas por hora, día y depósito en garantía';

-- 8. TEMPORADA
CREATE TABLE temporada (
    id_temporada          NUMBER(5)    GENERATED ALWAYS AS IDENTITY,
    nombre_temporada      VARCHAR2(60) NOT NULL,
    porcentaje_incremento NUMBER(5,2)  NOT NULL,
    fecha_inicio          DATE         NOT NULL,
    fecha_fin             DATE         NOT NULL,
    CONSTRAINT pk_temporada PRIMARY KEY (id_temporada),
    CONSTRAINT chk_temporada_pct CHECK (porcentaje_incremento BETWEEN 0 AND 200),
    CONSTRAINT chk_temporada_fechas CHECK (fecha_fin >= fecha_inicio)
);

COMMENT ON TABLE temporada IS 'Temporadas altas con incremento porcentual sobre la tarifa vigente';

-- 9. ESTADO_BICICLETA
CREATE TABLE estado_bicicleta (
    id_estado       NUMBER(3)     GENERATED ALWAYS AS IDENTITY,
    nombre_estado   VARCHAR2(30)  NOT NULL,
    descripcion     VARCHAR2(150),
    permite_reserva CHAR(1)       DEFAULT 'N' NOT NULL,
    CONSTRAINT pk_estado_bicicleta PRIMARY KEY (id_estado),
    CONSTRAINT uq_estado_nombre UNIQUE (nombre_estado),
    CONSTRAINT chk_estado_reserva CHECK (permite_reserva IN ('S', 'N'))
);

COMMENT ON TABLE estado_bicicleta IS 'Catálogo maestro de estados operativos de una bicicleta';

-- 10. BICICLETA
CREATE TABLE bicicleta (
    id_bicicleta       NUMBER(10)    GENERATED ALWAYS AS IDENTITY,
    codigo_inventario  VARCHAR2(15)  NOT NULL,
    numero_serie       VARCHAR2(50)  NOT NULL,
    id_tipo_bicicleta  NUMBER(5)     NOT NULL,
    id_sucursal_actual NUMBER(5)     NOT NULL,
    id_estado          NUMBER(3)     NOT NULL,
    marca              VARCHAR2(40)  NOT NULL,
    modelo             VARCHAR2(40)  NOT NULL,
    rodada             VARCHAR2(10)  NOT NULL,
    talla_cuadro       VARCHAR2(10)  NOT NULL,
    color              VARCHAR2(25)  NOT NULL,
    anio               NUMBER(4)     NOT NULL,
    fecha_adquisicion  DATE          NOT NULL,
    costo_adquisicion  NUMBER(10,2)  NOT NULL,
    autonomia_km       NUMBER(5),
    capacidad_bateria  VARCHAR2(30),
    url_fotografia     VARCHAR2(255),
    CONSTRAINT pk_bicicleta PRIMARY KEY (id_bicicleta),
    CONSTRAINT uq_bici_codigo UNIQUE (codigo_inventario),
    CONSTRAINT uq_bici_serie UNIQUE (numero_serie),
    CONSTRAINT fk_bici_tipo FOREIGN KEY (id_tipo_bicicleta)
        REFERENCES tipo_bicicleta (id_tipo_bicicleta),
    CONSTRAINT fk_bici_sucursal FOREIGN KEY (id_sucursal_actual)
        REFERENCES sucursal (id_sucursal),
    CONSTRAINT fk_bici_estado FOREIGN KEY (id_estado)
        REFERENCES estado_bicicleta (id_estado),
    CONSTRAINT chk_bici_codigo CHECK (REGEXP_LIKE(codigo_inventario, '^[A-Z]{3}-[0-9]{3}$')),
    CONSTRAINT chk_bici_costo CHECK (costo_adquisicion > 0)
);

CREATE INDEX ix_bici_tipo ON bicicleta (id_tipo_bicicleta);
CREATE INDEX ix_bici_sucursal ON bicicleta (id_sucursal_actual);
CREATE INDEX ix_bici_estado ON bicicleta (id_estado);
COMMENT ON TABLE bicicleta IS 'Inventario individualizado de bicicletas de la flota';

-- 11. HISTORIAL_ESTADO_BICICLETA
CREATE TABLE historial_estado_bicicleta (
    id_historial            NUMBER(12)    GENERATED ALWAYS AS IDENTITY,
    id_bicicleta            NUMBER(10)    NOT NULL,
    id_estado_anterior      NUMBER(3),
    id_estado_nuevo         NUMBER(3)     NOT NULL,
    fecha_cambio            TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL,
    id_empleado_responsable NUMBER(10),
    justificacion           VARCHAR2(250),
    CONSTRAINT pk_historial_estado PRIMARY KEY (id_historial),
    CONSTRAINT fk_hist_bici FOREIGN KEY (id_bicicleta)
        REFERENCES bicicleta (id_bicicleta),
    CONSTRAINT fk_hist_est_ant FOREIGN KEY (id_estado_anterior)
        REFERENCES estado_bicicleta (id_estado),
    CONSTRAINT fk_hist_est_nue FOREIGN KEY (id_estado_nuevo)
        REFERENCES estado_bicicleta (id_estado),
    CONSTRAINT fk_hist_empleado FOREIGN KEY (id_empleado_responsable)
        REFERENCES empleado (id_empleado)
);

CREATE INDEX ix_hist_bici ON historial_estado_bicicleta (id_bicicleta);
CREATE INDEX ix_hist_fecha ON historial_estado_bicicleta (fecha_cambio);
COMMENT ON TABLE historial_estado_bicicleta IS 'Bitácora de cambios de estado de cada bicicleta';

-- 12. RESERVA
CREATE TABLE reserva (
    id_reserva              NUMBER(10)   GENERATED ALWAYS AS IDENTITY,
    folio                   VARCHAR2(20) NOT NULL,
    id_cliente              NUMBER(10)   NOT NULL,
    id_sucursal_origen      NUMBER(5)    NOT NULL,
    id_sucursal_destino     NUMBER(5)    NOT NULL,
    id_temporada            NUMBER(5),
    fecha_reserva           TIMESTAMP    DEFAULT SYSTIMESTAMP NOT NULL,
    fecha_inicio_programada TIMESTAMP    NOT NULL,
    fecha_fin_programada    TIMESTAMP    NOT NULL,
    fecha_entrega_real      TIMESTAMP,
    fecha_devolucion_real   TIMESTAMP,
    monto_subtotal          NUMBER(10,2) DEFAULT 0 NOT NULL,
    monto_incremento_temp   NUMBER(10,2) DEFAULT 0 NOT NULL,
    monto_total_estimado    NUMBER(10,2) DEFAULT 0 NOT NULL,
    estado_reserva          VARCHAR2(20) DEFAULT 'PENDIENTE_PAGO' NOT NULL,
    CONSTRAINT pk_reserva PRIMARY KEY (id_reserva),
    CONSTRAINT uq_reserva_folio UNIQUE (folio),
    CONSTRAINT fk_reserva_cliente FOREIGN KEY (id_cliente)
        REFERENCES usuario (id_usuario),
    CONSTRAINT fk_reserva_suc_orig FOREIGN KEY (id_sucursal_origen)
        REFERENCES sucursal (id_sucursal),
    CONSTRAINT fk_reserva_suc_dest FOREIGN KEY (id_sucursal_destino)
        REFERENCES sucursal (id_sucursal),
    CONSTRAINT fk_reserva_temporada FOREIGN KEY (id_temporada)
        REFERENCES temporada (id_temporada),
    CONSTRAINT chk_reserva_fechas CHECK (fecha_fin_programada > fecha_inicio_programada),
    CONSTRAINT chk_reserva_montos CHECK (monto_subtotal >= 0 AND monto_incremento_temp >= 0 AND monto_total_estimado >= 0),
    CONSTRAINT chk_reserva_estado CHECK (estado_reserva IN ('PENDIENTE_PAGO', 'CONFIRMADA', 'EN_CURSO', 'FINALIZADA', 'CANCELADA', 'NO_PRESENTADA'))
);

CREATE INDEX ix_reserva_cliente ON reserva (id_cliente);
CREATE INDEX ix_reserva_suc_orig ON reserva (id_sucursal_origen);
CREATE INDEX ix_reserva_suc_dest ON reserva (id_sucursal_destino);
CREATE INDEX ix_reserva_fechas ON reserva (fecha_inicio_programada, fecha_fin_programada);
CREATE INDEX ix_reserva_estado ON reserva (estado_reserva);
COMMENT ON TABLE reserva IS 'Reservas de alquiler realizadas por los clientes';

-- 13. DETALLE_RESERVA
CREATE TABLE detalle_reserva (
    id_reserva           NUMBER(10)  NOT NULL,
    id_bicicleta         NUMBER(10)  NOT NULL,
    precio_hora_aplicado NUMBER(8,2) NOT NULL,
    precio_dia_aplicado  NUMBER(8,2) NOT NULL,
    deposito_aplicado    NUMBER(8,2) NOT NULL,
    subtotal_bicicleta   NUMBER(10,2) NOT NULL,
    CONSTRAINT pk_detalle_reserva PRIMARY KEY (id_reserva, id_bicicleta),
    CONSTRAINT fk_detres_reserva FOREIGN KEY (id_reserva)
        REFERENCES reserva (id_reserva) ON DELETE CASCADE,
    CONSTRAINT fk_detres_bici FOREIGN KEY (id_bicicleta)
        REFERENCES bicicleta (id_bicicleta),
    CONSTRAINT chk_detres_precios CHECK (precio_hora_aplicado > 0 AND precio_dia_aplicado > 0 AND deposito_aplicado >= 0 AND subtotal_bicicleta >= 0)
);

CREATE INDEX ix_detres_bici ON detalle_reserva (id_bicicleta);
COMMENT ON TABLE detalle_reserva IS 'Bicicletas incluidas en cada reserva con precios congelados (RN-17)';

-- 14. PAGO
CREATE TABLE pago (
    id_pago     NUMBER(10)   GENERATED ALWAYS AS IDENTITY,
    id_reserva  NUMBER(10)   NOT NULL,
    monto       NUMBER(10,2) NOT NULL,
    fecha_pago  TIMESTAMP    DEFAULT SYSTIMESTAMP NOT NULL,
    metodo_pago VARCHAR2(20) NOT NULL,
    concepto    VARCHAR2(30) NOT NULL,
    referencia  VARCHAR2(50),
    CONSTRAINT pk_pago PRIMARY KEY (id_pago),
    CONSTRAINT fk_pago_reserva FOREIGN KEY (id_reserva)
        REFERENCES reserva (id_reserva),
    CONSTRAINT chk_pago_monto CHECK (monto > 0),
    CONSTRAINT chk_pago_metodo CHECK (metodo_pago IN ('EFECTIVO', 'TARJETA', 'TRANSFERENCIA')),
    CONSTRAINT chk_pago_concepto CHECK (concepto IN (
        'ANTICIPO', 'SALDO_RENTA', 'DEPOSITO', 'DEVOLUCION_DEPOSITO',
        'RECARGO_RETRASO', 'CARGO_DANO', 'PENALIZACION_CANCELACION', 'REEMBOLSO_ANTICIPO'
    ))
);

CREATE INDEX ix_pago_reserva ON pago (id_reserva);
CREATE INDEX ix_pago_fecha ON pago (fecha_pago);
COMMENT ON TABLE pago IS 'Movimientos financieros simulados asociados a una reserva';

-- 15. PUNTO_INSPECCION
CREATE TABLE punto_inspeccion (
    id_punto     NUMBER(5)     GENERATED ALWAYS AS IDENTITY,
    nombre_punto VARCHAR2(60)  NOT NULL,
    descripcion  VARCHAR2(200) NOT NULL,
    aplica_a     VARCHAR2(30)  DEFAULT 'TODAS' NOT NULL,
    es_critico   CHAR(1)       DEFAULT 'S' NOT NULL,
    CONSTRAINT pk_punto_inspeccion PRIMARY KEY (id_punto),
    CONSTRAINT uq_punto_nombre UNIQUE (nombre_punto),
    CONSTRAINT chk_punto_aplica CHECK (aplica_a IN ('TODAS', 'CON_CAMBIOS', 'ELECTRICA')),
    CONSTRAINT chk_punto_critico CHECK (es_critico IN ('S', 'N'))
);

COMMENT ON TABLE punto_inspeccion IS 'Catálogo de puntos de revisión física de bicicletas (Anexo C)';

-- 16. REVISION
CREATE TABLE revision (
    id_revision             NUMBER(10)    GENERATED ALWAYS AS IDENTITY,
    id_reserva              NUMBER(10),
    id_bicicleta            NUMBER(10)    NOT NULL,
    id_empleado             NUMBER(10)    NOT NULL,
    tipo_revision           VARCHAR2(15)  NOT NULL,
    fecha_revision          TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL,
    porcentaje_bateria      NUMBER(3),
    resultado_global        VARCHAR2(20)  NOT NULL,
    observaciones_generales VARCHAR2(300),
    CONSTRAINT pk_revision PRIMARY KEY (id_revision),
    CONSTRAINT fk_rev_reserva FOREIGN KEY (id_reserva)
        REFERENCES reserva (id_reserva),
    CONSTRAINT fk_rev_bici FOREIGN KEY (id_bicicleta)
        REFERENCES bicicleta (id_bicicleta),
    CONSTRAINT fk_rev_empleado FOREIGN KEY (id_empleado)
        REFERENCES empleado (id_empleado),
    CONSTRAINT chk_rev_tipo CHECK (tipo_revision IN ('ENTREGA', 'DEVOLUCION', 'PERIODICA')),
    CONSTRAINT chk_rev_bateria CHECK (porcentaje_bateria IS NULL OR porcentaje_bateria BETWEEN 0 AND 100),
    CONSTRAINT chk_rev_resultado CHECK (resultado_global IN ('APROBADA', 'CON_AJUSTES', 'FALLA'))
);

CREATE INDEX ix_rev_reserva ON revision (id_reserva);
CREATE INDEX ix_rev_bici ON revision (id_bicicleta);
CREATE INDEX ix_rev_fecha ON revision (fecha_revision);
COMMENT ON TABLE revision IS 'Revisiones de entrega, devolución y periódicas (cada 15 días)';

-- 17. DETALLE_REVISION
CREATE TABLE detalle_revision (
    id_revision       NUMBER(10)    NOT NULL,
    id_punto          NUMBER(5)     NOT NULL,
    estado_evaluacion VARCHAR2(20)  NOT NULL,
    observacion       VARCHAR2(200),
    CONSTRAINT pk_detalle_revision PRIMARY KEY (id_revision, id_punto),
    CONSTRAINT fk_detrev_revision FOREIGN KEY (id_revision)
        REFERENCES revision (id_revision) ON DELETE CASCADE,
    CONSTRAINT fk_detrev_punto FOREIGN KEY (id_punto)
        REFERENCES punto_inspeccion (id_punto),
    CONSTRAINT chk_detrev_estado CHECK (estado_evaluacion IN ('CORRECTO', 'REQUIERE_AJUSTE', 'FALLA'))
);

CREATE INDEX ix_detrev_punto ON detalle_revision (id_punto);
COMMENT ON TABLE detalle_revision IS 'Resultado individual de cada punto inspeccionado';

-- 18. MANTENIMIENTO
CREATE TABLE mantenimiento (
    id_mantenimiento     NUMBER(10)    GENERATED ALWAYS AS IDENTITY,
    id_bicicleta         NUMBER(10)    NOT NULL,
    id_revision_origen   NUMBER(10),
    id_empleado_mecanico NUMBER(10)    NOT NULL,
    tipo_mantenimiento   VARCHAR2(20)  NOT NULL,
    fecha_inicio         DATE          DEFAULT TRUNC(SYSDATE) NOT NULL,
    fecha_fin            DATE,
    descripcion_trabajo  VARCHAR2(500) NOT NULL,
    refacciones          VARCHAR2(300),
    costo_total          NUMBER(8,2)   DEFAULT 0 NOT NULL,
    estado_orden         VARCHAR2(20)  DEFAULT 'EN_PROCESO' NOT NULL,
    CONSTRAINT pk_mantenimiento PRIMARY KEY (id_mantenimiento),
    CONSTRAINT fk_mant_bici FOREIGN KEY (id_bicicleta)
        REFERENCES bicicleta (id_bicicleta),
    CONSTRAINT fk_mant_revision FOREIGN KEY (id_revision_origen)
        REFERENCES revision (id_revision),
    CONSTRAINT fk_mant_mecanico FOREIGN KEY (id_empleado_mecanico)
        REFERENCES empleado (id_empleado),
    CONSTRAINT chk_mant_tipo CHECK (tipo_mantenimiento IN ('PREVENTIVO', 'CORRECTIVO')),
    CONSTRAINT chk_mant_fechas CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
    CONSTRAINT chk_mant_costo CHECK (costo_total >= 0),
    CONSTRAINT chk_mant_estado CHECK (estado_orden IN ('EN_PROCESO', 'FINALIZADO', 'IRREPARABLE'))
);

CREATE INDEX ix_mant_bici ON mantenimiento (id_bicicleta);
CREATE INDEX ix_mant_mecanico ON mantenimiento (id_empleado_mecanico);
COMMENT ON TABLE mantenimiento IS 'Órdenes de taller y mantenimiento preventivo/correctivo';