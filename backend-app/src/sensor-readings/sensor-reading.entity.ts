import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SystemState } from './enums/system-state.enum.js';

@Entity({ name: 'sensor_readings' })
@Index('idx_readings_device_time', ['deviceId', 'recordedAt'])
export class SensorReading {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'reading_id' })
  readingId: string;

  @Column({ type: 'varchar', length: 50, name: 'device_id' })
  deviceId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'recorded_at' })
  recordedAt: Date;

  @Column({ type: 'int' })
  flame: number;

  @Column({ type: 'int' })
  gas: number;

  @Column({ type: 'real', nullable: true })
  temperature: number | null;

  @Column({ type: 'real', nullable: true })
  humidity: number | null;

  @Column({ type: 'varchar', length: 20, name: 'system_state' })
  systemState: SystemState;

  @Column({ type: 'boolean', name: 'pump_on' })
  pumpOn: boolean;

  @Column({ type: 'boolean', name: 'alarm_on' })
  alarmOn: boolean;

  @Column({ type: 'boolean', name: 'mq_warmup', default: false })
  mqWarmup: boolean;

  @Column({ type: 'boolean', name: 'pump_limit', default: false })
  pumpLimit: boolean;

  @Column({ type: 'boolean', name: 'manual_alarm', default: false })
  manualAlarm: boolean;

  @ManyToOne(() => Device, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: Device;
}
