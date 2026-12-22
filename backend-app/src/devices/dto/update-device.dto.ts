import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateDeviceDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'device_name must not be empty' })
  @MaxLength(100)
  device_name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'zone_code must not be empty' })
  @MaxLength(50)
  zone_code?: string;
}
