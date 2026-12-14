import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1765000000000 implements MigrationInterface {
  name = 'InitialSchema1765000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS users (
        user_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        username VARCHAR(50) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(100) NOT NULL,
        role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS fcm_tokens (
        token_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        token VARCHAR(512) NOT NULL UNIQUE,
        device_label VARCHAR(100) NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS devices (
        device_id VARCHAR(50) PRIMARY KEY,
        device_type VARCHAR(20) NOT NULL CHECK (device_type IN ('CONTROLLER', 'CAMERA')),
        device_name VARCHAR(100) NOT NULL,
        zone_code VARCHAR(50) NOT NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE', 'OFFLINE')),
        last_seen_at TIMESTAMPTZ NULL,
        api_token_hash CHAR(64) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS device_configs (
        device_id VARCHAR(50) PRIMARY KEY REFERENCES devices(device_id) ON DELETE CASCADE,
        flame_trigger_level INT NOT NULL DEFAULT 2500 CHECK (flame_trigger_level BETWEEN 500 AND 4000),
        smoke_threshold INT NOT NULL DEFAULT 2000 CHECK (smoke_threshold BETWEEN 300 AND 4000),
        gas_threshold INT NOT NULL DEFAULT 2200 CHECK (gas_threshold BETWEEN 300 AND 4000),
        confirm_cycles_n INT NOT NULL DEFAULT 5 CHECK (confirm_cycles_n BETWEEN 3 AND 20),
        max_pump_duration_sec INT NOT NULL DEFAULT 60 CHECK (max_pump_duration_sec BETWEEN 5 AND 300),
        pump_hold_sec INT NOT NULL DEFAULT 5 CHECK (pump_hold_sec BETWEEN 0 AND 60),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS sensor_readings (
        reading_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        device_id VARCHAR(50) NOT NULL REFERENCES devices(device_id) ON DELETE CASCADE,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        flame INT NOT NULL CHECK (flame BETWEEN 0 AND 4095),
        smoke INT NOT NULL CHECK (smoke BETWEEN 0 AND 4095),
        gas INT NOT NULL CHECK (gas BETWEEN 0 AND 4095),
        system_state VARCHAR(20) NOT NULL CHECK (system_state IN ('NORMAL', 'WARNING', 'ALARM_GAS', 'ALARM_FIRE')),
        pump_on BOOLEAN NOT NULL,
        alarm_on BOOLEAN NOT NULL,
        mq_warmup BOOLEAN NOT NULL DEFAULT FALSE,
        pump_limit BOOLEAN NOT NULL DEFAULT FALSE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_readings_device_time
        ON sensor_readings (device_id, recorded_at DESC);
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS incidents (
        incident_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        device_id VARCHAR(50) NOT NULL REFERENCES devices(device_id) ON DELETE CASCADE,
        incident_type VARCHAR(20) NOT NULL CHECK (incident_type IN ('FIRE', 'GAS_LEAK')),
        severity VARCHAR(20) NOT NULL CHECK (severity IN ('WARNING', 'ALARM')),
        status VARCHAR(20) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
        peak_flame INT NOT NULL DEFAULT 0,
        peak_smoke INT NOT NULL DEFAULT 0,
        peak_gas INT NOT NULL DEFAULT 0,
        pump_activated BOOLEAN NOT NULL DEFAULT FALSE,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        closed_at TIMESTAMPTZ NULL
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_one_open_incident_per_device
        ON incidents (device_id)
        WHERE status = 'OPEN';
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS device_commands (
        command_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        device_id VARCHAR(50) NOT NULL REFERENCES devices(device_id) ON DELETE CASCADE,
        issued_by_user_id BIGINT NULL REFERENCES users(user_id) ON DELETE SET NULL,
        command_type VARCHAR(20) NOT NULL CHECK (command_type IN ('PUMP_ON', 'PUMP_OFF', 'SILENCE_ALARM')),
        duration_sec INT NULL CHECK (duration_sec IS NULL OR duration_sec BETWEEN 1 AND 60),
        status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'EXECUTED', 'REJECTED', 'TIMEOUT')),
        reject_reason VARCHAR(30) NULL,
        issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        acked_at TIMESTAMPTZ NULL
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_one_pending_cmd_per_device
        ON device_commands (device_id)
        WHERE status = 'PENDING';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS device_commands;`);
    await queryRunner.query(`DROP TABLE IF EXISTS incidents;`);
    await queryRunner.query(`DROP TABLE IF EXISTS sensor_readings;`);
    await queryRunner.query(`DROP TABLE IF EXISTS device_configs;`);
    await queryRunner.query(`DROP TABLE IF EXISTS devices;`);
    await queryRunner.query(`DROP TABLE IF EXISTS fcm_tokens;`);
    await queryRunner.query(`DROP TABLE IF EXISTS users;`);
  }
}
