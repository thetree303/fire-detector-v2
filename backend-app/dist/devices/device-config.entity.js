var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn, } from 'typeorm';
import { Device } from './device.entity.js';
let DeviceConfig = class DeviceConfig {
    deviceId;
    flameTriggerLevel;
    smokeThreshold;
    gasThreshold;
    confirmCyclesN;
    maxPumpDurationSec;
    pumpHoldSec;
    updatedAt;
    device;
};
__decorate([
    PrimaryColumn({ type: 'varchar', length: 50, name: 'device_id' }),
    __metadata("design:type", String)
], DeviceConfig.prototype, "deviceId", void 0);
__decorate([
    Column({ type: 'int', name: 'flame_trigger_level', default: 2500 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "flameTriggerLevel", void 0);
__decorate([
    Column({ type: 'int', name: 'smoke_threshold', default: 2000 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "smokeThreshold", void 0);
__decorate([
    Column({ type: 'int', name: 'gas_threshold', default: 2200 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "gasThreshold", void 0);
__decorate([
    Column({ type: 'int', name: 'confirm_cycles_n', default: 5 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "confirmCyclesN", void 0);
__decorate([
    Column({ type: 'int', name: 'max_pump_duration_sec', default: 60 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "maxPumpDurationSec", void 0);
__decorate([
    Column({ type: 'int', name: 'pump_hold_sec', default: 5 }),
    __metadata("design:type", Number)
], DeviceConfig.prototype, "pumpHoldSec", void 0);
__decorate([
    UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' }),
    __metadata("design:type", Date)
], DeviceConfig.prototype, "updatedAt", void 0);
__decorate([
    OneToOne(() => Device, (device) => device.config, { onDelete: 'CASCADE' }),
    JoinColumn({ name: 'device_id' }),
    __metadata("design:type", Object)
], DeviceConfig.prototype, "device", void 0);
DeviceConfig = __decorate([
    Entity({ name: 'device_configs' })
], DeviceConfig);
export { DeviceConfig };
//# sourceMappingURL=device-config.entity.js.map