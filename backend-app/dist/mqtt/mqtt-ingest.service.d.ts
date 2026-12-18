import { DataSource, Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { Device } from '../devices/device.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SensorReading } from '../sensor-readings/sensor-reading.entity.js';
import { type CmdAckPayload, type EventPayload, type StatusPayload, type TelemetryPayload } from './interfaces/mqtt-payloads.interface.js';
export declare class MqttIngestService {
    private readonly dataSource;
    private readonly devicesRepo;
    private readonly readingsRepo;
    private readonly commandsRepo;
    private readonly notificationsService;
    private readonly logger;
    constructor(dataSource: DataSource, devicesRepo: Repository<Device>, readingsRepo: Repository<SensorReading>, commandsRepo: Repository<DeviceCommand>, notificationsService: NotificationsService);
    handleMessage(topic: string, rawPayload: string, retain?: boolean): Promise<void>;
    ingestTelemetry(deviceId: string, payload: TelemetryPayload): Promise<void>;
    ingestEvent(deviceId: string, payload: EventPayload): Promise<void>;
    ingestStatus(deviceId: string, payload: StatusPayload, retain: boolean): Promise<void>;
    ingestCmdAck(deviceId: string, payload: CmdAckPayload): Promise<void>;
    private stateToNotificationKind;
    private escalateOpenIncident;
}
