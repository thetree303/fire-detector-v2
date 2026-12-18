import { DataSource, Repository } from 'typeorm';
import { MqttService } from '../mqtt/mqtt.service.js';
import { DeviceCommand } from './device-command.entity.js';
import { Device } from './device.entity.js';
import type { IssueCommandDto } from './dto/issue-command.dto.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
export declare class CommandsService {
    private readonly dataSource;
    private readonly devicesRepo;
    private readonly commandsRepo;
    private readonly mqttService;
    private readonly logger;
    constructor(dataSource: DataSource, devicesRepo: Repository<Device>, commandsRepo: Repository<DeviceCommand>, mqttService: MqttService);
    issueCommand(deviceId: string, issuedByUserId: string, dto: IssueCommandDto): Promise<{
        command_id: number;
        device_id: string;
        command_type: CommandType;
        duration_sec: number | null;
        status: CommandStatus;
        issued_at: string;
    }>;
    getCommand(rawId: string): Promise<{
        command_id: number;
        device_id: string;
        issued_by_user_id: number | null;
        command_type: CommandType;
        duration_sec: number | null;
        status: CommandStatus;
        reject_reason: string | null;
        issued_at: string;
        acked_at: string | null;
    }>;
    sweepTimedOutCommands(): Promise<number>;
}
