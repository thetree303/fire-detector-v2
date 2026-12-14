import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
} from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { SensorReading } from '../sensor-readings/sensor-reading.entity.js';
import {
  type EventPayload,
  type StatusPayload,
  type TelemetryPayload,
  parseEventPayload,
  parseFireTopic,
  parseStatusPayload,
  parseTelemetryPayload,
} from './interfaces/mqtt-payloads.interface.js';

@Injectable()
export class MqttIngestService {
  private readonly logger = new Logger(MqttIngestService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(SensorReading) private readonly readingsRepo: Repository<SensorReading>,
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
    }
  }

  async ingestTelemetry(deviceId: string, payload: TelemetryPayload): Promise<void> {
    const now = new Date();
    await this.readingsRepo.insert({
      deviceId,
      recordedAt: now,
      flame: payload.flame,
      smoke: payload.smoke,
      gas: payload.gas,
      systemState: payload.system_state,
      pumpOn: payload.pump_on,
      alarmOn: payload.alarm_on,
      mqWarmup: payload.mq_warmup,
      pumpLimit: payload.pump_limit,
    });

    await this.devicesRepo.update(
      { deviceId },
      { status: DeviceStatus.ONLINE, lastSeenAt: now },
    );

    await this.dataSource.query(
      `UPDATE incidents
         SET peak_flame = GREATEST(peak_flame, $2),
             peak_smoke = GREATEST(peak_smoke, $3),
             peak_gas = GREATEST(peak_gas, $4),
             pump_activated = (pump_activated OR $5)
       WHERE device_id = $1 AND status = 'OPEN'`,
      [deviceId, payload.flame, payload.smoke, payload.gas, payload.pump_on],
    );
  }

  async ingestEvent(deviceId: string, payload: EventPayload): Promise<void> {
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      const devices = manager.getRepository(Device);
      const configs = manager.getRepository(DeviceConfig);
      const incidents = manager.getRepository(Incident);

      await devices.update({ deviceId }, { status: DeviceStatus.ONLINE, lastSeenAt: now });

      const openIncident = await incidents.findOneBy({
        deviceId,
        status: IncidentStatus.OPEN,
      });

      if (payload.system_state === SystemState.NORMAL) {
        if (!openIncident) return;
        await incidents.update(
          { incidentId: openIncident.incidentId },
          {
            status: IncidentStatus.CLOSED,
            closedAt: now,
            peakFlame: Math.max(openIncident.peakFlame, payload.flame),
            peakSmoke: Math.max(openIncident.peakSmoke, payload.smoke),
            peakGas: Math.max(openIncident.peakGas, payload.gas),
            pumpActivated: openIncident.pumpActivated || payload.pump_on,
          },
        );
        this.logger.log(`Closed incident #${openIncident.incidentId} for "${deviceId}" (NORMAL)`);
        return;
      }

      const incomingSeverity =
        payload.system_state === SystemState.WARNING
          ? IncidentSeverity.WARNING
          : IncidentSeverity.ALARM;

      let incomingType = IncidentType.FIRE;
      if (payload.system_state === SystemState.ALARM_GAS) {
        incomingType = IncidentType.GAS_LEAK;
      } else if (payload.system_state === SystemState.WARNING) {
        const cfg = await configs.findOneBy({ deviceId });
        const smokeThresh = cfg?.smokeThreshold ?? 2000;
        incomingType = payload.smoke >= smokeThresh ? IncidentType.FIRE : IncidentType.GAS_LEAK;
      }

      if (!openIncident) {
        try {
          const inserted = await incidents.insert({
            deviceId,
            incidentType: incomingType,
            severity: incomingSeverity,
            status: IncidentStatus.OPEN,
            peakFlame: payload.flame,
            peakSmoke: payload.smoke,
            peakGas: payload.gas,
            pumpActivated: payload.pump_on,
            startedAt: now,
            closedAt: null,
          });
          const id = inserted.identifiers[0]?.incidentId;
          this.logger.log(
            `Opened incident #${String(id ?? '?')} for "${deviceId}" (${incomingType}/${incomingSeverity})`,
          );
          return;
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
              await this.escalateOpenIncident(
                incidents,
                concurrent,
                incomingType,
                incomingSeverity,
                payload,
              );
            }
            return;
          }
          throw err;
        }
      }

      await this.escalateOpenIncident(
        incidents,
        openIncident,
        incomingType,
        incomingSeverity,
        payload,
      );
    });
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
      await this.devicesRepo.update({ deviceId }, { status: DeviceStatus.OFFLINE });
      this.logger.warn(`Device "${deviceId}" reported OFFLINE (retain=${String(retain)})`);
    }
  }

  private async escalateOpenIncident(
    incidents: Repository<Incident>,
    existing: Incident,
    incomingType: IncidentType,
    incomingSeverity: IncidentSeverity,
    payload: EventPayload,
  ): Promise<void> {
    const nextType =
      existing.incidentType === IncidentType.FIRE || incomingType === IncidentType.FIRE
        ? IncidentType.FIRE
        : IncidentType.GAS_LEAK;
    const nextSeverity =
      existing.severity === IncidentSeverity.ALARM || incomingSeverity === IncidentSeverity.ALARM
        ? IncidentSeverity.ALARM
        : IncidentSeverity.WARNING;

    await incidents.update(
      { incidentId: existing.incidentId },
      {
        incidentType: nextType,
        severity: nextSeverity,
        peakFlame: Math.max(existing.peakFlame, payload.flame),
        peakSmoke: Math.max(existing.peakSmoke, payload.smoke),
        peakGas: Math.max(existing.peakGas, payload.gas),
        pumpActivated: existing.pumpActivated || payload.pump_on,
      },
    );
  }
}
