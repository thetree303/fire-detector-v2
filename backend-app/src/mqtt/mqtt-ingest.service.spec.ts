import type { DataSource, Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
} from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import type { SensorReading } from '../sensor-readings/sensor-reading.entity.js';
import { MqttIngestService } from './mqtt-ingest.service.js';

describe('MqttIngestService', () => {
  let service: MqttIngestService;
  let devicesRepo: {
    existsBy: ReturnType<typeof vi.fn>;
    findOneBy: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let readingsRepo: { insert: ReturnType<typeof vi.fn> };
  let incidentsRepo: {
    findOneBy: ReturnType<typeof vi.fn>;
    insert: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let configsRepo: { findOneBy: ReturnType<typeof vi.fn> };
  let notificationsService: { sendIncidentAlert: ReturnType<typeof vi.fn> };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    devicesRepo = {
      existsBy: vi.fn().mockResolvedValue(true),
      findOneBy: vi.fn().mockResolvedValue({ deviceId: 'dk-01', deviceName: 'Lab Main Controller' }),
      update: vi.fn(),
    };
    readingsRepo = { insert: vi.fn() };
    incidentsRepo = {
      findOneBy: vi.fn().mockResolvedValue(null),
      insert: vi.fn().mockResolvedValue({ identifiers: [{ incidentId: '1' }] }),
      update: vi.fn(),
    };
    configsRepo = { findOneBy: vi.fn().mockResolvedValue({ smokeThreshold: 2000 }) };
    notificationsService = { sendIncidentAlert: vi.fn().mockResolvedValue(undefined) };

    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === Device) return devicesRepo;
        if (entity === DeviceConfig) return configsRepo;
        if (entity === Incident) return incidentsRepo;
        throw new Error('Unexpected entity');
      },
    };

    dataSource = {
      query: vi.fn().mockResolvedValue([]),
      transaction: vi.fn(async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager)),
    };

    service = new MqttIngestService(
      dataSource as unknown as DataSource,
      devicesRepo as unknown as Repository<Device>,
      readingsRepo as unknown as Repository<SensorReading>,
      notificationsService as unknown as NotificationsService,
    );
  });

  it('ignores unregistered devices without writing to DB', async () => {
    devicesRepo.existsBy.mockResolvedValue(false);
    await service.handleMessage('fire/unknown-01/status', '{"v":1,"online":true}', false);
    expect(devicesRepo.update).not.toHaveBeenCalled();
  });

  it('ingests telemetry, marks device ONLINE, and updates open incident peaks', async () => {
    await service.handleMessage(
      'fire/dk-01/telemetry',
      JSON.stringify({
        v: 1,
        flame: 3100,
        smoke: 1900,
        gas: 400,
        system_state: 'ALARM_FIRE',
        pump_on: true,
        alarm_on: true,
        mq_warmup: false,
        pump_limit: false,
      }),
      false,
    );

    expect(readingsRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceId: 'dk-01',
        flame: 3100,
        systemState: SystemState.ALARM_FIRE,
        pumpOn: true,
      }),
    );
    expect(devicesRepo.update).toHaveBeenCalledWith(
      { deviceId: 'dk-01' },
      expect.objectContaining({ status: DeviceStatus.ONLINE }),
    );
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE incidents'),
      ['dk-01', 3100, 1900, 400, true],
    );
    expect(notificationsService.sendIncidentAlert).not.toHaveBeenCalled();
  });

  it('opens GAS_LEAK, escalates monotonically to FIRE, avoids duplicate pushes, and closes on NORMAL', async () => {
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_GAS',
        flame: 100,
        smoke: 400,
        gas: 2800,
        pump_on: false,
      }),
      false,
    );
    expect(incidentsRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceId: 'dk-01',
        incidentType: IncidentType.GAS_LEAK,
        severity: IncidentSeverity.ALARM,
        status: IncidentStatus.OPEN,
      }),
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_ALARM_GAS',
      expect.objectContaining({ incidentId: '1', deviceId: 'dk-01' }),
    );

    // Escalate GAS_LEAK -> FIRE triggers INCIDENT_ALARM_FIRE push
    incidentsRepo.findOneBy.mockResolvedValueOnce({
      incidentId: '1',
      deviceId: 'dk-01',
      incidentType: IncidentType.GAS_LEAK,
      severity: IncidentSeverity.ALARM,
      status: IncidentStatus.OPEN,
      peakFlame: 100,
      peakSmoke: 400,
      peakGas: 2800,
      pumpActivated: false,
    });
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_FIRE',
        flame: 3400,
        smoke: 1200,
        gas: 2600,
        pump_on: true,
      }),
      false,
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_ALARM_FIRE',
      expect.objectContaining({ incidentId: '1', peakFlame: 3400 }),
    );

    // Repeated ALARM_FIRE while already FIRE/ALARM sends zero extra pushes
    notificationsService.sendIncidentAlert.mockClear();
    incidentsRepo.findOneBy.mockResolvedValueOnce({
      incidentId: '1',
      deviceId: 'dk-01',
      incidentType: IncidentType.FIRE,
      severity: IncidentSeverity.ALARM,
      status: IncidentStatus.OPEN,
      peakFlame: 3400,
      peakSmoke: 1200,
      peakGas: 2800,
      pumpActivated: true,
    });
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_FIRE',
        flame: 3500,
        smoke: 1200,
        gas: 2600,
        pump_on: true,
      }),
      false,
    );
    expect(notificationsService.sendIncidentAlert).not.toHaveBeenCalled();

    // Close on NORMAL sends INCIDENT_CLOSED push
    incidentsRepo.findOneBy.mockResolvedValueOnce({
      incidentId: '1',
      deviceId: 'dk-01',
      incidentType: IncidentType.FIRE,
      severity: IncidentSeverity.ALARM,
      status: IncidentStatus.OPEN,
      peakFlame: 3500,
      peakSmoke: 1200,
      peakGas: 2800,
      pumpActivated: true,
    });
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'NORMAL',
        flame: 120,
        smoke: 300,
        gas: 300,
        pump_on: false,
      }),
      false,
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_CLOSED',
      expect.objectContaining({ incidentId: '1' }),
    );
  });

  it('ignores retained online:true status packets and updates OFFLINE on LWT', async () => {
    await service.handleMessage('fire/dk-01/status', '{"v":1,"online":true}', true);
    expect(devicesRepo.update).not.toHaveBeenCalled();

    await service.handleMessage('fire/dk-01/status', '{"v":1,"online":true}', false);
    expect(devicesRepo.update).toHaveBeenCalledWith(
      { deviceId: 'dk-01' },
      expect.objectContaining({ status: DeviceStatus.ONLINE }),
    );

    await service.handleMessage('fire/dk-01/status', '{"v":1,"online":false}', true);
    expect(devicesRepo.update).toHaveBeenLastCalledWith(
      { deviceId: 'dk-01' },
      { status: DeviceStatus.OFFLINE },
    );
  });
});
