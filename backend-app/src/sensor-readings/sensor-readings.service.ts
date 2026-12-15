import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class SensorReadingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SensorReadingsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(SensorReading) private readonly readingsRepo: Repository<SensorReading>,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
  ) {}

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

  async getDeviceReadings(
    deviceId: string,
    query: { limit?: string; from?: string; to?: string },
  ) {
    const exists = await this.devicesRepo.existsBy({ deviceId });
    if (!exists) {
      throw new NotFoundException({
        error: { code: 'DEVICE_NOT_FOUND', message: `Device "${deviceId}" not found` },
      });
    }

    let limit = 120;
    if (query.limit !== undefined) {
      const parsed = Number(query.limit);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new BadRequestException({
          error: { code: 'INVALID_QUERY', message: 'limit must be a positive integer' },
        });
      }
      limit = Math.min(parsed, 500);
    }

    const qb = this.readingsRepo
      .createQueryBuilder('r')
      .where('r.device_id = :deviceId', { deviceId });

    if (query.from) {
      const fromDate = new Date(query.from);
      if (Number.isNaN(fromDate.getTime())) {
        throw new BadRequestException({
          error: { code: 'INVALID_QUERY', message: 'Invalid "from" ISO timestamp' },
        });
      }
      qb.andWhere('r.recorded_at >= :fromDate', { fromDate });
    }

    if (query.to) {
      const toDate = new Date(query.to);
      if (Number.isNaN(toDate.getTime())) {
        throw new BadRequestException({
          error: { code: 'INVALID_QUERY', message: 'Invalid "to" ISO timestamp' },
        });
      }
      qb.andWhere('r.recorded_at <= :toDate', { toDate });
    }

    // Fetch latest `limit` rows descending, then reverse to ascending chronological order for charts
    const rows = await qb.orderBy('r.recorded_at', 'DESC').take(limit).getMany();
    rows.reverse();

    return {
      device_id: deviceId,
      points: rows.map((r) => ({
        reading_id: Number(r.readingId),
        recorded_at: r.recordedAt.toISOString(),
        flame: r.flame,
        smoke: r.smoke,
        gas: r.gas,
        system_state: r.systemState,
        pump_on: r.pumpOn,
        alarm_on: r.alarmOn,
        mq_warmup: r.mqWarmup,
        pump_limit: r.pumpLimit,
      })),
    };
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
