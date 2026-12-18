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
});
