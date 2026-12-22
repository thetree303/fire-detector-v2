import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Device } from '../devices/device.entity.js';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTriggerSource,
  IncidentType,
} from './enums/incident.enum.js';

@Entity({ name: 'incidents' })
export class Incident {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'incident_id' })
  incidentId: string;

  @Column({ type: 'varchar', length: 50, name: 'device_id' })
  deviceId: string;

  @Column({ type: 'varchar', length: 20, name: 'incident_type' })
  incidentType: IncidentType;

  @Column({ type: 'varchar', length: 20 })
  severity: IncidentSeverity;

  @Column({ type: 'varchar', length: 20 })
  status: IncidentStatus;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'trigger_source',
    default: IncidentTriggerSource.SENSOR,
  })
  triggerSource: IncidentTriggerSource;

  @Column({ type: 'int', name: 'peak_flame', default: 0 })
  peakFlame: number;

  @Column({ type: 'int', name: 'peak_gas', default: 0 })
  peakGas: number;

  @Column({ type: 'boolean', name: 'pump_activated', default: false })
  pumpActivated: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'started_at' })
  startedAt: Date;

  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt: Date | null;

  @ManyToOne(() => Device, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: Device;
}
