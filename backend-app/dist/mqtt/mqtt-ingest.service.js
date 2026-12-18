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
var MqttIngestService_1;
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { CommandStatus } from '../devices/enums/command.enum.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import { IncidentSeverity, IncidentStatus, IncidentType, } from '../incidents/enums/incident.enum.js';
import { Incident } from '../incidents/incident.entity.js';
import { NotificationsService, } from '../notifications/notifications.service.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import { SensorReading } from '../sensor-readings/sensor-reading.entity.js';
import { parseCmdAckPayload, parseEventPayload, parseFireTopic, parseStatusPayload, parseTelemetryPayload, } from './interfaces/mqtt-payloads.interface.js';
let MqttIngestService = MqttIngestService_1 = class MqttIngestService {
    dataSource;
    devicesRepo;
    readingsRepo;
    commandsRepo;
    notificationsService;
    logger = new Logger(MqttIngestService_1.name);
    constructor(dataSource, devicesRepo, readingsRepo, commandsRepo, notificationsService) {
        this.dataSource = dataSource;
        this.devicesRepo = devicesRepo;
        this.readingsRepo = readingsRepo;
        this.commandsRepo = commandsRepo;
        this.notificationsService = notificationsService;
    }
    async handleMessage(topic, rawPayload, retain = false) {
        const parsedTopic = parseFireTopic(topic);
        if (!parsedTopic)
            return;
        const { deviceId, kind } = parsedTopic;
        const deviceExists = await this.devicesRepo.existsBy({ deviceId });
        if (!deviceExists) {
            this.logger.warn(`Ignoring MQTT "${kind}" from unregistered device "${deviceId}"`);
            return;
        }
        if (kind === 'telemetry') {
            const payload = parseTelemetryPayload(rawPayload);
            if (!payload) {
                this.logger.warn(`Malformed telemetry payload from "${deviceId}": ${rawPayload}`);
                return;
            }
            await this.ingestTelemetry(deviceId, payload);
        }
        else if (kind === 'event') {
            const payload = parseEventPayload(rawPayload);
            if (!payload) {
                this.logger.warn(`Malformed event payload from "${deviceId}": ${rawPayload}`);
                return;
            }
            await this.ingestEvent(deviceId, payload);
        }
        else if (kind === 'status') {
            const payload = parseStatusPayload(rawPayload);
            if (!payload) {
                this.logger.warn(`Malformed status payload from "${deviceId}": ${rawPayload}`);
                return;
            }
            await this.ingestStatus(deviceId, payload, retain);
        }
        else if (kind === 'cmd/ack') {
            const payload = parseCmdAckPayload(rawPayload);
            if (!payload) {
                this.logger.warn(`Malformed cmd/ack payload from "${deviceId}": ${rawPayload}`);
                return;
            }
            await this.ingestCmdAck(deviceId, payload);
        }
    }
    async ingestTelemetry(deviceId, payload) {
        const now = new Date();
        await this.readingsRepo.insert({
            deviceId,
            recordedAt: now,
            flame: payload.flame,
            smoke: payload.smoke,
            gas: payload.gas,
            systemState: payload.system_state,
            pumpOn: payload.pump_on,
            alarmOn: payload.alarm_on,
            mqWarmup: payload.mq_warmup,
            pumpLimit: payload.pump_limit,
        });
        await this.devicesRepo.update({ deviceId }, { status: DeviceStatus.ONLINE, lastSeenAt: now });
        await this.dataSource.query(`UPDATE incidents
         SET peak_flame = GREATEST(peak_flame, $2),
             peak_smoke = GREATEST(peak_smoke, $3),
             peak_gas = GREATEST(peak_gas, $4),
             pump_activated = (pump_activated OR $5)
       WHERE device_id = $1 AND status = 'OPEN'`, [deviceId, payload.flame, payload.smoke, payload.gas, payload.pump_on]);
    }
    async ingestEvent(deviceId, payload) {
        const now = new Date();
        const dispatch = await this.dataSource.transaction(async (manager) => {
            const devices = manager.getRepository(Device);
            const configs = manager.getRepository(DeviceConfig);
            const incidents = manager.getRepository(Incident);
            await devices.update({ deviceId }, { status: DeviceStatus.ONLINE, lastSeenAt: now });
            const device = await devices.findOneBy({ deviceId });
            const deviceName = device?.deviceName ?? deviceId;
            const openIncident = await incidents.findOneBy({
                deviceId,
                status: IncidentStatus.OPEN,
            });
            if (payload.system_state === SystemState.NORMAL) {
                if (!openIncident)
                    return null;
                const peakFlame = Math.max(openIncident.peakFlame, payload.flame);
                const peakSmoke = Math.max(openIncident.peakSmoke, payload.smoke);
                const peakGas = Math.max(openIncident.peakGas, payload.gas);
                await incidents.update({ incidentId: openIncident.incidentId }, {
                    status: IncidentStatus.CLOSED,
                    closedAt: now,
                    peakFlame,
                    peakSmoke,
                    peakGas,
                    pumpActivated: openIncident.pumpActivated || payload.pump_on,
                });
                this.logger.log(`Closed incident #${openIncident.incidentId} for "${deviceId}" (NORMAL)`);
                return {
                    kind: 'INCIDENT_CLOSED',
                    info: {
                        incidentId: openIncident.incidentId,
                        deviceId,
                        deviceName,
                        peakFlame,
                        peakSmoke,
                        peakGas,
                    },
                };
            }
            const incomingSeverity = payload.system_state === SystemState.WARNING
                ? IncidentSeverity.WARNING
                : IncidentSeverity.ALARM;
            let incomingType = IncidentType.FIRE;
            if (payload.system_state === SystemState.ALARM_GAS) {
                incomingType = IncidentType.GAS_LEAK;
            }
            else if (payload.system_state === SystemState.WARNING) {
                const cfg = await configs.findOneBy({ deviceId });
                const smokeThresh = cfg?.smokeThreshold ?? 2000;
                incomingType = payload.smoke >= smokeThresh ? IncidentType.FIRE : IncidentType.GAS_LEAK;
            }
            if (!openIncident) {
                try {
                    const inserted = await incidents.insert({
                        deviceId,
                        incidentType: incomingType,
                        severity: incomingSeverity,
                        status: IncidentStatus.OPEN,
                        peakFlame: payload.flame,
                        peakSmoke: payload.smoke,
                        peakGas: payload.gas,
                        pumpActivated: payload.pump_on,
                        startedAt: now,
                        closedAt: null,
                    });
                    const incidentId = String(inserted.identifiers[0]?.incidentId ?? '');
                    this.logger.log(`Opened incident #${incidentId} for "${deviceId}" (${incomingType}/${incomingSeverity})`);
                    return {
                        kind: this.stateToNotificationKind(payload.system_state),
                        info: {
                            incidentId,
                            deviceId,
                            deviceName,
                            peakFlame: payload.flame,
                            peakSmoke: payload.smoke,
                            peakGas: payload.gas,
                        },
                    };
                }
                catch (err) {
                    if (err instanceof QueryFailedError &&
                        err.driverError?.code === '23505') {
                        const concurrent = await incidents.findOneBy({
                            deviceId,
                            status: IncidentStatus.OPEN,
                        });
                        if (concurrent) {
                            return this.escalateOpenIncident(incidents, concurrent, incomingType, incomingSeverity, payload, deviceName);
                        }
                        return null;
                    }
                    throw err;
                }
            }
            return this.escalateOpenIncident(incidents, openIncident, incomingType, incomingSeverity, payload, deviceName);
        });
        if (dispatch) {
            void this.notificationsService.sendIncidentAlert(dispatch.kind, dispatch.info);
        }
    }
    async ingestStatus(deviceId, payload, retain) {
        if (payload.online) {
            if (retain) {
                this.logger.debug(`Skipped retained online:true status replay for "${deviceId}"`);
                return;
            }
            await this.devicesRepo.update({ deviceId }, { status: DeviceStatus.ONLINE, lastSeenAt: new Date() });
        }
        else {
            const existing = await this.devicesRepo.findOneBy({ deviceId });
            await this.devicesRepo.update({ deviceId }, { status: DeviceStatus.OFFLINE });
            this.logger.warn(`Device "${deviceId}" reported OFFLINE (retain=${String(retain)})`);
            if (existing && existing.status === DeviceStatus.ONLINE) {
                void this.notificationsService.sendDeviceOfflineAlert(deviceId, existing.deviceName);
            }
        }
    }
    async ingestCmdAck(deviceId, payload) {
        const nextStatus = payload.result === 'EXECUTED' ? CommandStatus.EXECUTED : CommandStatus.REJECTED;
        const result = await this.commandsRepo.update({ commandId: String(payload.command_id), deviceId }, {
            status: nextStatus,
            rejectReason: payload.result === 'REJECTED' ? payload.reject_reason : null,
            ackedAt: new Date(),
        });
        if (!result.affected) {
            this.logger.warn(`Received cmd/ack for unknown command #${payload.command_id} on "${deviceId}"`);
        }
        else {
            this.logger.log(`Command #${payload.command_id} on "${deviceId}" -> ${nextStatus}${payload.reject_reason ? ` (${payload.reject_reason})` : ''}`);
        }
    }
    stateToNotificationKind(state) {
        if (state === SystemState.ALARM_FIRE)
            return 'INCIDENT_ALARM_FIRE';
        if (state === SystemState.ALARM_GAS)
            return 'INCIDENT_ALARM_GAS';
        return 'INCIDENT_WARNING';
    }
    async escalateOpenIncident(incidents, existing, incomingType, incomingSeverity, payload, deviceName) {
        const nextType = existing.incidentType === IncidentType.FIRE || incomingType === IncidentType.FIRE
            ? IncidentType.FIRE
            : IncidentType.GAS_LEAK;
        const nextSeverity = existing.severity === IncidentSeverity.ALARM || incomingSeverity === IncidentSeverity.ALARM
            ? IncidentSeverity.ALARM
            : IncidentSeverity.WARNING;
        const peakFlame = Math.max(existing.peakFlame, payload.flame);
        const peakSmoke = Math.max(existing.peakSmoke, payload.smoke);
        const peakGas = Math.max(existing.peakGas, payload.gas);
        await incidents.update({ incidentId: existing.incidentId }, {
            incidentType: nextType,
            severity: nextSeverity,
            peakFlame,
            peakSmoke,
            peakGas,
            pumpActivated: existing.pumpActivated || payload.pump_on,
        });
        const escalatedToAlarm = existing.severity === IncidentSeverity.WARNING && nextSeverity === IncidentSeverity.ALARM;
        const escalatedToFire = existing.incidentType === IncidentType.GAS_LEAK && nextType === IncidentType.FIRE;
        if (escalatedToAlarm || escalatedToFire) {
            return {
                kind: this.stateToNotificationKind(payload.system_state),
                info: {
                    incidentId: existing.incidentId,
                    deviceId: existing.deviceId,
                    deviceName,
                    peakFlame,
                    peakSmoke,
                    peakGas,
                },
            };
        }
        return null;
    }
};
MqttIngestService = MqttIngestService_1 = __decorate([
    Injectable(),
    __param(0, InjectDataSource()),
    __param(1, InjectRepository(Device)),
    __param(2, InjectRepository(SensorReading)),
    __param(3, InjectRepository(DeviceCommand)),
    __metadata("design:paramtypes", [DataSource,
        Repository,
        Repository,
        Repository,
        NotificationsService])
], MqttIngestService);
export { MqttIngestService };
//# sourceMappingURL=mqtt-ingest.service.js.map