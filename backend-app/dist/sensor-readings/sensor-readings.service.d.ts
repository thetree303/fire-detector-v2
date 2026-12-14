import { type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
export declare class SensorReadingsService implements OnModuleInit, OnModuleDestroy {
    private readonly dataSource;
    private readonly logger;
    private timer;
    constructor(dataSource: DataSource);
    onModuleInit(): void;
    onModuleDestroy(): void;
    cleanupOldReadings(): Promise<number>;
}
