import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { IncidentStatus, IncidentType } from '../enums/incident.enum.js';

export class ListIncidentsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  device_id?: string;

  @IsOptional()
  @IsEnum(IncidentStatus, { message: 'status must be OPEN or CLOSED' })
  status?: IncidentStatus;

  @IsOptional()
  @IsEnum(IncidentType, { message: 'incident_type must be FIRE or GAS_LEAK' })
  incident_type?: IncidentType;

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
