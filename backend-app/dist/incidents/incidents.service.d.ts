import { Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { IncidentStatus, IncidentType } from './enums/incident.enum.js';
import { Incident } from './incident.entity.js';
export declare class IncidentsService {
    private readonly incidentsRepo;
    private readonly commandsRepo;
    constructor(incidentsRepo: Repository<Incident>, commandsRepo: Repository<DeviceCommand>);
    listIncidents(query: {
        status?: string;
        incident_type?: string;
        page?: string;
        page_size?: string;
    }): Promise<{
        items: {
            incident_id: number;
            device_id: string;
            incident_type: IncidentType;
            severity: import("./enums/incident.enum.js").IncidentSeverity;
            status: IncidentStatus;
            peak_flame: number;
            peak_smoke: number;
            peak_gas: number;
            pump_activated: boolean;
            started_at: string;
            closed_at: string | null;
        }[];
        total: number;
        page: number;
        page_size: number;
    }>;
    getIncidentDetail(rawId: string): Promise<{
        incident: {
            incident_id: number;
            device_id: string;
            incident_type: IncidentType;
            severity: import("./enums/incident.enum.js").IncidentSeverity;
            status: IncidentStatus;
            peak_flame: number;
            peak_smoke: number;
            peak_gas: number;
            pump_activated: boolean;
            started_at: string;
            closed_at: string | null;
        };
        commands: {
            command_id: number;
            device_id: string;
            issued_by_user_id: number | null;
            command_type: import("../devices/enums/command.enum.js").CommandType;
            duration_sec: number | null;
            status: import("../devices/enums/command.enum.js").CommandStatus;
            reject_reason: string | null;
            issued_at: string;
            acked_at: string | null;
        }[];
    }>;
    private serializeIncident;
}
