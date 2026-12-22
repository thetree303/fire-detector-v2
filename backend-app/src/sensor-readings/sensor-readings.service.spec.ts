import type { ConfigService } from '@nestjs/config';
import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { Device } from '../devices/device.entity.js';
import type { SensorReading } from './sensor-reading.entity.js';
import { SensorReadingsService } from './sensor-readings.service.js';

function createService(env: Record<string, string | undefined> = {}) {
  const config = {
    get: vi.fn((key: string, defaultValue?: string) => env[key] ?? defaultValue),
  };
  const dataSource = {
    query: vi.fn().mockResolvedValue([[], 0]),
  };
  const service = new SensorReadingsService(
    config as unknown as ConfigService,
    dataSource as unknown as DataSource,
    {} as Repository<SensorReading>,
    {} as Repository<Device>,
  );
  return { service, config, dataSource };
}

describe('SensorReadingsService', () => {
  it('uses configured READINGS_RETENTION_DAYS with parameterized SQL and unwraps TypeORM tuple', async () => {
    const { service, dataSource } = createService({ READINGS_RETENTION_DAYS: '7' });
    dataSource.query.mockResolvedValueOnce([[{ reading_id: '1' }, { reading_id: '2' }], 2]);

    const deleted = await service.cleanupOldReadings();

    expect(deleted).toBe(2);
    expect(dataSource.query).toHaveBeenCalledWith(
      `DELETE FROM sensor_readings WHERE recorded_at < NOW() - ($1 * INTERVAL '1 day') RETURNING reading_id`,
      [7],
    );
  });

  it.each([undefined, '0', '-5', 'abc'])(
    'falls back to 30 days when READINGS_RETENTION_DAYS=%s',
    async (value) => {
      const { service, dataSource } = createService(
        value === undefined ? {} : { READINGS_RETENTION_DAYS: value },
      );

      const deleted = await service.cleanupOldReadings();

      expect(deleted).toBe(0);
      expect(dataSource.query).toHaveBeenCalledWith(
        `DELETE FROM sensor_readings WHERE recorded_at < NOW() - ($1 * INTERVAL '1 day') RETURNING reading_id`,
        [30],
      );
    },
  );

  it('runs cleanupOldReadings on onApplicationBootstrap when DISABLE_TIMERS is not true', async () => {
    const { service, dataSource } = createService({ READINGS_RETENTION_DAYS: '3' });
    dataSource.query.mockResolvedValueOnce([[{ reading_id: '10' }], 1]);

    await service.onApplicationBootstrap();

    expect(dataSource.query).toHaveBeenCalledWith(
      `DELETE FROM sensor_readings WHERE recorded_at < NOW() - ($1 * INTERVAL '1 day') RETURNING reading_id`,
      [3],
    );
  });

  it('skips startup cleanup when DISABLE_TIMERS=true', async () => {
    const { service, dataSource } = createService({ DISABLE_TIMERS: 'true' });

    await service.onApplicationBootstrap();

    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('catches DB errors during onApplicationBootstrap without throwing', async () => {
    const { service, dataSource } = createService({ READINGS_RETENTION_DAYS: '7' });
    dataSource.query.mockRejectedValueOnce(new Error('DB temporarily unavailable'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
  });
});
