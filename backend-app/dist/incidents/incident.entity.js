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
import { Device } from '../devices/device.entity.js';
import { IncidentSeverity, IncidentStatus, IncidentType } from './enums/incident.enum.js';
let Incident = class Incident {
    incidentId;
    deviceId;
    incidentType;
    severity;
    status;
    peakFlame;
    peakSmoke;
    peakGas;
    pumpActivated;
    startedAt;
    closedAt;
    device;
};
__decorate([
    PrimaryGeneratedColumn({ type: 'bigint', name: 'incident_id' }),
    __metadata("design:type", String)
], Incident.prototype, "incidentId", void 0);
__decorate([
    Column({ type: 'varchar', length: 50, name: 'device_id' }),
    __metadata("design:type", String)
], Incident.prototype, "deviceId", void 0);
__decorate([
    Column({ type: 'varchar', length: 20, name: 'incident_type' }),
    __metadata("design:type", String)
], Incident.prototype, "incidentType", void 0);
__decorate([
    Column({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], Incident.prototype, "severity", void 0);
__decorate([
    Column({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], Incident.prototype, "status", void 0);
__decorate([
    Column({ type: 'int', name: 'peak_flame', default: 0 }),
    __metadata("design:type", Number)
], Incident.prototype, "peakFlame", void 0);
__decorate([
    Column({ type: 'int', name: 'peak_smoke', default: 0 }),
    __metadata("design:type", Number)
], Incident.prototype, "peakSmoke", void 0);
__decorate([
    Column({ type: 'int', name: 'peak_gas', default: 0 }),
    __metadata("design:type", Number)
], Incident.prototype, "peakGas", void 0);
__decorate([
    Column({ type: 'boolean', name: 'pump_activated', default: false }),
    __metadata("design:type", Boolean)
], Incident.prototype, "pumpActivated", void 0);
__decorate([
    CreateDateColumn({ type: 'timestamptz', name: 'started_at' }),
    __metadata("design:type", Date)
], Incident.prototype, "startedAt", void 0);
__decorate([
    Column({ type: 'timestamptz', name: 'closed_at', nullable: true }),
    __metadata("design:type", Object)
], Incident.prototype, "closedAt", void 0);
__decorate([
    ManyToOne(() => Device, { onDelete: 'CASCADE' }),
    JoinColumn({ name: 'device_id' }),
    __metadata("design:type", Device)
], Incident.prototype, "device", void 0);
Incident = __decorate([
    Entity({ name: 'incidents' })
], Incident);
export { Incident };
//# sourceMappingURL=incident.entity.js.map