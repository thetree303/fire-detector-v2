import { Column, CreateDateColumn, Entity, OneToOne, PrimaryColumn, type Relation } from 'typeorm';
import { DeviceConfig } from './device-config.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

@Entity({ name: 'devices' })
export class Device {
  @PrimaryColumn({ type: 'varchar', length: 50, name: 'device_id' })
  deviceId: string;

  @Column({ type: 'varchar', length: 20, name: 'device_type' })
  deviceType: DeviceType;

  @Column({ type: 'varchar', length: 100, name: 'device_name' })
  deviceName: string;

  @Column({ type: 'varchar', length: 50, name: 'zone_code' })
  zoneCode: string;

  @Column({ type: 'varchar', length: 10, default: DeviceStatus.OFFLINE })
  status: DeviceStatus;

  @Column({ type: 'timestamptz', name: 'last_seen_at', nullable: true })
  lastSeenAt: Date | null;

  @Column({ type: 'char', length: 64, name: 'api_token_hash', nullable: true })
  apiTokenHash: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @OneToOne(() => DeviceConfig, (cfg) => cfg.device)
  config?: Relation<DeviceConfig>;
}
