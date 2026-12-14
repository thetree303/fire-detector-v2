import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';
import { Device } from './device.entity.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';

@Entity({ name: 'device_commands' })
export class DeviceCommand {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'command_id' })
  commandId: string;

  @Column({ type: 'varchar', length: 50, name: 'device_id' })
  deviceId: string;

  @Column({ type: 'bigint', name: 'issued_by_user_id', nullable: true })
  issuedByUserId: string | null;

  @Column({ type: 'varchar', length: 20, name: 'command_type' })
  commandType: CommandType;

  @Column({ type: 'int', name: 'duration_sec', nullable: true })
  durationSec: number | null;

  @Column({ type: 'varchar', length: 20 })
  status: CommandStatus;

  @Column({ type: 'varchar', length: 30, name: 'reject_reason', nullable: true })
  rejectReason: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'issued_at' })
  issuedAt: Date;

  @Column({ type: 'timestamptz', name: 'acked_at', nullable: true })
  ackedAt: Date | null;

  @ManyToOne(() => Device, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: Device;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'issued_by_user_id' })
  issuedByUser?: User | null;
}
