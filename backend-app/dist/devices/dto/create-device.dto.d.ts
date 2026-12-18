import { DeviceType } from '../enums/device-type.enum.js';
export declare class CreateDeviceDto {
    device_id: string;
    device_type: DeviceType;
    device_name: string;
    zone_code: string;
}
