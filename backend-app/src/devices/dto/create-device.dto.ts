import { IsEnum, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { DeviceType } from '../enums/device-type.enum.js';

export class CreateDeviceDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{2,50}$/, {
    message: 'device_id must be 2..50 chars (letters, digits, -, _)',
  })
  device_id!: string;

  @IsEnum(DeviceType, { message: 'device_type must be CONTROLLER or CAMERA' })
  device_type!: DeviceType;

  @IsString()
  @IsNotEmpty({ message: 'device_name is required' })
  @MaxLength(100)
  device_name!: string;

  @IsString()
  @IsNotEmpty({ message: 'zone_code is required' })
  @MaxLength(50)
  zone_code!: string;
}
