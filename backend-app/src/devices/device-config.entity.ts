import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Device } from './device.entity.js';

@Entity({ name: 'device_configs' })
export class DeviceConfig {
  @PrimaryColumn({ type: 'varchar', length: 50, name: 'device_id' })
  deviceId: string;

  @Column({ type: 'int', name: 'flame_trigger_level', default: 2500 })
  flameTriggerLevel: number;

  @Column({ type: 'int', name: 'smoke_threshold', default: 2000 })
  smokeThreshold: number;

  @Column({ type: 'int', name: 'gas_threshold', default: 2200 })
  gasThreshold: number;

  @Column({ type: 'int', name: 'confirm_cycles_n', default: 5 })
  confirmCyclesN: number;

  @Column({ type: 'int', name: 'max_pump_duration_sec', default: 60 })
  maxPumpDurationSec: number;

  @Column({ type: 'int', name: 'pump_hold_sec', default: 5 })
  pumpHoldSec: number;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @OneToOne(() => Device, (device) => device.config, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: Relation<Device>;
}
