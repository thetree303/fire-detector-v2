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
var NotificationsService_1;
import { existsSync, readFileSync } from 'node:fs';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/enums/user-role.enum.js';
const DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-argument',
]);
let NotificationsService = NotificationsService_1 = class NotificationsService {
    config;
    dataSource;
    logger = new Logger(NotificationsService_1.name);
    messaging = null;
    constructor(config, dataSource) {
        this.config = config;
        this.dataSource = dataSource;
    }
    onModuleInit() {
        if (this.config.get('FCM_DISABLED') === 'true') {
            this.logger.log('FCM disabled via FCM_DISABLED=true');
            return;
        }
        const saPath = this.config.get('FIREBASE_SERVICE_ACCOUNT_PATH', './secrets/firebase-service-account.json');
        if (!existsSync(saPath)) {
            this.logger.warn(`FCM running in dry-run mode (service account JSON not found at "${saPath}").`);
            return;
        }
        try {
            const raw = readFileSync(saPath, 'utf8');
            const serviceAccount = JSON.parse(raw);
            const app = getApps().length > 0 ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
            this.messaging = getMessaging(app);
            this.logger.log(`Firebase Admin SDK initialized from "${saPath}"`);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(`Failed to initialize Firebase Admin SDK: ${msg}`);
            this.messaging = null;
        }
    }
    async sendIncidentAlert(kind, info) {
        const url = `/incidents/${info.incidentId}`;
        const { title, body } = this.buildIncidentCopy(kind, info);
        await this.dispatchToActiveTokens(false, {
            title,
            body,
            data: {
                kind,
                incident_id: info.incidentId,
                device_id: info.deviceId,
                url,
            },
        });
    }
    async sendDeviceOfflineAlert(deviceId, deviceName) {
        await this.dispatchToActiveTokens(true, {
            title: `Thiết bị mất kết nối: ${deviceName}`,
            body: `Thiết bị ${deviceId} đã chuyển sang trạng thái OFFLINE.`,
            data: {
                kind: 'DEVICE_OFFLINE',
                device_id: deviceId,
                url: '/devices',
            },
        });
    }
    buildIncidentCopy(kind, info) {
        switch (kind) {
            case 'INCIDENT_ALARM_FIRE':
                return {
                    title: `🔥 BÁO CHÁY KHẨN CẤP — ${info.deviceName}`,
                    body: `Phát hiện cháy tại ${info.deviceId} (Lửa: ${info.peakFlame}, Khói: ${info.peakSmoke}). Nhấn để xem chi tiết.`,
                };
            case 'INCIDENT_ALARM_GAS':
                return {
                    title: `⚠️ RÒ RỈ KHÍ GAS — ${info.deviceName}`,
                    body: `Phát hiện rò rỉ gas tại ${info.deviceId} (Gas: ${info.peakGas}). Máy bơm nước đang được khóa an toàn.`,
                };
            case 'INCIDENT_WARNING':
                return {
                    title: `⚡ Cảnh báo sớm — ${info.deviceName}`,
                    body: `Khói/Gas vượt ngưỡng cảnh báo tại ${info.deviceId}. Nhấn để theo dõi trực tiếp.`,
                };
            case 'INCIDENT_CLOSED':
                return {
                    title: `✅ Sự cố #${info.incidentId} đã kết thúc`,
                    body: `Thiết bị ${info.deviceName} (${info.deviceId}) đã trở về trạng thái an toàn NORMAL.`,
                };
            default:
                return {
                    title: `Thông báo hệ thống — ${info.deviceName}`,
                    body: `Cập nhật sự cố #${info.incidentId}.`,
                };
        }
    }
    async dispatchToActiveTokens(adminOnly, message) {
        try {
            const rows = (await this.dataSource.query(adminOnly
                ? `SELECT t.token FROM fcm_tokens t
               JOIN users u ON u.user_id = t.user_id
              WHERE t.is_active = TRUE AND u.is_active = TRUE AND u.role = $1`
                : `SELECT t.token FROM fcm_tokens t
               JOIN users u ON u.user_id = t.user_id
              WHERE t.is_active = TRUE AND u.is_active = TRUE`, adminOnly ? [UserRole.ADMIN] : []));
            const tokens = rows.map((r) => r.token);
            if (tokens.length === 0)
                return;
            if (!this.messaging) {
                this.logger.log(`[FCM DRY-RUN] ${message.data.kind} -> ${tokens.length} token(s) | ${message.title}`);
                return;
            }
            const res = await this.messaging.sendEachForMulticast({
                tokens,
                notification: { title: message.title, body: message.body },
                data: message.data,
                webpush: { fcmOptions: { link: message.data.url } },
            });
            const deadTokens = [];
            res.responses.forEach((r, idx) => {
                if (!r.success && r.error?.code && DEAD_TOKEN_CODES.has(r.error.code)) {
                    deadTokens.push(tokens[idx]);
                }
            });
            if (deadTokens.length > 0) {
                await this.dataSource.query(`UPDATE fcm_tokens SET is_active = FALSE, updated_at = NOW() WHERE token = ANY($1::varchar[])`, [deadTokens]);
                this.logger.log(`Deactivated ${deadTokens.length} unregistered FCM token(s)`);
            }
            this.logger.log(`FCM ${message.data.kind}: sent ${res.successCount}/${tokens.length} (failed=${res.failureCount})`);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(`FCM dispatch error (${message.data.kind}): ${msg}`);
        }
    }
};
NotificationsService = NotificationsService_1 = __decorate([
    Injectable(),
    __param(1, InjectDataSource()),
    __metadata("design:paramtypes", [ConfigService,
        DataSource])
], NotificationsService);
export { NotificationsService };
//# sourceMappingURL=notifications.service.js.map