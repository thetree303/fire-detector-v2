var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, } from 'typeorm';
import { User } from '../users/user.entity.js';
import { Device } from './device.entity.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
let DeviceCommand = class DeviceCommand {
    commandId;
    deviceId;
    issuedByUserId;
    commandType;
    durationSec;
    status;
    rejectReason;
    issuedAt;
    ackedAt;
    device;
    issuedByUser;
};
__decorate([
    PrimaryGeneratedColumn({ type: 'bigint', name: 'command_id' }),
    __metadata("design:type", String)
], DeviceCommand.prototype, "commandId", void 0);
__decorate([
    Column({ type: 'varchar', length: 50, name: 'device_id' }),
    __metadata("design:type", String)
], DeviceCommand.prototype, "deviceId", void 0);
__decorate([
    Column({ type: 'bigint', name: 'issued_by_user_id', nullable: true }),
    __metadata("design:type", Object)
], DeviceCommand.prototype, "issuedByUserId", void 0);
__decorate([
    Column({ type: 'varchar', length: 20, name: 'command_type' }),
    __metadata("design:type", String)
], DeviceCommand.prototype, "commandType", void 0);
__decorate([
    Column({ type: 'int', name: 'duration_sec', nullable: true }),
    __metadata("design:type", Object)
], DeviceCommand.prototype, "durationSec", void 0);
__decorate([
    Column({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], DeviceCommand.prototype, "status", void 0);
__decorate([
    Column({ type: 'varchar', length: 30, name: 'reject_reason', nullable: true }),
    __metadata("design:type", Object)
], DeviceCommand.prototype, "rejectReason", void 0);
__decorate([
    CreateDateColumn({ type: 'timestamptz', name: 'issued_at' }),
    __metadata("design:type", Date)
], DeviceCommand.prototype, "issuedAt", void 0);
__decorate([
    Column({ type: 'timestamptz', name: 'acked_at', nullable: true }),
    __metadata("design:type", Object)
], DeviceCommand.prototype, "ackedAt", void 0);
__decorate([
    ManyToOne(() => Device, { onDelete: 'CASCADE' }),
    JoinColumn({ name: 'device_id' }),
    __metadata("design:type", Device)
], DeviceCommand.prototype, "device", void 0);
__decorate([
    ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true }),
    JoinColumn({ name: 'issued_by_user_id' }),
    __metadata("design:type", Object)
], DeviceCommand.prototype, "issuedByUser", void 0);
DeviceCommand = __decorate([
    Entity({ name: 'device_commands' })
], DeviceCommand);
export { DeviceCommand };
//# sourceMappingURL=device-command.entity.js.map