import { SensorReadingsService } from './sensor-readings.service.js';
export declare class SensorReadingsController {
    private readonly sensorReadingsService;
    constructor(sensorReadingsService: SensorReadingsService);
    getReadings(deviceId: string, limit?: string, from?: string, to?: string): Promise<{
        device_id: string;
        points: {
            reading_id: number;
            recorded_at: string;
            flame: number;
            smoke: number;
            gas: number;
            system_state: import("./enums/system-state.enum.js").SystemState;
            pump_on: boolean;
            alarm_on: boolean;
            mq_warmup: boolean;
            pump_limit: boolean;
        }[];
    }>;
}
