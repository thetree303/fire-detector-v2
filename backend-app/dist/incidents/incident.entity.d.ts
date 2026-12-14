import { Device } from '../devices/device.entity.js';
import { IncidentSeverity, IncidentStatus, IncidentType } from './enums/incident.enum.js';
export declare class Incident {
    incidentId: string;
    deviceId: string;
    incidentType: IncidentType;
    severity: IncidentSeverity;
    status: IncidentStatus;
    peakFlame: number;
    peakSmoke: number;
    peakGas: number;
    pumpActivated: boolean;
    startedAt: Date;
    closedAt: Date | null;
    device: Device;
}
