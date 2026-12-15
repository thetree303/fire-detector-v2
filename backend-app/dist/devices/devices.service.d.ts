import { DataSource, Repository } from 'typeorm';
import { IncidentStatus } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import type { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { Device } from './device.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';
export declare class DevicesService {
    private readonly dataSource;
    private readonly devicesRepo;
    private readonly incidentsRepo;
    constructor(dataSource: DataSource, devicesRepo: Repository<Device>, incidentsRepo: Repository<Incident>);
    getSystemStatus(): Promise<{
        devices: {
            device_id: string;
            device_type: import("./enums/device-type.enum.js").DeviceType;
            device_name: string;
            zone_code: string;
            status: DeviceStatus;
            last_seen_at: string | null;
            latest_reading: {
                recorded_at: string;
                flame: number;
                smoke: number;
                gas: number;
                system_state: SystemState;
                pump_on: boolean;
                alarm_on: boolean;
                mq_warmup: boolean;
                pump_limit: boolean;
                stale: boolean;
            } | null;
        }[];
        open_incidents: {
            incident_id: number;
            device_id: string;
            incident_type: import("../incidents/enums/incident.enum.js").IncidentType;
            severity: import("../incidents/enums/incident.enum.js").IncidentSeverity;
            status: IncidentStatus;
            peak_flame: number;
            peak_smoke: number;
            peak_gas: number;
            pump_activated: boolean;
            started_at: string;
            closed_at: string | null;
        }[];
    }>;
}
