var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var MqttService_1;
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import mqtt from 'mqtt';
import { MqttIngestService } from './mqtt-ingest.service.js';
let MqttService = MqttService_1 = class MqttService {
    config;
    ingestService;
    logger = new Logger(MqttService_1.name);
    client = null;
    connected = false;
    constructor(config, ingestService) {
        this.config = config;
        this.ingestService = ingestService;
    }
    onModuleInit() {
        if (this.config.get('MQTT_DISABLED') === 'true') {
            this.logger.log('MQTT client disabled via MQTT_DISABLED=true');
            return;
        }
        const brokerUrl = this.config.get('MQTT_BROKER_URL', 'mqtt://127.0.0.1:1883');
        const username = this.config.get('MQTT_USERNAME', 'backend');
        const password = this.config.get('MQTT_PASSWORD', 'backend_mqtt_pass');
        const clientId = this.config.get('MQTT_CLIENT_ID', 'fire-backend-main');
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
            this.client?.subscribe({
                'fire/+/telemetry': { qos: 0 },
                'fire/+/event': { qos: 1 },
                'fire/+/status': { qos: 1 },
                'fire/+/cmd/ack': { qos: 1 },
            }, (err) => {
                if (err)
                    this.logger.error(`MQTT subscribe error: ${err.message}`);
                else
                    this.logger.log('Subscribed to fire/+/{telemetry,event,status,cmd/ack}');
            });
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
                .catch((err) => {
                const msg = err instanceof Error ? err.message : String(err);
                this.logger.error(`Error handling MQTT message on "${topic}": ${msg}`);
            });
        });
    }
    onModuleDestroy() {
        if (this.client) {
            this.client.end(true);
            this.client = null;
            this.connected = false;
        }
    }
    isConnected() {
        return this.connected;
    }
    publish(topic, payload, options) {
        return new Promise((resolve, reject) => {
            if (!this.client || !this.connected) {
                reject(new Error('MQTT broker unavailable'));
                return;
            }
            this.client.publish(topic, payload, options ?? { qos: 1 }, (err) => {
                if (err)
                    reject(err);
                else
                    resolve();
            });
        });
    }
};
MqttService = MqttService_1 = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [ConfigService,
        MqttIngestService])
], MqttService);
export { MqttService };
//# sourceMappingURL=mqtt.service.js.map