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
var SensorReadingsService_1;
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';
let SensorReadingsService = SensorReadingsService_1 = class SensorReadingsService {
    dataSource;
    readingsRepo;
    devicesRepo;
    logger = new Logger(SensorReadingsService_1.name);
    constructor(dataSource, readingsRepo, devicesRepo) {
        this.dataSource = dataSource;
        this.readingsRepo = readingsRepo;
        this.devicesRepo = devicesRepo;
    }
    async getDeviceReadings(deviceId, query) {
        const exists = await this.devicesRepo.existsBy({ deviceId });
        if (!exists) {
            throw new NotFoundException({
                code: 'DEVICE_NOT_FOUND',
                message: `Device "${deviceId}" not found`,
            });
        }
        const limit = query.limit ?? 120;
        const qb = this.readingsRepo
            .createQueryBuilder('r')
            .where('r.device_id = :deviceId', { deviceId });
        if (query.from) {
            qb.andWhere('r.recorded_at >= :fromDate', { fromDate: new Date(query.from) });
        }
        if (query.to) {
            qb.andWhere('r.recorded_at <= :toDate', { toDate: new Date(query.to) });
        }
        const rows = await qb.orderBy('r.recorded_at', 'DESC').take(limit).getMany();
        rows.reverse();
        return {
            device_id: deviceId,
            points: rows.map((r) => ({
                reading_id: Number(r.readingId),
                recorded_at: r.recordedAt.toISOString(),
                flame: r.flame,
                smoke: r.smoke,
                gas: r.gas,
                system_state: r.systemState,
                pump_on: r.pumpOn,
                alarm_on: r.alarmOn,
                mq_warmup: r.mqWarmup,
                pump_limit: r.pumpLimit,
            })),
        };
    }
    async cleanupOldReadings() {
        const result = (await this.dataSource.query(`DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days' RETURNING reading_id`));
        const deleted = Array.isArray(result) ? result.length : 0;
        if (deleted > 0) {
            this.logger.log(`Retention cleanup removed ${deleted} sensor_readings older than 30 days`);
        }
        return deleted;
    }
};
__decorate([
    Cron(CronExpression.EVERY_DAY_AT_3AM),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SensorReadingsService.prototype, "cleanupOldReadings", null);
SensorReadingsService = SensorReadingsService_1 = __decorate([
    Injectable(),
    __param(0, InjectDataSource()),
    __param(1, InjectRepository(SensorReading)),
    __param(2, InjectRepository(Device)),
    __metadata("design:paramtypes", [DataSource,
        Repository,
        Repository])
], SensorReadingsService);
export { SensorReadingsService };
//# sourceMappingURL=sensor-readings.service.js.map