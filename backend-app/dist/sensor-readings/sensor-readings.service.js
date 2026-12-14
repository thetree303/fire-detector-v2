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
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
let SensorReadingsService = SensorReadingsService_1 = class SensorReadingsService {
    dataSource;
    logger = new Logger(SensorReadingsService_1.name);
    timer = null;
    constructor(dataSource) {
        this.dataSource = dataSource;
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
    __metadata("design:paramtypes", [DataSource])
], SensorReadingsService);
export { SensorReadingsService };
//# sourceMappingURL=sensor-readings.service.js.map