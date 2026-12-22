import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { MqttService } from '../mqtt/mqtt.service.js';
import { CommandsService } from './commands.service.js';
import type { DeviceCommand } from './device-command.entity.js';
import type { Device } from './device.entity.js';
import { IssueCommandDto } from './dto/issue-command.dto.js';
import { CommandStatus, CommandType } from './enums/command.enum.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';

describe('CommandsService', () => {
  it('validates PUMP_ON duration via DTO, rejects OFFLINE devices, and publishes QoS 1 MQTT cmd', async () => {
    // 1. Kiểm tra DTO từ chối duration_sec > 60
    const invalidDto = plainToInstance(IssueCommandDto, {
      command_type: CommandType.PUMP_ON,
      duration_sec: 120,
    });
    const dtoErrors = await validate(invalidDto);
    expect(dtoErrors.length).toBeGreaterThan(0);

    const devicesRepo = {
      findOneBy: vi.fn().mockResolvedValue({
        deviceId: 'dk-01',
        deviceType: DeviceType.CONTROLLER,
        status: DeviceStatus.OFFLINE,
      }),
    };
    const commandsRepo = {
      insert: vi.fn().mockResolvedValue({ identifiers: [{ commandId: '10' }] }),
      update: vi.fn(),
    };
    const mqttService = {
      isConnected: vi.fn().mockReturnValue(true),
      publish: vi.fn().mockResolvedValue(undefined),
    };

    const service = new CommandsService(
      { query: vi.fn().mockResolvedValue([]) } as unknown as DataSource,
      devicesRepo as unknown as Repository<Device>,
      commandsRepo as unknown as Repository<DeviceCommand>,
      mqttService as unknown as MqttService,
    );

    // 2. Thiết bị OFFLINE -> 409 Conflict
    await expect(
      service.issueCommand('dk-01', '1', { command_type: CommandType.PUMP_ON, duration_sec: 15 }),
    ).rejects.toBeInstanceOf(ConflictException);

    // 3. Thiết bị ONLINE -> lưu PENDING và publish MQTT
    devicesRepo.findOneBy.mockResolvedValueOnce({
      deviceId: 'dk-01',
      deviceType: DeviceType.CONTROLLER,
      status: DeviceStatus.ONLINE,
    });
    const res = await service.issueCommand('dk-01', '1', {
      command_type: CommandType.PUMP_ON,
      duration_sec: 15,
    });

    expect(res.command_id).toBe(10);
    expect(res.status).toBe(CommandStatus.PENDING);
    expect(mqttService.publish).toHaveBeenCalledWith(
      'fire/dk-01/cmd',
      JSON.stringify({ v: 1, command_id: 10, command_type: 'PUMP_ON', duration_sec: 15 }),
      { qos: 1 },
    );
  });

  it('lists paginated commands with filters and issuer info from LEFT JOIN users', async () => {
    const issuedAt = new Date('2026-12-22T03:00:00.000Z');
    const ackedAt = new Date('2026-12-22T03:00:00.450Z');
    const qb = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([
        [
          {
            commandId: '42',
            deviceId: 'dk-01',
            issuedByUserId: '7',
            issuedByUser: { username: 'operator01', fullName: 'Nguyễn Văn A' },
            commandType: CommandType.PUMP_ON,
            durationSec: 15,
            status: CommandStatus.EXECUTED,
            rejectReason: null,
            issuedAt,
            ackedAt,
          },
        ],
        1,
      ]),
    };

    const service = new CommandsService(
      {} as DataSource,
      {} as Repository<Device>,
      { createQueryBuilder: vi.fn().mockReturnValue(qb) } as unknown as Repository<DeviceCommand>,
      {} as MqttService,
    );

    const res = await service.listCommands({
      device_id: ' dk-01 ',
      command_type: CommandType.PUMP_ON,
      status: CommandStatus.EXECUTED,
      page: 2,
      page_size: 10,
    });

    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('c.issuedByUser', 'u');
    expect(qb.andWhere).toHaveBeenCalledWith('c.deviceId = :deviceId', { deviceId: 'dk-01' });
    expect(qb.andWhere).toHaveBeenCalledWith('c.commandType = :commandType', {
      commandType: CommandType.PUMP_ON,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('c.status = :status', {
      status: CommandStatus.EXECUTED,
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(res).toEqual({
      items: [
        {
          command_id: 42,
          device_id: 'dk-01',
          issued_by_user_id: 7,
          issued_by_username: 'operator01',
          issued_by_full_name: 'Nguyễn Văn A',
          command_type: CommandType.PUMP_ON,
          duration_sec: 15,
          status: CommandStatus.EXECUTED,
          reject_reason: null,
          issued_at: issuedAt.toISOString(),
          acked_at: ackedAt.toISOString(),
        },
      ],
      total: 1,
      page: 2,
      page_size: 10,
    });
  });
});
