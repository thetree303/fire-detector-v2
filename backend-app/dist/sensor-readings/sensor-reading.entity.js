var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SystemState } from './enums/system-state.enum.js';
let SensorReading = class SensorReading {
    readingId;
    deviceId;
    recordedAt;
    flame;
    smoke;
    gas;
    systemState;
    pumpOn;
    alarmOn;
    mqWarmup;
    pumpLimit;
    device;
};
__decorate([
    PrimaryGeneratedColumn({ type: 'bigint', name: 'reading_id' }),
    __metadata("design:type", String)
], SensorReading.prototype, "readingId", void 0);
__decorate([
    Column({ type: 'varchar', length: 50, name: 'device_id' }),
    __metadata("design:type", String)
], SensorReading.prototype, "deviceId", void 0);
__decorate([
    CreateDateColumn({ type: 'timestamptz', name: 'recorded_at' }),
    __metadata("design:type", Date)
], SensorReading.prototype, "recordedAt", void 0);
__decorate([
    Column({ type: 'int' }),
    __metadata("design:type", Number)
], SensorReading.prototype, "flame", void 0);
__decorate([
    Column({ type: 'int' }),
    __metadata("design:type", Number)
], SensorReading.prototype, "smoke", void 0);
__decorate([
    Column({ type: 'int' }),
    __metadata("design:type", Number)
], SensorReading.prototype, "gas", void 0);
__decorate([
    Column({ type: 'varchar', length: 20, name: 'system_state' }),
    __metadata("design:type", String)
], SensorReading.prototype, "systemState", void 0);
__decorate([
    Column({ type: 'boolean', name: 'pump_on' }),
    __metadata("design:type", Boolean)
], SensorReading.prototype, "pumpOn", void 0);
__decorate([
    Column({ type: 'boolean', name: 'alarm_on' }),
    __metadata("design:type", Boolean)
], SensorReading.prototype, "alarmOn", void 0);
__decorate([
    Column({ type: 'boolean', name: 'mq_warmup', default: false }),
    __metadata("design:type", Boolean)
], SensorReading.prototype, "mqWarmup", void 0);
__decorate([
    Column({ type: 'boolean', name: 'pump_limit', default: false }),
    __metadata("design:type", Boolean)
], SensorReading.prototype, "pumpLimit", void 0);
__decorate([
    ManyToOne(() => Device, { onDelete: 'CASCADE' }),
    JoinColumn({ name: 'device_id' }),
    __metadata("design:type", Device)
], SensorReading.prototype, "device", void 0);
SensorReading = __decorate([
    Entity({ name: 'sensor_readings' }),
    Index('idx_readings_device_time', ['deviceId', 'recordedAt'])
], SensorReading);
export { SensorReading };
//# sourceMappingURL=sensor-reading.entity.js.map