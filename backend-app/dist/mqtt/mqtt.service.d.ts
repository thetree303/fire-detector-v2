import { type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { type IClientPublishOptions } from 'mqtt';
import { MqttIngestService } from './mqtt-ingest.service.js';
export declare class MqttService implements OnModuleInit, OnModuleDestroy {
    private readonly ingestService;
    private readonly logger;
    private client;
    private connected;
    constructor(ingestService: MqttIngestService);
    onModuleInit(): void;
    onModuleDestroy(): void;
    isConnected(): boolean;
    publish(topic: string, payload: string, options?: IClientPublishOptions): Promise<void>;
}
