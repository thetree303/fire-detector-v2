import { IsEnum, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { CommandType } from '../enums/command.enum.js';

export class IssueCommandDto {
  @IsEnum(CommandType, {
    message: 'command_type must be PUMP_ON, PUMP_OFF, or SILENCE_ALARM',
  })
  command_type!: CommandType;

  @ValidateIf((o: IssueCommandDto) => o.command_type === CommandType.PUMP_ON)
  @IsInt({ message: 'duration_sec must be an integer between 1 and 60' })
  @Min(1, { message: 'duration_sec must be between 1 and 60' })
  @Max(60, { message: 'duration_sec must be between 1 and 60' })
  duration_sec?: number;
}
