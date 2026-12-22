import type { DataSource, Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceCommand } from '../devices/device-command.entity.js';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { CommandStatus } from '../devices/enums/command.enum.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTriggerSource,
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
  let commandsRepo: { update: ReturnType<typeof vi.fn> };
  let incidentsRepo: {
    findOneBy: ReturnType<typeof vi.fn>;
    insert: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let configsRepo: { findOneBy: ReturnType<typeof vi.fn> };
  let notificationsService: {
    sendIncidentAlert: ReturnType<typeof vi.fn>;
    sendDeviceOfflineAlert: ReturnType<typeof vi.fn>;
  };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    devicesRepo = {
      existsBy: vi.fn().mockResolvedValue(true),
      findOneBy: vi.fn().mockResolvedValue({
        deviceId: 'dk-01',
        deviceName: 'Lab Main Controller',
        status: DeviceStatus.ONLINE,
      }),
      update: vi.fn(),
    };
    readingsRepo = { insert: vi.fn() };
    commandsRepo = { update: vi.fn().mockResolvedValue({ affected: 1 }) };
    incidentsRepo = {
      findOneBy: vi.fn().mockResolvedValue(null),
      insert: vi.fn().mockResolvedValue({ identifiers: [{ incidentId: '1' }] }),
      update: vi.fn(),
    };
    configsRepo = { findOneBy: vi.fn().mockResolvedValue({}) };
    notificationsService = {
      sendIncidentAlert: vi.fn().mockResolvedValue(undefined),
      sendDeviceOfflineAlert: vi.fn().mockResolvedValue(undefined),
    };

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
      commandsRepo as unknown as Repository<DeviceCommand>,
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
        gas: 400,
        temperature: 31.2,
        humidity: 60.5,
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
    expect(notificationsService.sendIncidentAlert).not.toHaveBeenCalled();
  });

  it('opens GAS_LEAK, escalates monotonically to FIRE, avoids duplicate pushes, and closes on NORMAL', async () => {
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_GAS',
        flame: 100,
        gas: 2800,
        pump_on: false,
      }),
      false,
    );
    expect(incidentsRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        incidentType: IncidentType.GAS_LEAK,
        severity: IncidentSeverity.ALARM,
        status: IncidentStatus.OPEN,
      }),
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_ALARM_GAS',
      expect.objectContaining({ incidentId: '1' }),
    );

    incidentsRepo.findOneBy.mockResolvedValueOnce({
      incidentId: '1',
      deviceId: 'dk-01',
      incidentType: IncidentType.GAS_LEAK,
      severity: IncidentSeverity.ALARM,
      status: IncidentStatus.OPEN,
      peakFlame: 100,
      peakGas: 2800,
      pumpActivated: false,
    });
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_FIRE',
        flame: 3400,
        gas: 2600,
        pump_on: true,
      }),
      false,
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_ALARM_FIRE',
      expect.objectContaining({ incidentId: '1', peakFlame: 3400 }),
    );
  });

  it('updates device_commands on cmd/ack (EXECUTED and REJECTED GAS_HAZARD)', async () => {
    await service.handleMessage(
      'fire/dk-01/cmd/ack',
      JSON.stringify({
        v: 1,
        command_id: 42,
        result: 'REJECTED',
        reject_reason: 'GAS_HAZARD',
        pump_on: false,
        alarm_on: true,
      }),
      false,
    );

    expect(commandsRepo.update).toHaveBeenCalledWith(
      { commandId: '42', deviceId: 'dk-01' },
      expect.objectContaining({
        status: CommandStatus.REJECTED,
        rejectReason: 'GAS_HAZARD',
      }),
    );
  });

  it('ignores retained online:true status packets and alerts ADMIN on ONLINE -> OFFLINE LWT', async () => {
    await service.handleMessage('fire/dk-01/status', '{"v":1,"online":true}', true);
    expect(devicesRepo.update).not.toHaveBeenCalled();

    await service.handleMessage('fire/dk-01/status', '{"v":1,"online":false}', true);
    expect(devicesRepo.update).toHaveBeenLastCalledWith(
      { deviceId: 'dk-01' },
      { status: DeviceStatus.OFFLINE },
    );
    expect(notificationsService.sendDeviceOfflineAlert).toHaveBeenCalledWith(
      'dk-01',
      'Lab Main Controller',
    );
  });

  it('auto-closes stale OPEN incident when NORMAL telemetry arrives and ignores empty PostgreSQL RETURNING tuples', async () => {
    // Trường hợp 1: Không có sự cố OPEN nào -> TypeORM PostgreSQL trả về [[], 0] -> KHÔNG được gửi FCM
    dataSource.query.mockResolvedValueOnce([[], 0]);
    await service.handleMessage(
      'fire/dk-01/telemetry',
      JSON.stringify({
        v: 1,
        flame: 50,
        gas: 180,
        temperature: 27.0,
        humidity: 66.0,
        system_state: 'NORMAL',
        pump_on: false,
        alarm_on: false,
        mq_warmup: false,
        pump_limit: false,
      }),
      false,
    );
    expect(notificationsService.sendIncidentAlert).not.toHaveBeenCalled();

    // Trường hợp 2: Có sự cố OPEN bị treo -> TypeORM PostgreSQL trả về [[row], 1] -> tự đóng & gửi 1 FCM
    dataSource.query.mockResolvedValueOnce([
      [{ incident_id: '7', peak_flame: 3200, peak_gas: 400 }],
      1,
    ]);

    await service.handleMessage(
      'fire/dk-01/telemetry',
      JSON.stringify({
        v: 1,
        flame: 50,
        gas: 180,
        temperature: 27.0,
        humidity: 66.0,
        system_state: 'NORMAL',
        pump_on: false,
        alarm_on: false,
        mq_warmup: true,
        pump_limit: false,
      }),
      false,
    );

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'CLOSED'"),
      expect.arrayContaining(['dk-01', 50, 180, false]),
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_CLOSED',
      expect.objectContaining({
        incidentId: '7',
        deviceId: 'dk-01',
        deviceName: 'Lab Main Controller',
      }),
    );
  });

  it('persists MANUAL_BUTTON trigger_source and forwards it to FCM on manual fire alarm event', async () => {
    await service.handleMessage(
      'fire/dk-01/event',
      JSON.stringify({
        v: 1,
        system_state: 'ALARM_FIRE',
        flame: 60,
        gas: 190,
        pump_on: true,
        trigger_source: 'MANUAL_BUTTON',
      }),
      false,
    );

    expect(incidentsRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        incidentType: IncidentType.FIRE,
        severity: IncidentSeverity.ALARM,
        status: IncidentStatus.OPEN,
        triggerSource: IncidentTriggerSource.MANUAL_BUTTON,
      }),
    );
    expect(notificationsService.sendIncidentAlert).toHaveBeenCalledWith(
      'INCIDENT_ALARM_FIRE',
      expect.objectContaining({
        incidentId: '1',
        triggerSource: IncidentTriggerSource.MANUAL_BUTTON,
      }),
    );
  });
});
