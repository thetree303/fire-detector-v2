import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { extractReturningRows } from '../common/utils/pg-returning.util.js';
import { DeviceCommand } from '../devices/device-command.entity.js';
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
import {
  type IncidentPushPayload,
  type NotificationKind,
  NotificationsService,
} from '../notifications/notifications.service.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { SensorReading } from '../sensor-readings/sensor-reading.entity.js';
import {
  type CmdAckPayload,
  type EventPayload,
  type StatusPayload,
  type TelemetryPayload,
  parseCmdAckPayload,
  parseEventPayload,
  parseFireTopic,
  parseStatusPayload,
  parseTelemetryPayload,
} from './interfaces/mqtt-payloads.interface.js';

interface EventPushDispatch {
  kind: NotificationKind;
  info: IncidentPushPayload;
}

@Injectable()
export class MqttIngestService {
  private readonly logger = new Logger(MqttIngestService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(SensorReading) private readonly readingsRepo: Repository<SensorReading>,
    @InjectRepository(DeviceCommand) private readonly commandsRepo: Repository<DeviceCommand>,
    private readonly notificationsService: NotificationsService,
  ) {}

  async handleMessage(topic: string, rawPayload: string, retain = false): Promise<void> {
    const parsedTopic = parseFireTopic(topic);
    if (!parsedTopic) return;

    const { deviceId, kind } = parsedTopic;

    const deviceExists = await this.devicesRepo.existsBy({ deviceId });
    if (!deviceExists) {
      this.logger.warn(`Ignoring MQTT "${kind}" from unregistered device "${deviceId}"`);
      return;
    }

    if (kind === 'telemetry') {
      const payload = parseTelemetryPayload(rawPayload);
      if (!payload) {
        this.logger.warn(`Malformed telemetry payload from "${deviceId}": ${rawPayload}`);
        return;
      }
      await this.ingestTelemetry(deviceId, payload);
    } else if (kind === 'event') {
      const payload = parseEventPayload(rawPayload);
      if (!payload) {
        this.logger.warn(`Malformed event payload from "${deviceId}": ${rawPayload}`);
        return;
      }
      await this.ingestEvent(deviceId, payload);
    } else if (kind === 'status') {
      const payload = parseStatusPayload(rawPayload);
      if (!payload) {
        this.logger.warn(`Malformed status payload from "${deviceId}": ${rawPayload}`);
        return;
      }
      await this.ingestStatus(deviceId, payload, retain);
    } else if (kind === 'cmd/ack') {
      const payload = parseCmdAckPayload(rawPayload);
      if (!payload) {
        this.logger.warn(`Malformed cmd/ack payload from "${deviceId}": ${rawPayload}`);
        return;
      }
      await this.ingestCmdAck(deviceId, payload);
    }
  }

  async ingestTelemetry(deviceId: string, payload: TelemetryPayload): Promise<void> {
    const now = new Date();
    await this.readingsRepo.insert({
      deviceId,
      recordedAt: now,
      flame: payload.flame,
      gas: payload.gas,
      temperature: payload.temperature,
      humidity: payload.humidity,
      systemState: payload.system_state,
      pumpOn: payload.pump_on,
      alarmOn: payload.alarm_on,
      mqWarmup: payload.mq_warmup,
      pumpLimit: payload.pump_limit,
      manualAlarm: payload.manual_alarm,
    });

    await this.devicesRepo.update(
      { deviceId },
      { status: DeviceStatus.ONLINE, lastSeenAt: now },
    );

    if (payload.system_state === SystemState.NORMAL) {
      // Tự động đóng sự cố OPEN còn treo nếu bị rớt gói event NORMAL hoặc ESP32 vừa khởi động lại (brown-out)
      const rawClosed: unknown = await this.dataSource.query(
        `UPDATE incidents
            SET status = 'CLOSED',
                closed_at = $2,
                peak_flame = GREATEST(peak_flame, $3),
                peak_gas = GREATEST(peak_gas, $4),
                pump_activated = (pump_activated OR $5)
          WHERE device_id = $1 AND status = 'OPEN'
       RETURNING incident_id, peak_flame, peak_gas, trigger_source`,
        [deviceId, now, payload.flame, payload.gas, payload.pump_on],
      );
      const closedRows = extractReturningRows<{
        incident_id: string;
        peak_flame: number;
        peak_gas: number;
        trigger_source: IncidentTriggerSource;
      }>(rawClosed);

      if (closedRows.length > 0) {
        const closed = closedRows[0];
        const device = await this.devicesRepo.findOneBy({ deviceId });
        this.logger.warn(
          `Auto-closed stale OPEN incident #${closed.incident_id} for "${deviceId}" from NORMAL telemetry`,
        );
        void this.notificationsService.sendIncidentAlert('INCIDENT_CLOSED', {
          incidentId: String(closed.incident_id),
          deviceId,
          deviceName: device?.deviceName ?? deviceId,
          peakFlame: closed.peak_flame,
          peakGas: closed.peak_gas,
          triggerSource: closed.trigger_source,
        });
      }
      return;
    }

    await this.dataSource.query(
      `UPDATE incidents
         SET peak_flame = GREATEST(peak_flame, $2),
             peak_gas = GREATEST(peak_gas, $3),
             pump_activated = (pump_activated OR $4)
       WHERE device_id = $1 AND status = 'OPEN'`,
      [deviceId, payload.flame, payload.gas, payload.pump_on],
    );
  }

  async ingestEvent(deviceId: string, payload: EventPayload): Promise<void> {
    const now = new Date();

    const dispatch = await this.dataSource.transaction<EventPushDispatch | null>(async (manager) => {
      const devices = manager.getRepository(Device);
      const incidents = manager.getRepository(Incident);

      await devices.update({ deviceId }, { status: DeviceStatus.ONLINE, lastSeenAt: now });
      const device = await devices.findOneBy({ deviceId });
      const deviceName = device?.deviceName ?? deviceId;

      const openIncident = await incidents.findOneBy({
        deviceId,
        status: IncidentStatus.OPEN,
      });

      if (payload.system_state === SystemState.NORMAL) {
        if (!openIncident) return null;
        const peakFlame = Math.max(openIncident.peakFlame, payload.flame);
        const peakGas = Math.max(openIncident.peakGas, payload.gas);
        await incidents.update(
          { incidentId: openIncident.incidentId },
          {
            status: IncidentStatus.CLOSED,
            closedAt: now,
            peakFlame,
            peakGas,
            pumpActivated: openIncident.pumpActivated || payload.pump_on,
          },
        );
        this.logger.log(`Closed incident #${openIncident.incidentId} for "${deviceId}" (NORMAL)`);
        return {
          kind: 'INCIDENT_CLOSED',
          info: {
            incidentId: openIncident.incidentId,
            deviceId,
            deviceName,
            peakFlame,
            peakGas,
            triggerSource: openIncident.triggerSource,
          },
        };
      }

      const incomingSeverity =
        payload.system_state === SystemState.WARNING
          ? IncidentSeverity.WARNING
          : IncidentSeverity.ALARM;

      const incomingType =
        payload.system_state === SystemState.ALARM_FIRE
          ? IncidentType.FIRE
          : IncidentType.GAS_LEAK;

      if (!openIncident) {
        try {
          const inserted = await incidents.insert({
            deviceId,
            incidentType: incomingType,
            severity: incomingSeverity,
            status: IncidentStatus.OPEN,
            triggerSource: payload.trigger_source,
            peakFlame: payload.flame,
            peakGas: payload.gas,
            pumpActivated: payload.pump_on,
            startedAt: now,
            closedAt: null,
          });
          const incidentId = String(inserted.identifiers[0]?.incidentId ?? '');
          this.logger.log(
            `Opened incident #${incidentId} for "${deviceId}" (${incomingType}/${incomingSeverity}/${payload.trigger_source})`,
          );
          return {
            kind: this.stateToNotificationKind(payload.system_state),
            info: {
              incidentId,
              deviceId,
              deviceName,
              peakFlame: payload.flame,
              peakGas: payload.gas,
              triggerSource: payload.trigger_source,
            },
          };
        } catch (err) {
          if (
            err instanceof QueryFailedError &&
            (err.driverError as { code?: string } | undefined)?.code === '23505'
          ) {
            const concurrent = await incidents.findOneBy({
              deviceId,
              status: IncidentStatus.OPEN,
            });
            if (concurrent) {
              return this.escalateOpenIncident(
                incidents,
                concurrent,
                incomingType,
                incomingSeverity,
                payload,
                deviceName,
              );
            }
            return null;
          }
          throw err;
        }
      }

      return this.escalateOpenIncident(
        incidents,
        openIncident,
        incomingType,
        incomingSeverity,
        payload,
        deviceName,
      );
    });

    // Dispatch FCM outside the DB transaction so external HTTP never holds DB locks
    if (dispatch) {
      void this.notificationsService.sendIncidentAlert(dispatch.kind, dispatch.info);
    }
  }

  async ingestStatus(deviceId: string, payload: StatusPayload, retain: boolean): Promise<void> {
    if (payload.online) {
      if (retain) {
        this.logger.debug(`Skipped retained online:true status replay for "${deviceId}"`);
        return;
      }
      await this.devicesRepo.update(
        { deviceId },
        { status: DeviceStatus.ONLINE, lastSeenAt: new Date() },
      );
    } else {
      const existing = await this.devicesRepo.findOneBy({ deviceId });
      await this.devicesRepo.update({ deviceId }, { status: DeviceStatus.OFFLINE });
      this.logger.warn(`Device "${deviceId}" reported OFFLINE (retain=${String(retain)})`);
      if (existing && existing.status === DeviceStatus.ONLINE) {
        void this.notificationsService.sendDeviceOfflineAlert(deviceId, existing.deviceName);
      }
    }
  }

  async ingestCmdAck(deviceId: string, payload: CmdAckPayload): Promise<void> {
    const nextStatus =
      payload.result === 'EXECUTED' ? CommandStatus.EXECUTED : CommandStatus.REJECTED;
    const result = await this.commandsRepo.update(
      { commandId: String(payload.command_id), deviceId },
      {
        status: nextStatus,
        rejectReason: payload.result === 'REJECTED' ? payload.reject_reason : null,
        ackedAt: new Date(),
      },
    );
    if (!result.affected) {
      this.logger.warn(
        `Received cmd/ack for unknown command #${payload.command_id} on "${deviceId}"`,
      );
    } else {
      this.logger.log(
        `Command #${payload.command_id} on "${deviceId}" -> ${nextStatus}${payload.reject_reason ? ` (${payload.reject_reason})` : ''}`,
      );
    }
  }

  private stateToNotificationKind(state: SystemState): NotificationKind {
    if (state === SystemState.ALARM_FIRE) return 'INCIDENT_ALARM_FIRE';
    if (state === SystemState.ALARM_GAS) return 'INCIDENT_ALARM_GAS';
    return 'INCIDENT_WARNING';
  }

  private async escalateOpenIncident(
    incidents: Repository<Incident>,
    existing: Incident,
    incomingType: IncidentType,
    incomingSeverity: IncidentSeverity,
    payload: EventPayload,
    deviceName: string,
  ): Promise<EventPushDispatch | null> {
    const nextType =
      existing.incidentType === IncidentType.FIRE || incomingType === IncidentType.FIRE
        ? IncidentType.FIRE
        : IncidentType.GAS_LEAK;
    const nextSeverity =
      existing.severity === IncidentSeverity.ALARM || incomingSeverity === IncidentSeverity.ALARM
        ? IncidentSeverity.ALARM
        : IncidentSeverity.WARNING;
    const nextTriggerSource =
      existing.triggerSource === IncidentTriggerSource.MANUAL_BUTTON ||
      payload.trigger_source === IncidentTriggerSource.MANUAL_BUTTON
        ? IncidentTriggerSource.MANUAL_BUTTON
        : IncidentTriggerSource.SENSOR;
    const peakFlame = Math.max(existing.peakFlame, payload.flame);
    const peakGas = Math.max(existing.peakGas, payload.gas);

    await incidents.update(
      { incidentId: existing.incidentId },
      {
        incidentType: nextType,
        severity: nextSeverity,
        triggerSource: nextTriggerSource,
        peakFlame,
        peakGas,
        pumpActivated: existing.pumpActivated || payload.pump_on,
      },
    );

    // Send push only on meaningful escalation (WARNING -> ALARM_* or GAS_LEAK -> FIRE)
    const escalatedToAlarm =
      existing.severity === IncidentSeverity.WARNING && nextSeverity === IncidentSeverity.ALARM;
    const escalatedToFire =
      existing.incidentType === IncidentType.GAS_LEAK && nextType === IncidentType.FIRE;

    if (escalatedToAlarm || escalatedToFire) {
      return {
        kind: this.stateToNotificationKind(payload.system_state),
        info: {
          incidentId: existing.incidentId,
          deviceId: existing.deviceId,
          deviceName,
          peakFlame,
          peakGas,
          triggerSource: nextTriggerSource,
        },
      };
    }
    return null;
  }
}
