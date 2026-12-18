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
var DevicesService_1;
import { createHash, randomBytes } from 'node:crypto';
import { ConflictException, Inject, Injectable, Logger, NotFoundException, forwardRef, } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { IncidentStatus } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import { MqttService } from '../mqtt/mqtt.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';
const STALE_THRESHOLD_MS = 15_000;
let DevicesService = DevicesService_1 = class DevicesService {
    dataSource;
    devicesRepo;
    configsRepo;
    incidentsRepo;
    mqttService;
    notificationsService;
    logger = new Logger(DevicesService_1.name);
    constructor(dataSource, devicesRepo, configsRepo, incidentsRepo, mqttService, notificationsService) {
        this.dataSource = dataSource;
        this.devicesRepo = devicesRepo;
        this.configsRepo = configsRepo;
        this.incidentsRepo = incidentsRepo;
        this.mqttService = mqttService;
        this.notificationsService = notificationsService;
    }
    async getSystemStatus() {
        const [devices, latestRows, openIncidents] = await Promise.all([
            this.devicesRepo.find({ order: { deviceId: 'ASC' } }),
            this.dataSource.query(`SELECT DISTINCT ON (device_id)
                device_id, recorded_at, flame, smoke, gas,
                system_state, pump_on, alarm_on, mq_warmup, pump_limit
           FROM sensor_readings
          ORDER BY device_id, recorded_at DESC`),
            this.incidentsRepo.find({
                where: { status: IncidentStatus.OPEN },
                order: { startedAt: 'DESC' },
            }),
        ]);
        const latestByDevice = new Map(latestRows.map((row) => [row.device_id, row]));
        const nowMs = Date.now();
        return {
            devices: devices.map((d) => {
                const latest = latestByDevice.get(d.deviceId);
                const recordedAt = latest ? new Date(latest.recorded_at) : null;
                const stale = d.status === DeviceStatus.OFFLINE ||
                    !recordedAt ||
                    nowMs - recordedAt.getTime() > STALE_THRESHOLD_MS;
                return {
                    device_id: d.deviceId,
                    device_type: d.deviceType,
                    device_name: d.deviceName,
                    zone_code: d.zoneCode,
                    status: d.status,
                    last_seen_at: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
                    latest_reading: latest
                        ? {
                            recorded_at: recordedAt.toISOString(),
                            flame: latest.flame,
                            smoke: latest.smoke,
                            gas: latest.gas,
                            system_state: latest.system_state,
                            pump_on: latest.pump_on,
                            alarm_on: latest.alarm_on,
                            mq_warmup: latest.mq_warmup,
                            pump_limit: latest.pump_limit,
                            stale,
                        }
                        : null,
                };
            }),
            open_incidents: openIncidents.map((inc) => ({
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
            })),
        };
    }
    async getDeviceConfig(deviceId) {
        const cfg = await this.configsRepo.findOneBy({ deviceId });
        if (!cfg) {
            throw new NotFoundException({
                code: 'CONFIG_NOT_FOUND',
                message: `Config for device "${deviceId}" not found`,
            });
        }
        return {
            device_id: cfg.deviceId,
            flame_trigger_level: cfg.flameTriggerLevel,
            smoke_threshold: cfg.smokeThreshold,
            gas_threshold: cfg.gasThreshold,
            confirm_cycles_n: cfg.confirmCyclesN,
            max_pump_duration_sec: cfg.maxPumpDurationSec,
            pump_hold_sec: cfg.pumpHoldSec,
            updated_at: cfg.updatedAt.toISOString(),
        };
    }
    async updateDeviceConfig(deviceId, dto) {
        const existing = await this.configsRepo.findOneBy({ deviceId });
        if (!existing) {
            throw new NotFoundException({
                code: 'CONFIG_NOT_FOUND',
                message: `Config for device "${deviceId}" not found`,
            });
        }
        const updatedAt = new Date();
        await this.configsRepo.update({ deviceId }, {
            flameTriggerLevel: dto.flame_trigger_level,
            smokeThreshold: dto.smoke_threshold,
            gasThreshold: dto.gas_threshold,
            confirmCyclesN: dto.confirm_cycles_n,
            maxPumpDurationSec: dto.max_pump_duration_sec,
            pumpHoldSec: dto.pump_hold_sec,
            updatedAt,
        });
        const configFields = {
            flame_trigger_level: dto.flame_trigger_level,
            smoke_threshold: dto.smoke_threshold,
            gas_threshold: dto.gas_threshold,
            confirm_cycles_n: dto.confirm_cycles_n,
            max_pump_duration_sec: dto.max_pump_duration_sec,
            pump_hold_sec: dto.pump_hold_sec,
        };
        const mqttPayload = JSON.stringify({ v: 1, ...configFields });
        let mqttPublished = false;
        if (this.mqttService.isConnected()) {
            try {
                await this.mqttService.publish(`fire/${deviceId}/config`, mqttPayload, {
                    qos: 1,
                    retain: true,
                });
                mqttPublished = true;
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                this.logger.warn(`Config saved to DB but MQTT retained publish failed: ${msg}`);
            }
        }
        return {
            device_id: deviceId,
            ...configFields,
            updated_at: updatedAt.toISOString(),
            mqtt_published: mqttPublished,
        };
    }
    async listDevices() {
        const devices = await this.devicesRepo.find({ order: { deviceId: 'ASC' } });
        return {
            items: devices.map((d) => ({
                device_id: d.deviceId,
                device_type: d.deviceType,
                device_name: d.deviceName,
                zone_code: d.zoneCode,
                status: d.status,
                last_seen_at: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
                created_at: d.createdAt.toISOString(),
            })),
        };
    }
    async createDevice(dto) {
        const deviceId = dto.device_id.trim();
        const deviceName = dto.device_name.trim();
        const zoneCode = dto.zone_code.trim();
        let plainApiToken;
        let apiTokenHash = null;
        if (dto.device_type === DeviceType.CAMERA) {
            plainApiToken = randomBytes(32).toString('hex');
            apiTokenHash = createHash('sha256').update(plainApiToken).digest('hex');
        }
        try {
            await this.dataSource.transaction(async (manager) => {
                await manager.getRepository(Device).insert({
                    deviceId,
                    deviceType: dto.device_type,
                    deviceName,
                    zoneCode,
                    status: DeviceStatus.OFFLINE,
                    lastSeenAt: null,
                    apiTokenHash,
                });
                if (dto.device_type === DeviceType.CONTROLLER) {
                    await manager.getRepository(DeviceConfig).insert({
                        deviceId,
                        flameTriggerLevel: 2500,
                        smokeThreshold: 2000,
                        gasThreshold: 2200,
                        confirmCyclesN: 5,
                        maxPumpDurationSec: 60,
                        pumpHoldSec: 5,
                    });
                }
            });
        }
        catch (err) {
            const pgCode = err instanceof QueryFailedError
                ? err.driverError?.code
                : undefined;
            if (pgCode === '23505') {
                throw new ConflictException({
                    code: 'DEVICE_EXISTS',
                    message: `Device "${deviceId}" already exists`,
                });
            }
            throw err;
        }
        return {
            device_id: deviceId,
            device_type: dto.device_type,
            device_name: deviceName,
            zone_code: zoneCode,
            status: DeviceStatus.OFFLINE,
            ...(plainApiToken ? { api_token: plainApiToken } : {}),
        };
    }
    async deleteDevice(deviceId) {
        const result = await this.devicesRepo.delete({ deviceId });
        if (!result.affected) {
            throw new NotFoundException({
                code: 'DEVICE_NOT_FOUND',
                message: `Device "${deviceId}" not found`,
            });
        }
    }
    async sweepOfflineDevices() {
        const rows = (await this.dataSource.query(`UPDATE devices
          SET status = 'OFFLINE'
        WHERE status = 'ONLINE'
          AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '90 seconds')
       RETURNING device_id, device_name`));
        for (const row of rows) {
            this.logger.warn(`Device "${row.device_id}" timed out (>90s silent) -> OFFLINE`);
            void this.notificationsService.sendDeviceOfflineAlert(row.device_id, row.device_name);
        }
        return rows.length;
    }
};
__decorate([
    Interval(30_000),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], DevicesService.prototype, "sweepOfflineDevices", null);
DevicesService = DevicesService_1 = __decorate([
    Injectable(),
    __param(0, InjectDataSource()),
    __param(1, InjectRepository(Device)),
    __param(2, InjectRepository(DeviceConfig)),
    __param(3, InjectRepository(Incident)),
    __param(4, Inject(forwardRef(() => MqttService))),
    __metadata("design:paramtypes", [DataSource,
        Repository,
        Repository,
        Repository,
        MqttService,
        NotificationsService])
], DevicesService);
export { DevicesService };
//# sourceMappingURL=devices.service.js.map