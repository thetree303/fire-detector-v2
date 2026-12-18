import { DevicesService } from './devices.service.js';
import { CreateDeviceDto } from './dto/create-device.dto.js';
import { UpdateDeviceConfigDto } from './dto/update-device-config.dto.js';
export declare class DevicesController {
    private readonly devicesService;
    constructor(devicesService: DevicesService);
    getConfig(deviceId: string): Promise<{
        device_id: string;
        flame_trigger_level: number;
        smoke_threshold: number;
        gas_threshold: number;
        confirm_cycles_n: number;
        max_pump_duration_sec: number;
        pump_hold_sec: number;
        updated_at: string;
    }>;
    updateConfig(deviceId: string, dto: UpdateDeviceConfigDto): Promise<{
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
            device_type: import("./enums/device-type.enum.js").DeviceType;
            device_name: string;
            zone_code: string;
            status: import("./enums/device-status.enum.js").DeviceStatus;
            last_seen_at: string | null;
            created_at: string;
        }[];
    }>;
    createDevice(dto: CreateDeviceDto): Promise<{
        api_token?: string | undefined;
        device_id: string;
        device_type: import("./enums/device-type.enum.js").DeviceType;
        device_name: string;
        zone_code: string;
        status: import("./enums/device-status.enum.js").DeviceStatus;
    }>;
    deleteDevice(deviceId: string): Promise<void>;
}
