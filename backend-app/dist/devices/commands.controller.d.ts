import type { AuthenticatedUser } from '../auth/interfaces/jwt-payload.interface.js';
import { CommandsService } from './commands.service.js';
import { IssueCommandDto } from './dto/issue-command.dto.js';
export declare class CommandsController {
    private readonly commandsService;
    constructor(commandsService: CommandsService);
    issueCommand(deviceId: string, user: AuthenticatedUser, dto: IssueCommandDto): Promise<{
        command_id: number;
        device_id: string;
        command_type: import("./enums/command.enum.js").CommandType;
        duration_sec: number | null;
        status: import("./enums/command.enum.js").CommandStatus;
        issued_at: string;
    }>;
    getCommand(commandId: string): Promise<{
        command_id: number;
        device_id: string;
        issued_by_user_id: number | null;
        command_type: import("./enums/command.enum.js").CommandType;
        duration_sec: number | null;
        status: import("./enums/command.enum.js").CommandStatus;
        reject_reason: string | null;
        issued_at: string;
        acked_at: string | null;
    }>;
}
