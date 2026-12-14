import { User } from '../users/user.entity.js';
import { Device } from './device.entity.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
export declare class DeviceCommand {
    commandId: string;
    deviceId: string;
    issuedByUserId: string | null;
    commandType: CommandType;
    durationSec: number | null;
    status: CommandStatus;
    rejectReason: string | null;
    issuedAt: Date;
    ackedAt: Date | null;
    device: Device;
    issuedByUser?: User | null;
}
