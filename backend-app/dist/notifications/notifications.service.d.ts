import { type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
export type NotificationKind = 'INCIDENT_WARNING' | 'INCIDENT_ALARM_FIRE' | 'INCIDENT_ALARM_GAS' | 'INCIDENT_CLOSED' | 'DEVICE_OFFLINE';
export interface IncidentPushPayload {
    incidentId: string;
    deviceId: string;
    deviceName: string;
    peakFlame: number;
    peakSmoke: number;
    peakGas: number;
}
export declare class NotificationsService implements OnModuleInit {
    private readonly config;
    private readonly dataSource;
    private readonly logger;
    private messaging;
    constructor(config: ConfigService, dataSource: DataSource);
    onModuleInit(): void;
    sendIncidentAlert(kind: NotificationKind, info: IncidentPushPayload): Promise<void>;
    sendDeviceOfflineAlert(deviceId: string, deviceName: string): Promise<void>;
    private buildIncidentCopy;
    private dispatchToActiveTokens;
}
