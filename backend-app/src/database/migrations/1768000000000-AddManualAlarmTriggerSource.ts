import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddManualAlarmTriggerSource1768000000000 implements MigrationInterface {
  name = 'AddManualAlarmTriggerSource1768000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE incidents
        ADD COLUMN IF NOT EXISTS trigger_source VARCHAR(20) NOT NULL DEFAULT 'SENSOR'
        CHECK (trigger_source IN ('SENSOR', 'MANUAL_BUTTON'));

      ALTER TABLE sensor_readings
        ADD COLUMN IF NOT EXISTS manual_alarm BOOLEAN NOT NULL DEFAULT FALSE;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE incidents
        DROP COLUMN IF EXISTS trigger_source;

      ALTER TABLE sensor_readings
        DROP COLUMN IF EXISTS manual_alarm;
    `);
  }
}
