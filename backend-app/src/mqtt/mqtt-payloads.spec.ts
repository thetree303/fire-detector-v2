import { describe, expect, it } from 'vitest';
import { IncidentTriggerSource } from '../incidents/enums/incident.enum.js';
import { SystemState } from '../sensor-readings/enums/system-state.enum.js';
import {
  parseEventPayload,
  parseFireTopic,
  parseStatusPayload,
  parseTelemetryPayload,
} from './interfaces/mqtt-payloads.interface.js';

describe('mqtt-payloads', () => {
  it('extracts deviceId and kind strictly from fire/{id}/... topic', () => {
    expect(parseFireTopic('fire/dk-01/telemetry')).toEqual({
      deviceId: 'dk-01',
      kind: 'telemetry',
    });
    expect(parseFireTopic('fire/dk-01/event')).toEqual({ deviceId: 'dk-01', kind: 'event' });
    expect(parseFireTopic('fire/dk-01/status')).toEqual({ deviceId: 'dk-01', kind: 'status' });
    expect(parseFireTopic('fire/dk-01/cmd/ack')).toEqual({ deviceId: 'dk-01', kind: 'cmd/ack' });
    expect(parseFireTopic('other/dk-01/telemetry')).toBeNull();
    expect(parseFireTopic('fire//telemetry')).toBeNull();
    expect(parseFireTopic('fire/dk-01/unknown')).toBeNull();
  });

  it('validates canonical v:1 telemetry payload and rejects malformed ones', () => {
    const valid = JSON.stringify({
      v: 1,
      flame: 120,
      gas: 390,
      temperature: 28.5,
      humidity: 65.0,
      system_state: 'NORMAL',
      pump_on: false,
      alarm_on: false,
      mq_warmup: false,
      pump_limit: false,
    });
    expect(parseTelemetryPayload(valid)).toEqual({
      v: 1,
      flame: 120,
      gas: 390,
      temperature: 28.5,
      humidity: 65.0,
      system_state: SystemState.NORMAL,
      pump_on: false,
      alarm_on: false,
      mq_warmup: false,
      pump_limit: false,
      manual_alarm: false,
    });

    const validManual = JSON.stringify({
      v: 1,
      flame: 120,
      gas: 390,
      temperature: 28.5,
      humidity: 65.0,
      system_state: 'ALARM_FIRE',
      pump_on: true,
      alarm_on: true,
      mq_warmup: false,
      pump_limit: false,
      manual_alarm: true,
    });
    expect(parseTelemetryPayload(validManual)?.manual_alarm).toBe(true);

    expect(parseTelemetryPayload('{"v":2}')).toBeNull();
    expect(
      parseTelemetryPayload(
        JSON.stringify({
          v: 1,
          flame: 5000,
          gas: 390,
          temperature: null,
          humidity: null,
          system_state: 'NORMAL',
          pump_on: false,
          alarm_on: false,
          mq_warmup: false,
          pump_limit: false,
        }),
      ),
    ).toBeNull();
    expect(parseTelemetryPayload('not-json')).toBeNull();
  });

  it('validates canonical v:1 event and status payloads', () => {
    expect(
      parseEventPayload(
        JSON.stringify({
          v: 1,
          system_state: 'ALARM_FIRE',
          flame: 3200,
          gas: 480,
          pump_on: true,
        }),
      ),
    ).toEqual({
      v: 1,
      system_state: 'ALARM_FIRE',
      flame: 3200,
      gas: 480,
      pump_on: true,
      trigger_source: IncidentTriggerSource.SENSOR,
    });

    expect(
      parseEventPayload(
        JSON.stringify({
          v: 1,
          system_state: 'ALARM_FIRE',
          flame: 50,
          gas: 120,
          pump_on: true,
          trigger_source: 'MANUAL_BUTTON',
        }),
      )?.trigger_source,
    ).toBe(IncidentTriggerSource.MANUAL_BUTTON);

    expect(
      parseEventPayload(
        '{"v":1,"system_state":"COOLDOWN","flame":0,"gas":0,"pump_on":false}',
      ),
    ).toBeNull();

    expect(parseStatusPayload('{"v":1,"online":true,"fw":"1.0.0","rssi":-60}')).toEqual({
      v: 1,
      online: true,
      fw: '1.0.0',
      rssi: -60,
    });
    expect(parseStatusPayload('{"v":1,"online":false}')).toEqual({
      v: 1,
      online: false,
      fw: undefined,
      rssi: undefined,
    });
    expect(parseStatusPayload('{"online":true}')).toBeNull();
  });
});
