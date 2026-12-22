import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CommandStatus, CommandType } from '../enums/command.enum.js';

export class ListCommandsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  device_id?: string;

  @IsOptional()
  @IsEnum(CommandType, { message: 'command_type must be PUMP_ON, PUMP_OFF, or SILENCE_ALARM' })
  command_type?: CommandType;

  @IsOptional()
  @IsEnum(CommandStatus, { message: 'status must be PENDING, EXECUTED, REJECTED, or TIMEOUT' })
  status?: CommandStatus;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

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
