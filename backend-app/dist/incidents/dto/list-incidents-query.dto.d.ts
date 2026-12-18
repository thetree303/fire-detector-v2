import { IncidentStatus, IncidentType } from '../enums/incident.enum.js';
export declare class ListIncidentsQueryDto {
    status?: IncidentStatus;
    incident_type?: IncidentType;
    page?: number;
    page_size?: number;
}
