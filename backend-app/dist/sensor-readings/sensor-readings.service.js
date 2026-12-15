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
import { BadRequestException, Injectable, Logger, NotFoundException, } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
let SensorReadingsService = SensorReadingsService_1 = class SensorReadingsService {
    dataSource;
    readingsRepo;
    devicesRepo;
    logger = new Logger(SensorReadingsService_1.name);
    timer = null;
    constructor(dataSource, readingsRepo, devicesRepo) {
        this.dataSource = dataSource;
        this.readingsRepo = readingsRepo;
        this.devicesRepo = devicesRepo;
    }
    onModuleInit() {
        if (process.env.DISABLE_TIMERS === 'true')
            return;
        this.timer = setInterval(() => {
            void this.cleanupOldReadings().catch((err) => {
                const msg = err instanceof Error ? err.message : String(err);
                this.logger.error(`Retention cleanup failed: ${msg}`);
            });
        }, ONE_DAY_MS);
        this.timer.unref();
    }
    onModuleDestroy() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
    async getDeviceReadings(deviceId, query) {
        const exists = await this.devicesRepo.existsBy({ deviceId });
        if (!exists) {
            throw new NotFoundException({
                error: { code: 'DEVICE_NOT_FOUND', message: `Device "${deviceId}" not found` },
            });
        }
        let limit = 120;
        if (query.limit !== undefined) {
            const parsed = Number(query.limit);
            if (!Number.isInteger(parsed) || parsed < 1) {
                throw new BadRequestException({
                    error: { code: 'INVALID_QUERY', message: 'limit must be a positive integer' },
                });
            }
            limit = Math.min(parsed, 500);
        }
        const qb = this.readingsRepo
            .createQueryBuilder('r')
            .where('r.device_id = :deviceId', { deviceId });
        if (query.from) {
            const fromDate = new Date(query.from);
            if (Number.isNaN(fromDate.getTime())) {
                throw new BadRequestException({
                    error: { code: 'INVALID_QUERY', message: 'Invalid "from" ISO timestamp' },
                });
            }
            qb.andWhere('r.recorded_at >= :fromDate', { fromDate });
        }
        if (query.to) {
            const toDate = new Date(query.to);
            if (Number.isNaN(toDate.getTime())) {
                throw new BadRequestException({
                    error: { code: 'INVALID_QUERY', message: 'Invalid "to" ISO timestamp' },
                });
            }
            qb.andWhere('r.recorded_at <= :toDate', { toDate });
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