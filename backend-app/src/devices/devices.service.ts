import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { IncidentStatus } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import type { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { Device } from './device.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';

const STALE_THRESHOLD_MS = 15_000;

interface LatestReadingRow {
  device_id: string;
  recorded_at: Date;
  flame: number;
  smoke: number;
  gas: number;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
}

@Injectable()
export class DevicesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(Incident) private readonly incidentsRepo: Repository<Incident>,
  ) {}

  async getSystemStatus() {
    const [devices, latestRows, openIncidents] = await Promise.all([
      this.devicesRepo.find({ order: { deviceId: 'ASC' } }),
      this.dataSource.query(
        `SELECT DISTINCT ON (device_id)
                device_id, recorded_at, flame, smoke, gas,
                system_state, pump_on, alarm_on, mq_warmup, pump_limit
           FROM sensor_readings
          ORDER BY device_id, recorded_at DESC`,
      ) as Promise<LatestReadingRow[]>,
      this.incidentsRepo.find({
        where: { status: IncidentStatus.OPEN },
        order: { startedAt: 'DESC' },
      }),
    ]);

    const latestByDevice = new Map<string, LatestReadingRow>();
    for (const row of latestRows) {
      latestByDevice.set(row.device_id, row);
    }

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
                smoke: latest.smoke,
                gas: latest.gas,
                system_state: latest.system_state,
                pump_on: latest.pump_on,
                alarm_on: latest.alarm_on,
                mq_warmup: latest.mq_warmup,
                pump_limit: latest.pump_limit,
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
        peak_flame: inc.peakFlame,
        peak_smoke: inc.peakSmoke,
        peak_gas: inc.peakGas,
        pump_activated: inc.pumpActivated,
        started_at: inc.startedAt.toISOString(),
        closed_at: inc.closedAt ? inc.closedAt.toISOString() : null,
      })),
    };
  }
}
