import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
  forwardRef,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { extractReturningRows } from '../common/utils/pg-returning.util.js';
import { MqttService } from '../mqtt/mqtt.service.js';
import { DeviceCommand } from './device-command.entity.js';
import { Device } from './device.entity.js';
import type { IssueCommandDto } from './dto/issue-command.dto.js';
import type { ListCommandsQueryDto } from './dto/list-commands-query.dto.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

@Injectable()
export class CommandsService {
  private readonly logger = new Logger(CommandsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(DeviceCommand) private readonly commandsRepo: Repository<DeviceCommand>,
    @Inject(forwardRef(() => MqttService)) private readonly mqttService: MqttService,
  ) {}

  /** HÀM 1: Gửi lệnh điều khiển từ xa (PUMP_ON / PUMP_OFF / SILENCE_ALARM) tới ESP32 qua MQTT */
  async issueCommand(deviceId: string, issuedByUserId: string, dto: IssueCommandDto) {
    // 1. Kiểm tra thiết bị tồn tại, là CONTROLLER, đang ONLINE và MQTT đã kết nối
    const device = await this.devicesRepo.findOneBy({ deviceId });
    if (!device) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: `Device "${deviceId}" not found`,
      });
    }
    if (device.deviceType !== DeviceType.CONTROLLER) {
      throw new UnprocessableEntityException({
        code: 'UNSUPPORTED_DEVICE',
        message: 'Commands are only supported on CONTROLLER devices',
      });
    }
    if (device.status !== DeviceStatus.ONLINE) {
      throw new ConflictException({
        code: 'DEVICE_OFFLINE',
        message: `Device "${deviceId}" is currently OFFLINE`,
      });
    }
    if (!this.mqttService.isConnected()) {
      throw new ServiceUnavailableException({
        code: 'BROKER_UNAVAILABLE',
        message: 'MQTT broker is currently unavailable',
      });
    }

    const durationSec = dto.command_type === CommandType.PUMP_ON ? (dto.duration_sec ?? null) : null;
    const issuedAt = new Date();

    // 2. Lưu bản ghi lệnh trạng thái PENDING (DB có unique index đảm bảo chỉ 1 lệnh PENDING/thiết bị)
    let commandId: string;
    try {
      const inserted = await this.commandsRepo.insert({
        deviceId,
        issuedByUserId,
        commandType: dto.command_type,
        durationSec,
        status: CommandStatus.PENDING,
        rejectReason: null,
        issuedAt,
        ackedAt: null,
      });
      commandId = String(inserted.identifiers[0]?.commandId ?? '');
    } catch (err) {
      const pgCode =
        err instanceof QueryFailedError
          ? (err.driverError as { code?: string } | undefined)?.code
          : undefined;
      if (pgCode === '23505') {
        throw new ConflictException({
          code: 'COMMAND_IN_PROGRESS',
          message: `Another PENDING command is already in progress for "${deviceId}"`,
        });
      }
      throw err;
    }

    // 3. Publish lệnh xuống MQTT topic fire/{deviceId}/cmd (QoS 1)
    const mqttPayload = JSON.stringify({
      v: 1,
      command_id: Number(commandId),
      command_type: dto.command_type,
      duration_sec: durationSec,
    });

    try {
      await this.mqttService.publish(`fire/${deviceId}/cmd`, mqttPayload, { qos: 1 });
    } catch {
      await this.commandsRepo.update(
        { commandId },
        { status: CommandStatus.TIMEOUT, rejectReason: 'BROKER_UNAVAILABLE' },
      );
      throw new ServiceUnavailableException({
        code: 'BROKER_UNAVAILABLE',
        message: 'Failed to publish command to MQTT broker',
      });
    }

    return {
      command_id: Number(commandId),
      device_id: deviceId,
      command_type: dto.command_type,
      duration_sec: durationSec,
      status: CommandStatus.PENDING,
      issued_at: issuedAt.toISOString(),
    };
  }

  private serializeCommand(cmd: DeviceCommand) {
    return {
      command_id: Number(cmd.commandId),
      device_id: cmd.deviceId,
      issued_by_user_id: cmd.issuedByUserId ? Number(cmd.issuedByUserId) : null,
      issued_by_username: cmd.issuedByUser?.username ?? null,
      issued_by_full_name: cmd.issuedByUser?.fullName ?? null,
      command_type: cmd.commandType,
      duration_sec: cmd.durationSec,
      status: cmd.status,
      reject_reason: cmd.rejectReason,
      issued_at: cmd.issuedAt.toISOString(),
      acked_at: cmd.ackedAt ? cmd.ackedAt.toISOString() : null,
    };
  }

  /** HÀM 2: Liệt kê lịch sử lệnh điều khiển có lọc và phân trang (ADMIN & OPERATOR dùng chung) */
  async listCommands(query: ListCommandsQueryDto = {}) {
    const page = query.page ?? 1;
    const pageSize = query.page_size ?? 20;

    const qb = this.commandsRepo
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.issuedByUser', 'u');

    const deviceId = query.device_id?.trim();
    if (deviceId) {
      qb.andWhere('c.deviceId = :deviceId', { deviceId });
    }
    if (query.command_type) {
      qb.andWhere('c.commandType = :commandType', { commandType: query.command_type });
    }
    if (query.status) {
      qb.andWhere('c.status = :status', { status: query.status });
    }
    if (query.from) {
      qb.andWhere('c.issuedAt >= :from', { from: new Date(query.from) });
    }
    if (query.to) {
      qb.andWhere('c.issuedAt <= :to', { to: new Date(query.to) });
    }

    const [items, total] = await qb
      .orderBy('c.issuedAt', 'DESC')
      .addOrderBy('c.commandId', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return {
      items: items.map((cmd) => this.serializeCommand(cmd)),
      total,
      page,
      page_size: pageSize,
    };
  }

  /** HÀM 3: Tra cứu trạng thái lệnh (PENDING / EXECUTED / REJECTED / TIMEOUT) để PWA poll */
  async getCommand(rawId: string) {
    if (!/^\d+$/.test(rawId)) {
      throw new BadRequestException({
        code: 'INVALID_ID',
        message: 'command_id must be a positive integer',
      });
    }

    const cmd = await this.commandsRepo.findOne({
      where: { commandId: rawId },
      relations: { issuedByUser: true },
    });
    if (!cmd) {
      throw new NotFoundException({
        code: 'COMMAND_NOT_FOUND',
        message: `Command #${rawId} not found`,
      });
    }

    return this.serializeCommand(cmd);
  }

  /** JOB ĐỊNH KỲ (mỗi 2 giây): Đánh dấu TIMEOUT cho lệnh PENDING quá 10 giây không có phản hồi ACK */
  @Interval(2000)
  async sweepTimedOutCommands(): Promise<number> {
    const raw: unknown = await this.dataSource.query(
      `UPDATE device_commands
          SET status = 'TIMEOUT'
        WHERE status = 'PENDING'
          AND issued_at < NOW() - INTERVAL '10 seconds'
       RETURNING command_id, device_id`,
    );
    const rows = extractReturningRows<{ command_id: string; device_id: string }>(raw);

    if (rows.length > 0) {
      this.logger.warn(`Marked ${rows.length} unacknowledged command(s) as TIMEOUT`);
    }
    return rows.length;
  }
}
