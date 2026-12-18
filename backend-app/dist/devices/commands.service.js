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
var CommandsService_1;
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException, forwardRef, } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { MqttService } from '../mqtt/mqtt.service.js';
import { DeviceCommand } from './device-command.entity.js';
import { Device } from './device.entity.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';
let CommandsService = CommandsService_1 = class CommandsService {
    dataSource;
    devicesRepo;
    commandsRepo;
    mqttService;
    logger = new Logger(CommandsService_1.name);
    constructor(dataSource, devicesRepo, commandsRepo, mqttService) {
        this.dataSource = dataSource;
        this.devicesRepo = devicesRepo;
        this.commandsRepo = commandsRepo;
        this.mqttService = mqttService;
    }
    async issueCommand(deviceId, issuedByUserId, dto) {
        const device = await this.devicesRepo.findOneBy({ deviceId });
        if (!device) {
            throw new NotFoundException({
                code: 'DEVICE_NOT_FOUND',
                message: `Device "${deviceId}" not found`,
            });
        }
        if (device.deviceType !== DeviceType.CONTROLLER) {
            throw new UnprocessableEntityException({
                code: 'UNSUPPORTED_DEVICE',
                message: 'Commands are only supported on CONTROLLER devices',
            });
        }
        if (device.status !== DeviceStatus.ONLINE) {
            throw new ConflictException({
                code: 'DEVICE_OFFLINE',
                message: `Device "${deviceId}" is currently OFFLINE`,
            });
        }
        if (!this.mqttService.isConnected()) {
            throw new ServiceUnavailableException({
                code: 'BROKER_UNAVAILABLE',
                message: 'MQTT broker is currently unavailable',
            });
        }
        const durationSec = dto.command_type === CommandType.PUMP_ON ? (dto.duration_sec ?? null) : null;
        const issuedAt = new Date();
        let commandId;
        try {
            const inserted = await this.commandsRepo.insert({
                deviceId,
                issuedByUserId,
                commandType: dto.command_type,
                durationSec,
                status: CommandStatus.PENDING,
                rejectReason: null,
                issuedAt,
                ackedAt: null,
            });
            commandId = String(inserted.identifiers[0]?.commandId ?? '');
        }
        catch (err) {
            const pgCode = err instanceof QueryFailedError
                ? err.driverError?.code
                : undefined;
            if (pgCode === '23505') {
                throw new ConflictException({
                    code: 'COMMAND_IN_PROGRESS',
                    message: `Another PENDING command is already in progress for "${deviceId}"`,
                });
            }
            throw err;
        }
        const mqttPayload = JSON.stringify({
            v: 1,
            command_id: Number(commandId),
            command_type: dto.command_type,
            duration_sec: durationSec,
        });
        try {
            await this.mqttService.publish(`fire/${deviceId}/cmd`, mqttPayload, { qos: 1 });
        }
        catch {
            await this.commandsRepo.update({ commandId }, { status: CommandStatus.TIMEOUT, rejectReason: 'BROKER_UNAVAILABLE' });
            throw new ServiceUnavailableException({
                code: 'BROKER_UNAVAILABLE',
                message: 'Failed to publish command to MQTT broker',
            });
        }
        return {
            command_id: Number(commandId),
            device_id: deviceId,
            command_type: dto.command_type,
            duration_sec: durationSec,
            status: CommandStatus.PENDING,
            issued_at: issuedAt.toISOString(),
        };
    }
    async getCommand(rawId) {
        if (!/^\d+$/.test(rawId)) {
            throw new BadRequestException({
                code: 'INVALID_ID',
                message: 'command_id must be a positive integer',
            });
        }
        const cmd = await this.commandsRepo.findOneBy({ commandId: rawId });
        if (!cmd) {
            throw new NotFoundException({
                code: 'COMMAND_NOT_FOUND',
                message: `Command #${rawId} not found`,
            });
        }
        return {
            command_id: Number(cmd.commandId),
            device_id: cmd.deviceId,
            issued_by_user_id: cmd.issuedByUserId ? Number(cmd.issuedByUserId) : null,
            command_type: cmd.commandType,
            duration_sec: cmd.durationSec,
            status: cmd.status,
            reject_reason: cmd.rejectReason,
            issued_at: cmd.issuedAt.toISOString(),
            acked_at: cmd.ackedAt ? cmd.ackedAt.toISOString() : null,
        };
    }
    async sweepTimedOutCommands() {
        const rows = (await this.dataSource.query(`UPDATE device_commands
          SET status = 'TIMEOUT'
        WHERE status = 'PENDING'
          AND issued_at < NOW() - INTERVAL '10 seconds'
       RETURNING command_id, device_id`));
        if (rows.length > 0) {
            this.logger.warn(`Marked ${rows.length} unacknowledged command(s) as TIMEOUT`);
        }
        return rows.length;
    }
};
__decorate([
    Interval(2000),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CommandsService.prototype, "sweepTimedOutCommands", null);
CommandsService = CommandsService_1 = __decorate([
    Injectable(),
    __param(0, InjectDataSource()),
    __param(1, InjectRepository(Device)),
    __param(2, InjectRepository(DeviceCommand)),
    __param(3, Inject(forwardRef(() => MqttService))),
    __metadata("design:paramtypes", [DataSource,
        Repository,
        Repository,
        MqttService])
], CommandsService);
export { CommandsService };
//# sourceMappingURL=commands.service.js.map