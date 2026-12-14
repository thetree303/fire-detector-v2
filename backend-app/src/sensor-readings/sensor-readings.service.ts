import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class SensorReadingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SensorReadingsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    if (process.env.DISABLE_TIMERS === 'true') return;
    this.timer = setInterval(() => {
      void this.cleanupOldReadings().catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(`Retention cleanup failed: ${msg}`);
      });
    }, ONE_DAY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async cleanupOldReadings(): Promise<number> {
    const result = (await this.dataSource.query(
      `DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days' RETURNING reading_id`,
    )) as unknown[];
    const deleted = Array.isArray(result) ? result.length : 0;
    if (deleted > 0) {
      this.logger.log(`Retention cleanup removed ${deleted} sensor_readings older than 30 days`);
    }
    return deleted;
  }
}
