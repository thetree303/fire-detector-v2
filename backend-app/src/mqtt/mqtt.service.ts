import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import mqtt, { type IClientPublishOptions, type MqttClient } from 'mqtt';
import { MqttIngestService } from './mqtt-ingest.service.js';

@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private client: MqttClient | null = null;
  private connected = false;

  constructor(private readonly ingestService: MqttIngestService) {}

  onModuleInit(): void {
    if (process.env.MQTT_DISABLED === 'true') {
      this.logger.log('MQTT client disabled via MQTT_DISABLED=true');
      return;
    }

    const brokerUrl = process.env.MQTT_BROKER_URL ?? 'mqtt://127.0.0.1:1883';
    const username = process.env.MQTT_USERNAME ?? 'backend';
    const password = process.env.MQTT_PASSWORD ?? 'backend_mqtt_pass';
    const clientId = process.env.MQTT_CLIENT_ID ?? 'fire-backend-main';

    this.client = mqtt.connect(brokerUrl, {
      clientId,
      username,
      password,
      clean: false,
      reconnectPeriod: 5000,
      keepalive: 30,
    });

    this.client.on('connect', () => {
      this.connected = true;
      this.logger.log(`Connected to MQTT broker at ${brokerUrl} as "${username}"`);
      this.client?.subscribe(
        {
          'fire/+/telemetry': { qos: 0 },
          'fire/+/event': { qos: 1 },
          'fire/+/status': { qos: 1 },
          'fire/+/cmd/ack': { qos: 1 },
        },
        (err) => {
          if (err) this.logger.error(`MQTT subscribe error: ${err.message}`);
          else this.logger.log('Subscribed to fire/+/{telemetry,event,status,cmd/ack}');
        },
      );
    });

    this.client.on('reconnect', () => {
      this.connected = false;
      this.logger.warn('Reconnecting to MQTT broker...');
    });

    this.client.on('close', () => {
      this.connected = false;
    });

    this.client.on('error', (err) => {
      this.logger.error(`MQTT client error: ${err.message}`);
    });

    this.client.on('message', (topic, message, packet) => {
      void this.ingestService
        .handleMessage(topic, message.toString('utf8'), Boolean(packet.retain))
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          this.logger.error(`Error handling MQTT message on "${topic}": ${msg}`);
        });
    });
  }

  onModuleDestroy(): void {
    if (this.client) {
      this.client.end(true);
      this.client = null;
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  publish(topic: string, payload: string, options?: IClientPublishOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.client || !this.connected) {
        reject(new Error('MQTT broker unavailable'));
        return;
      }
      this.client.publish(topic, payload, options ?? { qos: 1 }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}
