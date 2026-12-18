import { DataSource, Repository } from 'typeorm';
import { IncidentStatus } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import { MqttService } from '../mqtt/mqtt.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';
import type { CreateDeviceDto } from './dto/create-device.dto.js';
import type { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';
export declare class DevicesService {
    private readonly dataSource;
    private readonly devicesRepo;
    private readonly configsRepo;
    private readonly incidentsRepo;
    private readonly mqttService;
    private readonly notificationsService;
    private readonly logger;
    constructor(dataSource: DataSource, devicesRepo: Repository<Device>, configsRepo: Repository<DeviceConfig>, incidentsRepo: Repository<Incident>, mqttService: MqttService, notificationsService: NotificationsService);
    getSystemStatus(): Promise<{
        devices: {
            device_id: string;
            device_type: DeviceType;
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
    getDeviceConfig(deviceId: string): Promise<{
        device_id: string;
        flame_trigger_level: number;
        smoke_threshold: number;
        gas_threshold: number;
        confirm_cycles_n: number;
        max_pump_duration_sec: number;
        pump_hold_sec: number;
        updated_at: string;
    }>;
    updateDeviceConfig(deviceId: string, dto: UpdateDeviceConfigDto): Promise<{
        updated_at: string;
        mqtt_published: boolean;
        flame_trigger_level: number;
        smoke_threshold: number;
        gas_threshold: number;
        confirm_cycles_n: number;
        max_pump_duration_sec: number;
        pump_hold_sec: number;
        device_id: string;
    }>;
    listDevices(): Promise<{
        items: {
            device_id: string;
            device_type: DeviceType;
            device_name: string;
            zone_code: string;
            status: DeviceStatus;
            last_seen_at: string | null;
            created_at: string;
        }[];
    }>;
    createDevice(dto: CreateDeviceDto): Promise<{
        api_token?: string | undefined;
        device_id: string;
        device_type: DeviceType;
        device_name: string;
        zone_code: string;
        status: DeviceStatus;
    }>;
    deleteDevice(deviceId: string): Promise<void>;
    sweepOfflineDevices(): Promise<number>;
}
