var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, CreateDateColumn, Entity, OneToOne, PrimaryColumn } from 'typeorm';
import { DeviceConfig } from './device-config.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';
let Device = class Device {
    deviceId;
    deviceType;
    deviceName;
    zoneCode;
    status;
    lastSeenAt;
    apiTokenHash;
    createdAt;
    config;
};
__decorate([
    PrimaryColumn({ type: 'varchar', length: 50, name: 'device_id' }),
    __metadata("design:type", String)
], Device.prototype, "deviceId", void 0);
__decorate([
    Column({ type: 'varchar', length: 20, name: 'device_type' }),
    __metadata("design:type", String)
], Device.prototype, "deviceType", void 0);
__decorate([
    Column({ type: 'varchar', length: 100, name: 'device_name' }),
    __metadata("design:type", String)
], Device.prototype, "deviceName", void 0);
__decorate([
    Column({ type: 'varchar', length: 50, name: 'zone_code' }),
    __metadata("design:type", String)
], Device.prototype, "zoneCode", void 0);
__decorate([
    Column({ type: 'varchar', length: 10, default: DeviceStatus.OFFLINE }),
    __metadata("design:type", String)
], Device.prototype, "status", void 0);
__decorate([
    Column({ type: 'timestamptz', name: 'last_seen_at', nullable: true }),
    __metadata("design:type", Object)
], Device.prototype, "lastSeenAt", void 0);
__decorate([
    Column({ type: 'char', length: 64, name: 'api_token_hash', nullable: true }),
    __metadata("design:type", Object)
], Device.prototype, "apiTokenHash", void 0);
__decorate([
    CreateDateColumn({ type: 'timestamptz', name: 'created_at' }),
    __metadata("design:type", Date)
], Device.prototype, "createdAt", void 0);
__decorate([
    OneToOne(() => DeviceConfig, (cfg) => cfg.device),
    __metadata("design:type", Object)
], Device.prototype, "config", void 0);
Device = __decorate([
    Entity({ name: 'devices' })
], Device);
export { Device };
//# sourceMappingURL=device.entity.js.map