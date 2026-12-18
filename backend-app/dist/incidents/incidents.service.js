var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { Incident } from './incident.entity.js';
let IncidentsService = class IncidentsService {
    incidentsRepo;
    commandsRepo;
    constructor(incidentsRepo, commandsRepo) {
        this.incidentsRepo = incidentsRepo;
        this.commandsRepo = commandsRepo;
    }
    async listIncidents(query) {
        const page = query.page ?? 1;
        const pageSize = query.page_size ?? 20;
        const where = {};
        if (query.status)
            where.status = query.status;
        if (query.incident_type)
            where.incidentType = query.incident_type;
        const [items, total] = await this.incidentsRepo.findAndCount({
            where,
            order: { startedAt: 'DESC' },
            skip: (page - 1) * pageSize,
            take: pageSize,
        });
        return {
            items: items.map((inc) => this.serializeIncident(inc)),
            total,
            page,
            page_size: pageSize,
        };
    }
    async getIncidentDetail(rawId) {
        if (!/^\d+$/.test(rawId)) {
            throw new BadRequestException({
                code: 'INVALID_ID',
                message: 'incident_id must be a positive integer',
            });
        }
        const incident = await this.incidentsRepo.findOneBy({ incidentId: rawId });
        if (!incident) {
            throw new NotFoundException({
                code: 'INCIDENT_NOT_FOUND',
                message: `Incident #${rawId} not found`,
            });
        }
        const endWindow = incident.closedAt ?? new Date();
        const commands = await this.commandsRepo.find({
            where: {
                deviceId: incident.deviceId,
                issuedAt: Between(incident.startedAt, endWindow),
            },
            order: { issuedAt: 'DESC' },
        });
        return {
            incident: this.serializeIncident(incident),
            commands: commands.map((cmd) => ({
                command_id: Number(cmd.commandId),
                device_id: cmd.deviceId,
                issued_by_user_id: cmd.issuedByUserId ? Number(cmd.issuedByUserId) : null,
                command_type: cmd.commandType,
                duration_sec: cmd.durationSec,
                status: cmd.status,
                reject_reason: cmd.rejectReason,
                issued_at: cmd.issuedAt.toISOString(),
                acked_at: cmd.ackedAt ? cmd.ackedAt.toISOString() : null,
            })),
        };
    }
    serializeIncident(inc) {
        return {
            incident_id: Number(inc.incidentId),
            device_id: inc.deviceId,
            incident_type: inc.incidentType,
            severity: inc.severity,
            status: inc.status,
            peak_flame: inc.peakFlame,
            peak_smoke: inc.peakSmoke,
            peak_gas: inc.peakGas,
            pump_activated: inc.pumpActivated,
            started_at: inc.startedAt.toISOString(),
            closed_at: inc.closedAt ? inc.closedAt.toISOString() : null,
        };
    }
};
IncidentsService = __decorate([
    Injectable(),
    __param(0, InjectRepository(Incident)),
    __param(1, InjectRepository(DeviceCommand)),
    __metadata("design:paramtypes", [Repository,
        Repository])
], IncidentsService);
export { IncidentsService };
//# sourceMappingURL=incidents.service.js.map