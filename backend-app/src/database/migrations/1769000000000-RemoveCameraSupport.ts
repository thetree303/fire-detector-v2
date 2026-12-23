import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveCameraSupport1769000000000 implements MigrationInterface {
  name = 'RemoveCameraSupport1769000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM devices WHERE device_type = 'CAMERA';

      ALTER TABLE devices
        DROP CONSTRAINT IF EXISTS devices_device_type_check;

      ALTER TABLE devices
        ADD CONSTRAINT devices_device_type_check
        CHECK (device_type IN ('CONTROLLER'));

      ALTER TABLE devices
        DROP COLUMN IF EXISTS api_token_hash;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE devices
        ADD COLUMN IF NOT EXISTS api_token_hash CHAR(64) NULL;

      ALTER TABLE devices
        DROP CONSTRAINT IF EXISTS devices_device_type_check;

      ALTER TABLE devices
        ADD CONSTRAINT devices_device_type_check
        CHECK (device_type IN ('CONTROLLER', 'CAMERA'));
    `);
  }
}
