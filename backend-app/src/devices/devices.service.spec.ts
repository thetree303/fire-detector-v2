import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { Incident } from '../incidents/incident.entity.js';
import type { MqttService } from '../mqtt/mqtt.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import type { DeviceConfig } from './device-config.entity.js';
import type { Device } from './device.entity.js';
import { DevicesService } from './devices.service.js';
import { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

describe('DevicesService', () => {
  it('computes latest_reading.stale dynamically based on ONLINE status and 15s freshness window', async () => {
    const now = new Date();
    const freshTime = new Date(now.getTime() - 5_000);
    const oldTime = new Date(now.getTime() - 25_000);

    const devicesRepo = {
      find: vi.fn().mockResolvedValue([
        {
          deviceId: 'dk-01',
          deviceType: DeviceType.CONTROLLER,
          deviceName: 'Zone 1 Fresh',
          zoneCode: 'zone-01',
          status: DeviceStatus.ONLINE,
          lastSeenAt: freshTime,
        },
        {
          deviceId: 'dk-02',
          deviceType: DeviceType.CONTROLLER,
          deviceName: 'Zone 2 Stale',
          zoneCode: 'zone-02',
          status: DeviceStatus.ONLINE,
          lastSeenAt: oldTime,
        },
      ]),
    };

    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          device_id: 'dk-01',
          recorded_at: freshTime,
          flame: 100,
          gas: 300,
          temperature: 28.5,
          humidity: 64.0,
          system_state: SystemState.NORMAL,
          pump_on: false,
          alarm_on: false,
          mq_warmup: false,
          pump_limit: false,
        },
        {
          device_id: 'dk-02',
          recorded_at: oldTime,
          flame: 120,
          gas: 310,
          temperature: null,
          humidity: null,
          system_state: SystemState.NORMAL,
          pump_on: false,
          alarm_on: false,
          mq_warmup: false,
          pump_limit: false,
        },
      ]),
    };

    const service = new DevicesService(
      dataSource as unknown as DataSource,
      devicesRepo as unknown as Repository<Device>,
      {} as Repository<DeviceConfig>,
      { find: vi.fn().mockResolvedValue([]) } as unknown as Repository<Incident>,
      { isConnected: vi.fn().mockReturnValue(true), publish: vi.fn() } as unknown as MqttService,
      { sendDeviceOfflineAlert: vi.fn() } as unknown as NotificationsService,
    );

    const status = await service.getSystemStatus();
    expect(status.devices[0].latest_reading?.stale).toBe(false);
    expect(status.devices[1].latest_reading?.stale).toBe(true);
  });

  it('validates safe bounds via DTO and publishes retained MQTT config on updateDeviceConfig', async () => {
    const invalidDto = plainToInstance(UpdateDeviceConfigDto, {
      flame_trigger_level: 100, // below min 500
      gas_threshold: 2200,
      confirm_cycles_n: 5,
      max_pump_duration_sec: 60,
      pump_hold_sec: 5,
    });
    const dtoErrors = await validate(invalidDto);
    expect(dtoErrors.length).toBeGreaterThan(0);

    const configsRepo = {
      findOneBy: vi.fn().mockResolvedValue({ deviceId: 'dk-01' }),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    const mqttService = {
      isConnected: vi.fn().mockReturnValue(true),
      publish: vi.fn().mockResolvedValue(undefined),
    };

    const service = new DevicesService(
      {} as DataSource,
      {} as Repository<Device>,
      configsRepo as unknown as Repository<DeviceConfig>,
      {} as Repository<Incident>,
      mqttService as unknown as MqttService,
      {} as NotificationsService,
    );

    const res = await service.updateDeviceConfig('dk-01', {
      flame_trigger_level: 2600,
      gas_threshold: 2300,
      confirm_cycles_n: 5,
      max_pump_duration_sec: 60,
      pump_hold_sec: 5,
    });

    expect(res.mqtt_published).toBe(true);
    expect(mqttService.publish).toHaveBeenCalledWith(
      'fire/dk-01/config',
      expect.stringContaining('"flame_trigger_level":2600'),
      { qos: 1, retain: true },
    );
  });

  it('updates device_name and zone_code without changing device_type', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const devicesRepo = {
      findOneBy: vi.fn().mockResolvedValue({
        deviceId: 'dk-01',
        deviceType: DeviceType.CONTROLLER,
        deviceName: 'Old Name',
        zoneCode: 'zone-01',
        status: DeviceStatus.ONLINE,
        lastSeenAt: null,
        createdAt,
      }),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };

    const service = new DevicesService(
      {} as DataSource,
      devicesRepo as unknown as Repository<Device>,
      {} as Repository<DeviceConfig>,
      {} as Repository<Incident>,
      {} as MqttService,
      {} as NotificationsService,
    );

    const updated = await service.updateDevice('dk-01', {
      device_name: '  Phòng Lab Tầng 2  ',
      zone_code: '  zone-02  ',
    });

    expect(devicesRepo.update).toHaveBeenCalledWith(
      { deviceId: 'dk-01' },
      { deviceName: 'Phòng Lab Tầng 2', zoneCode: 'zone-02' },
    );
    expect(updated.device_name).toBe('Phòng Lab Tầng 2');
    expect(updated.zone_code).toBe('zone-02');
    expect(updated.device_type).toBe(DeviceType.CONTROLLER);
  });

  it('lists paginated devices with search, device_type, and status filters', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const qb = {
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([
        [
          {
            deviceId: 'dk-02',
            deviceType: DeviceType.CONTROLLER,
            deviceName: 'Khu B',
            zoneCode: 'zone-02',
            status: DeviceStatus.ONLINE,
            lastSeenAt: null,
            createdAt,
          },
        ],
        11,
      ]),
    };

    const service = new DevicesService(
      {} as DataSource,
      { createQueryBuilder: vi.fn().mockReturnValue(qb) } as unknown as Repository<Device>,
      {} as Repository<DeviceConfig>,
      {} as Repository<Incident>,
      {} as MqttService,
      {} as NotificationsService,
    );

    const res = await service.listDevices({
      search: ' dk ',
      device_type: DeviceType.CONTROLLER,
      status: DeviceStatus.ONLINE,
      page: 2,
      page_size: 10,
    });

    expect(qb.andWhere).toHaveBeenCalledWith(
      '(d.deviceId ILIKE :q OR d.deviceName ILIKE :q OR d.zoneCode ILIKE :q)',
      { q: '%dk%' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('d.deviceType = :deviceType', {
      deviceType: DeviceType.CONTROLLER,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('d.status = :status', {
      status: DeviceStatus.ONLINE,
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(res.total).toBe(11);
    expect(res.page).toBe(2);
    expect(res.page_size).toBe(10);
    expect(res.items[0].device_id).toBe('dk-02');
  });
});
