import {
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { extractReturningRows } from '../common/utils/pg-returning.util.js';
import { Device } from '../devices/device.entity.js';
import type { GetReadingsQueryDto } from './dto/get-readings-query.dto.js';
import { SensorReading } from './sensor-reading.entity.js';

@Injectable()
export class SensorReadingsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SensorReadingsService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(SensorReading)
    private readonly readingsRepo: Repository<SensorReading>,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get<string>('DISABLE_TIMERS') === 'true') return;
    try {
      const days = this.getRetentionDays();
      const deleted = await this.cleanupOldReadings();
      if (deleted === 0) {
        this.logger.log(
          `Startup retention check complete (policy: ${days} day(s), 0 expired sensor_readings)`,
        );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `Startup sensor_readings retention cleanup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private getRetentionDays(): number {
    const raw = this.config.get<string>('READINGS_RETENTION_DAYS', '30');
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    this.logger.warn(
      `Invalid READINGS_RETENTION_DAYS="${raw}", falling back to 30 days`,
    );
    return 30;
  }

  /** HÀM 1: Truy vấn chuỗi dữ liệu cảm biến của thiết bị (sắp xếp tăng dần theo thời gian để vẽ biểu đồ) */
  async getDeviceReadings(deviceId: string, query: GetReadingsQueryDto) {
    const exists = await this.devicesRepo.existsBy({ deviceId });
    if (!exists) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: `Device "${deviceId}" not found`,
      });
    }

    const limit = query.limit ?? 120;
    const qb = this.readingsRepo
      .createQueryBuilder('r')
      .where('r.device_id = :deviceId', { deviceId });

    if (query.from) {
      qb.andWhere('r.recorded_at >= :fromDate', {
        fromDate: new Date(query.from),
      });
    }
    if (query.to) {
      qb.andWhere('r.recorded_at <= :toDate', { toDate: new Date(query.to) });
    }

    // Lấy `limit` điểm mới nhất rồi đảo ngược để trục thời gian trên biểu đồ đi từ trái sang phải
    const rows = await qb
      .orderBy('r.recorded_at', 'DESC')
      .take(limit)
      .getMany();
    rows.reverse();

    return {
      device_id: deviceId,
      points: rows.map((r) => ({
        reading_id: Number(r.readingId),
        recorded_at: r.recordedAt.toISOString(),
        flame: r.flame,
        gas: r.gas,
        temperature: r.temperature,
        humidity: r.humidity,
        system_state: r.systemState,
        pump_on: r.pumpOn,
        alarm_on: r.alarmOn,
        mq_warmup: r.mqWarmup,
        pump_limit: r.pumpLimit,
        manual_alarm: r.manualAlarm,
      })),
    };
  }

  /** JOB ĐỊNH KỲ (3h sáng mỗi ngày & khi khởi động): Xóa dữ liệu sensor_readings cũ hơn READINGS_RETENTION_DAYS */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupOldReadings(): Promise<number> {
    const days = this.getRetentionDays();
    const raw: unknown = await this.dataSource.query(
      `DELETE FROM sensor_readings WHERE recorded_at < NOW() - ($1 * INTERVAL '1 day') RETURNING reading_id`,
      [days],
    );
    const deleted = extractReturningRows<{ reading_id: string }>(raw).length;
    this.logger.debug(
      `Retention cleanup removed ${deleted} sensor_readings older than ${days} day(s)`,
    );
    return deleted;
  }
}
