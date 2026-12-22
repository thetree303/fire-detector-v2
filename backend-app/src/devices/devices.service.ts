import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { extractReturningRows } from '../common/utils/pg-returning.util.js';
import { IncidentStatus } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import { MqttService } from '../mqtt/mqtt.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';
import type { CreateDeviceDto } from './dto/create-device.dto.js';
import type { ListDevicesQueryDto } from './dto/list-devices-query.dto.js';
import type { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
import type { UpdateDeviceDto } from './dto/update-device.dto.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

const STALE_THRESHOLD_MS = 15_000;

interface LatestReadingRow {
  device_id: string;
  recorded_at: Date;
  flame: number;
  gas: number;
  temperature: number | null;
  humidity: number | null;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
  manual_alarm: boolean;
}

@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(DeviceConfig) private readonly configsRepo: Repository<DeviceConfig>,
    @InjectRepository(Incident) private readonly incidentsRepo: Repository<Incident>,
    @Inject(forwardRef(() => MqttService)) private readonly mqttService: MqttService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** HÀM 1: Trả trạng thái tổng quan hệ thống (thiết bị, telemetry mới nhất, sự cố đang mở) cho PWA poll 3s */
  async getSystemStatus() {
    const [devices, latestRows, openIncidents] = await Promise.all([
      this.devicesRepo.find({ order: { deviceId: 'ASC' } }),
      this.dataSource.query(
        `SELECT DISTINCT ON (device_id)
                device_id, recorded_at, flame, gas, temperature, humidity,
                system_state, pump_on, alarm_on, mq_warmup, pump_limit, manual_alarm
           FROM sensor_readings
          ORDER BY device_id, recorded_at DESC`,
      ) as Promise<LatestReadingRow[]>,
      this.incidentsRepo.find({
        where: { status: IncidentStatus.OPEN },
        order: { startedAt: 'DESC' },
      }),
    ]);

    const latestByDevice = new Map(latestRows.map((row) => [row.device_id, row]));
    const nowMs = Date.now();

    return {
      devices: devices.map((d) => {
        const latest = latestByDevice.get(d.deviceId);
        const recordedAt = latest ? new Date(latest.recorded_at) : null;
        const stale =
          d.status === DeviceStatus.OFFLINE ||
          !recordedAt ||
          nowMs - recordedAt.getTime() > STALE_THRESHOLD_MS;

        return {
          device_id: d.deviceId,
          device_type: d.deviceType,
          device_name: d.deviceName,
          zone_code: d.zoneCode,
          status: d.status,
          last_seen_at: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
          latest_reading: latest
            ? {
                recorded_at: recordedAt!.toISOString(),
                flame: latest.flame,
                gas: latest.gas,
                temperature: latest.temperature,
                humidity: latest.humidity,
                system_state: latest.system_state,
                pump_on: latest.pump_on,
                alarm_on: latest.alarm_on,
                mq_warmup: latest.mq_warmup,
                pump_limit: latest.pump_limit,
                manual_alarm: Boolean(latest.manual_alarm),
                stale,
              }
            : null,
        };
      }),
      open_incidents: openIncidents.map((inc) => ({
        incident_id: Number(inc.incidentId),
        device_id: inc.deviceId,
        incident_type: inc.incidentType,
        severity: inc.severity,
        status: inc.status,
        trigger_source: inc.triggerSource,
        peak_flame: inc.peakFlame,
        peak_gas: inc.peakGas,
        pump_activated: inc.pumpActivated,
        started_at: inc.startedAt.toISOString(),
        closed_at: inc.closedAt ? inc.closedAt.toISOString() : null,
      })),
    };
  }

  /** HÀM 2: Lấy cấu hình ngưỡng cảm biến & thời gian bơm của một thiết bị */
  async getDeviceConfig(deviceId: string) {
    const cfg = await this.configsRepo.findOneBy({ deviceId });
    if (!cfg) {
      throw new NotFoundException({
        code: 'CONFIG_NOT_FOUND',
        message: `Config for device "${deviceId}" not found`,
      });
    }

    return {
      device_id: cfg.deviceId,
      flame_trigger_level: cfg.flameTriggerLevel,
      gas_threshold: cfg.gasThreshold,
      confirm_cycles_n: cfg.confirmCyclesN,
      max_pump_duration_sec: cfg.maxPumpDurationSec,
      pump_hold_sec: cfg.pumpHoldSec,
      updated_at: cfg.updatedAt.toISOString(),
    };
  }

  /** HÀM 3: Cập nhật cấu hình ngưỡng vào DB và publish retained MQTT xuống ESP32 */
  async updateDeviceConfig(deviceId: string, dto: UpdateDeviceConfigDto) {
    const existing = await this.configsRepo.findOneBy({ deviceId });
    if (!existing) {
      throw new NotFoundException({
        code: 'CONFIG_NOT_FOUND',
        message: `Config for device "${deviceId}" not found`,
      });
    }

    const updatedAt = new Date();
    await this.configsRepo.update(
      { deviceId },
      {
        flameTriggerLevel: dto.flame_trigger_level,
        gasThreshold: dto.gas_threshold,
        confirmCyclesN: dto.confirm_cycles_n,
        maxPumpDurationSec: dto.max_pump_duration_sec,
        pumpHoldSec: dto.pump_hold_sec,
        updatedAt,
      },
    );

    const configFields = {
      flame_trigger_level: dto.flame_trigger_level,
      gas_threshold: dto.gas_threshold,
      confirm_cycles_n: dto.confirm_cycles_n,
      max_pump_duration_sec: dto.max_pump_duration_sec,
      pump_hold_sec: dto.pump_hold_sec,
    };

    const mqttPayload = JSON.stringify({ v: 1, ...configFields });
    let mqttPublished = false;

    if (this.mqttService.isConnected()) {
      try {
        await this.mqttService.publish(`fire/${deviceId}/config`, mqttPayload, {
          qos: 1,
          retain: true,
        });
        mqttPublished = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Config saved to DB but MQTT retained publish failed: ${msg}`);
      }
    }

    return {
      device_id: deviceId,
      ...configFields,
      updated_at: updatedAt.toISOString(),
      mqtt_published: mqttPublished,
    };
  }

  /** HÀM 4: Liệt kê danh sách thiết bị đã đăng ký có lọc & phân trang (dành cho ADMIN) */
  async listDevices(query: ListDevicesQueryDto = {}) {
    const page = query.page ?? 1;
    const pageSize = query.page_size ?? 15;

    const qb = this.devicesRepo.createQueryBuilder('d');
    const search = query.search?.trim();
    if (search) {
      qb.andWhere('(d.deviceId ILIKE :q OR d.deviceName ILIKE :q OR d.zoneCode ILIKE :q)', {
        q: `%${search}%`,
      });
    }
    if (query.device_type) {
      qb.andWhere('d.deviceType = :deviceType', { deviceType: query.device_type });
    }
    if (query.status) {
      qb.andWhere('d.status = :status', { status: query.status });
    }

    const [devices, total] = await qb
      .orderBy('d.deviceId', 'ASC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return {
      items: devices.map((d) => ({
        device_id: d.deviceId,
        device_type: d.deviceType,
        device_name: d.deviceName,
        zone_code: d.zoneCode,
        status: d.status,
        last_seen_at: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
        created_at: d.createdAt.toISOString(),
      })),
      total,
      page,
      page_size: pageSize,
    };
  }

  /** HÀM 5: Đăng ký thiết bị mới (tự tạo device_configs nếu là CONTROLLER, sinh api_token nếu là CAMERA) */
  async createDevice(dto: CreateDeviceDto) {
    const deviceId = dto.device_id.trim();
    const deviceName = dto.device_name.trim();
    const zoneCode = dto.zone_code.trim();

    let plainApiToken: string | undefined;
    let apiTokenHash: string | null = null;
    if (dto.device_type === DeviceType.CAMERA) {
      plainApiToken = randomBytes(32).toString('hex');
      apiTokenHash = createHash('sha256').update(plainApiToken).digest('hex');
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(Device).insert({
          deviceId,
          deviceType: dto.device_type,
          deviceName,
          zoneCode,
          status: DeviceStatus.OFFLINE,
          lastSeenAt: null,
          apiTokenHash,
        });

        if (dto.device_type === DeviceType.CONTROLLER) {
          await manager.getRepository(DeviceConfig).insert({
            deviceId,
            flameTriggerLevel: 2500,
            gasThreshold: 2200,
            confirmCyclesN: 5,
            maxPumpDurationSec: 60,
            pumpHoldSec: 5,
          });
        }
      });
    } catch (err) {
      const pgCode =
        err instanceof QueryFailedError
          ? (err.driverError as { code?: string } | undefined)?.code
          : undefined;
      if (pgCode === '23505') {
        throw new ConflictException({
          code: 'DEVICE_EXISTS',
          message: `Device "${deviceId}" already exists`,
        });
      }
      throw err;
    }

    return {
      device_id: deviceId,
      device_type: dto.device_type,
      device_name: deviceName,
      zone_code: zoneCode,
      status: DeviceStatus.OFFLINE,
      ...(plainApiToken ? { api_token: plainApiToken } : {}),
    };
  }

  /** HÀM 6: Cập nhật tên hiển thị và mã khu vực của thiết bị (chỉ ADMIN, không đổi device_type) */
  async updateDevice(deviceId: string, dto: UpdateDeviceDto) {
    const existing = await this.devicesRepo.findOneBy({ deviceId });
    if (!existing) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: `Device "${deviceId}" not found`,
      });
    }

    const updates: Partial<Pick<Device, 'deviceName' | 'zoneCode'>> = {};
    if (dto.device_name !== undefined) {
      const name = dto.device_name.trim();
      if (!name) {
        throw new BadRequestException({
          code: 'INVALID_INPUT',
          message: 'device_name must not be blank',
        });
      }
      updates.deviceName = name;
    }
    if (dto.zone_code !== undefined) {
      const zone = dto.zone_code.trim();
      if (!zone) {
        throw new BadRequestException({
          code: 'INVALID_INPUT',
          message: 'zone_code must not be blank',
        });
      }
      updates.zoneCode = zone;
    }

    if (Object.keys(updates).length > 0) {
      await this.devicesRepo.update({ deviceId }, updates);
    }

    return {
      device_id: existing.deviceId,
      device_type: existing.deviceType,
      device_name: updates.deviceName ?? existing.deviceName,
      zone_code: updates.zoneCode ?? existing.zoneCode,
      status: existing.status,
      last_seen_at: existing.lastSeenAt ? existing.lastSeenAt.toISOString() : null,
      created_at: existing.createdAt.toISOString(),
    };
  }

  /** HÀM 7: Xóa thiết bị theo device_id */
  async deleteDevice(deviceId: string): Promise<void> {
    const result = await this.devicesRepo.delete({ deviceId });
    if (!result.affected) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: `Device "${deviceId}" not found`,
      });
    }
  }

  /** JOB ĐỊNH KỲ (mỗi 30 giây): Đánh dấu OFFLINE cho thiết bị im lặng quá 90 giây và báo FCM tới ADMIN */
  @Interval(30_000)
  async sweepOfflineDevices(): Promise<number> {
    const raw: unknown = await this.dataSource.query(
      `UPDATE devices
          SET status = 'OFFLINE'
        WHERE status = 'ONLINE'
          AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '90 seconds')
       RETURNING device_id, device_name`,
    );
    const rows = extractReturningRows<{ device_id: string; device_name: string }>(raw);

    for (const row of rows) {
      this.logger.warn(`Device "${row.device_id}" timed out (>90s silent) -> OFFLINE`);
      void this.notificationsService.sendDeviceOfflineAlert(row.device_id, row.device_name);
    }
    return rows.length;
  }
}
