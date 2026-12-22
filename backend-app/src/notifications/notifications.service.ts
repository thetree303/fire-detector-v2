import { existsSync, readFileSync } from 'node:fs';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { DataSource } from 'typeorm';
import { IncidentTriggerSource } from '../incidents/enums/incident.enum.js';
import { UserRole } from '../users/enums/user-role.enum.js';

export type NotificationKind =
  | 'INCIDENT_WARNING'
  | 'INCIDENT_ALARM_FIRE'
  | 'INCIDENT_ALARM_GAS'
  | 'INCIDENT_CLOSED'
  | 'DEVICE_OFFLINE';

export interface IncidentPushPayload {
  incidentId: string;
  deviceId: string;
  deviceName: string;
  peakFlame: number;
  peakGas: number;
  triggerSource?: IncidentTriggerSource;
}

const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-argument',
]);

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private messaging: Messaging | null = null;

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('FCM_DISABLED') === 'true') {
      this.logger.log('FCM disabled via FCM_DISABLED=true');
      return;
    }

    const saPath = this.config.get<string>(
      'FIREBASE_SERVICE_ACCOUNT_PATH',
      './secrets/firebase-service-account.json',
    );

    if (!existsSync(saPath)) {
      this.logger.warn(
        `FCM running in dry-run mode (service account JSON not found at "${saPath}").`,
      );
      return;
    }

    try {
      const raw = readFileSync(saPath, 'utf8');
      const serviceAccount = JSON.parse(raw) as ServiceAccount;
      const app =
        getApps().length > 0
          ? getApps()[0]
          : initializeApp({ credential: cert(serviceAccount) });
      this.messaging = getMessaging(app);
      this.logger.log(`Firebase Admin SDK initialized from "${saPath}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to initialize Firebase Admin SDK: ${msg}`);
      this.messaging = null;
    }
  }

  /** HÀM 1: Gửi Web Push khi sự cố mở, leo thang hoặc kết thúc */
  async sendIncidentAlert(
    kind: NotificationKind,
    info: IncidentPushPayload,
  ): Promise<void> {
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

  /** HÀM 2: Gửi Web Push cho tài khoản ADMIN khi thiết bị mất kết nối */
  async sendDeviceOfflineAlert(
    deviceId: string,
    deviceName: string,
  ): Promise<void> {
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

  private buildIncidentCopy(
    kind: NotificationKind,
    info: IncidentPushPayload,
  ): { title: string; body: string } {
    switch (kind) {
      case 'INCIDENT_ALARM_FIRE':
        if (info.triggerSource === IncidentTriggerSource.MANUAL_BUTTON) {
          return {
            title: `BÁO CHÁY THỦ CÔNG - ${info.deviceName}`,
            body: `Kích hoạt báo cháy và bơm nước trực tiếp tại ${info.deviceId}.`,
          };
        }
        return {
          title: `BÁO CHÁY KHẨN CẤP - ${info.deviceName}`,
          body: `Phát hiện cháy tại ${info.deviceId} (Lửa: ${info.peakFlame}, Gas: ${info.peakGas}).`,
        };
      case 'INCIDENT_ALARM_GAS':
        return {
          title: `RÒ RỈ KHÍ GAS - ${info.deviceName}`,
          body: `Phát hiện rò rỉ gas tại ${info.deviceId} (Gas: ${info.peakGas}).`,
        };
      case 'INCIDENT_WARNING':
        return {
          title: `Cảnh báo sớm - ${info.deviceName}`,
          body: `Nguy cơ cháy xảy ra tại ${info.deviceId}.`,
        };
      case 'INCIDENT_CLOSED':
        return {
          title: `Sự cố #${info.incidentId} đã kết thúc`,
          body: `Thiết bị ${info.deviceName} (${info.deviceId}) đã trở về trạng thái an toàn.`,
        };
      default:
        return {
          title: `Thông báo hệ thống - ${info.deviceName}`,
          body: `Cập nhật sự cố #${info.incidentId}.`,
        };
    }
  }

  /** HÀM 3: Gửi multicast tới danh sách FCM token đang hoạt động và tự dọn token hỏng */
  private async dispatchToActiveTokens(
    adminOnly: boolean,
    message: { title: string; body: string; data: Record<string, string> },
  ): Promise<void> {
    try {
      const rows = (await this.dataSource.query(
        adminOnly
          ? `SELECT t.token FROM fcm_tokens t
               JOIN users u ON u.user_id = t.user_id
              WHERE t.is_active = TRUE AND u.is_active = TRUE AND u.role = $1`
          : `SELECT t.token FROM fcm_tokens t
               JOIN users u ON u.user_id = t.user_id
              WHERE t.is_active = TRUE AND u.is_active = TRUE`,
        adminOnly ? [UserRole.ADMIN] : [],
      )) as Array<{ token: string }>;

      const tokens = rows.map((r) => r.token);
      if (tokens.length === 0) return;

      if (!this.messaging) {
        this.logger.log(
          `[FCM DRY-RUN] ${message.data.kind} -> ${tokens.length} token(s) | ${message.title}`,
        );
        return;
      }

      const res = await this.messaging.sendEachForMulticast({
        tokens,
        notification: { title: message.title, body: message.body },
        data: message.data,
        webpush: {
          headers: {
            Urgency: 'high',
            TTL: '300',
          },
          ...(message.data.url.startsWith('https://')
            ? { fcmOptions: { link: message.data.url } }
            : {}),
        },
      });

      const deadTokens: string[] = [];
      res.responses.forEach((r, idx) => {
        if (!r.success && r.error?.code && DEAD_TOKEN_CODES.has(r.error.code)) {
          deadTokens.push(tokens[idx]);
        }
      });

      if (deadTokens.length > 0) {
        await this.dataSource.query(
          `UPDATE fcm_tokens SET is_active = FALSE, updated_at = NOW() WHERE token = ANY($1::varchar[])`,
          [deadTokens],
        );
        this.logger.log(
          `Deactivated ${deadTokens.length} unregistered FCM token(s)`,
        );
      }

      this.logger.log(
        `FCM ${message.data.kind}: sent ${res.successCount}/${tokens.length} (failed=${res.failureCount})`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`FCM dispatch error (${message.data.kind}): ${msg}`);
    }
  }
}
