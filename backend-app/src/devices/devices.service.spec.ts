import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { Incident } from '../incidents/incident.entity.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import type { Device } from './device.entity.js';
import { DevicesService } from './devices.service.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

describe('DevicesService (GET /api/status)', () => {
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
          smoke: 500,
          gas: 300,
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
          smoke: 510,
          gas: 310,
          system_state: SystemState.NORMAL,
          pump_on: false,
          alarm_on: false,
          mq_warmup: false,
          pump_limit: false,
        },
      ]),
    };

    const incidentsRepo = { find: vi.fn().mockResolvedValue([]) };

    const service = new DevicesService(
      dataSource as unknown as DataSource,
      devicesRepo as unknown as Repository<Device>,
      incidentsRepo as unknown as Repository<Incident>,
    );

    const status = await service.getSystemStatus();
    expect(status.devices).toHaveLength(2);
    expect(status.devices[0].latest_reading?.stale).toBe(false);
    expect(status.devices[1].latest_reading?.stale).toBe(true);
    expect(status.open_incidents).toEqual([]);
  });
});
