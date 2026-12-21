import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ReplaceSmokeWithDht111766000000000 implements MigrationInterface {
  name = 'ReplaceSmokeWithDht111766000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE device_configs
        DROP COLUMN IF EXISTS smoke_threshold;

      ALTER TABLE sensor_readings
        DROP COLUMN IF EXISTS smoke,
        ADD COLUMN IF NOT EXISTS temperature REAL NULL,
        ADD COLUMN IF NOT EXISTS humidity REAL NULL;

      ALTER TABLE incidents
        DROP COLUMN IF EXISTS peak_smoke;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE device_configs
        ADD COLUMN IF NOT EXISTS smoke_threshold INT NOT NULL DEFAULT 2000
        CHECK (smoke_threshold BETWEEN 300 AND 4000);

      ALTER TABLE sensor_readings
        DROP COLUMN IF EXISTS temperature,
        DROP COLUMN IF EXISTS humidity,
        ADD COLUMN IF NOT EXISTS smoke INT NOT NULL DEFAULT 0
        CHECK (smoke BETWEEN 0 AND 4095);

      ALTER TABLE incidents
        ADD COLUMN IF NOT EXISTS peak_smoke INT NOT NULL DEFAULT 0;
    `);
  }
}
