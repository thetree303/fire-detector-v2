import { DevicesService } from './devices.service.js';
export declare class StatusController {
    private readonly devicesService;
    constructor(devicesService: DevicesService);
    getStatus(): Promise<{
        devices: {
            device_id: string;
            device_type: import("./enums/device-type.enum.js").DeviceType;
            device_name: string;
            zone_code: string;
            status: import("./enums/device-status.enum.js").DeviceStatus;
            last_seen_at: string | null;
            latest_reading: {
                recorded_at: string;
                flame: number;
                smoke: number;
                gas: number;
                system_state: import("../sensor-readings/enums/system-state.enum.js").SystemState;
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
            status: import("../incidents/enums/incident.enum.js").IncidentStatus;
            peak_flame: number;
            peak_smoke: number;
            peak_gas: number;
            pump_activated: boolean;
            started_at: string;
            closed_at: string | null;
        }[];
    }>;
}
