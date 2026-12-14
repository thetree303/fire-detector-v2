import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { MqttService } from '../mqtt/mqtt.service.js';
import { HealthController } from './health.controller.js';

function createMockRes() {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  return { res: { status } as unknown as Response, status, json };
}

describe('HealthController', () => {
  it('returns 200 when both PostgreSQL and MQTT are healthy', async () => {
    const dataSource = { query: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const mqttService = { isConnected: vi.fn().mockReturnValue(true) };
    const controller = new HealthController(
      dataSource as unknown as DataSource,
      mqttService as unknown as MqttService,
    );

    const { res, status, json } = createMockRes();
    await controller.check(res);

    expect(status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(json).toHaveBeenCalledWith({ db: 'ok', mqtt: 'ok' });
  });

  it('returns 503 when MQTT is disconnected', async () => {
    const dataSource = { query: vi.fn().mockResolvedValue([]) };
    const mqttService = { isConnected: vi.fn().mockReturnValue(false) };
    const controller = new HealthController(
      dataSource as unknown as DataSource,
      mqttService as unknown as MqttService,
    );

    const { res, status, json } = createMockRes();
    await controller.check(res);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(json).toHaveBeenCalledWith({ db: 'ok', mqtt: 'disconnected' });
  });
});
