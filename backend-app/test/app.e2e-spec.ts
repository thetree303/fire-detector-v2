import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { HealthController } from '../src/health/health.controller.js';
import { MqttService } from '../src/mqtt/mqtt.service.js';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: DataSource, useValue: { query: vi.fn().mockResolvedValue([{ '?column?': 1 }]) } },
        { provide: MqttService, useValue: { isConnected: vi.fn().mockReturnValue(true) } },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('GET /api/health returns 200 when DB and MQTT are ok', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ db: 'ok', mqtt: 'ok' });
  });

  afterEach(async () => {
    await app.close();
  });
});
