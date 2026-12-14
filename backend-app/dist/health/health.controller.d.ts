import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { MqttService } from '../mqtt/mqtt.service.js';
export declare class HealthController {
    private readonly dataSource;
    private readonly mqttService;
    constructor(dataSource: DataSource, mqttService: MqttService);
    check(res: Response): Promise<void>;
}
