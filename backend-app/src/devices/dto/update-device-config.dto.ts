import { IsInt, Max, Min } from 'class-validator';

export class UpdateDeviceConfigDto {
  @IsInt()
  @Min(500)
  @Max(4000)
  flame_trigger_level!: number;

  @IsInt()
  @Min(300)
  @Max(4000)
  smoke_threshold!: number;

  @IsInt()
  @Min(300)
  @Max(4000)
  gas_threshold!: number;

  @IsInt()
  @Min(3)
  @Max(20)
  confirm_cycles_n!: number;

  @IsInt()
  @Min(5)
  @Max(300)
  max_pump_duration_sec!: number;

  @IsInt()
  @Min(0)
  @Max(60)
  pump_hold_sec!: number;
}
