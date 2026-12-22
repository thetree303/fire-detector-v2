import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DeviceStatus } from '../enums/device-status.enum.js';
import { DeviceType } from '../enums/device-type.enum.js';

export class ListDevicesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(DeviceType, { message: 'device_type must be CONTROLLER or CAMERA' })
  device_type?: DeviceType;

  @IsOptional()
  @IsEnum(DeviceStatus, { message: 'status must be ONLINE or OFFLINE' })
  status?: DeviceStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page_size?: number;
}
