import { IncidentTriggerSource } from '../../incidents/enums/incident.enum.js';
import { SystemState } from '../../sensor-readings/enums/system-state.enum.js';

export type FireTopicKind = 'telemetry' | 'event' | 'status' | 'cmd/ack';

export interface ParsedFireTopic {
  deviceId: string;
  kind: FireTopicKind;
}

export interface TelemetryPayload {
  v: 1;
  flame: number;
  gas: number;
  temperature: number | null;
  humidity: number | null;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
  manual_alarm: boolean;
}

export interface EventPayload {
  v: 1;
  system_state: SystemState;
  flame: number;
  gas: number;
  pump_on: boolean;
  trigger_source: IncidentTriggerSource;
}

export interface StatusPayload {
  v: 1;
  online: boolean;
  fw?: string;
  rssi?: number;
}

export interface CmdAckPayload {
  v: 1;
  command_id: number;
  result: 'EXECUTED' | 'REJECTED';
  reject_reason: string | null;
  pump_on: boolean;
  alarm_on: boolean;
}

const VALID_STATES = new Set<string>(Object.values(SystemState));

function isAdcInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 4095;
}

function isSystemState(val: unknown): val is SystemState {
  return typeof val === 'string' && VALID_STATES.has(val);
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function parseFireTopic(topic: string): ParsedFireTopic | null {
  const parts = topic.split('/');
  if (parts[0] !== 'fire' || !parts[1]) return null;
  const deviceId = parts[1];
  const rest = parts.slice(2).join('/');
  if (rest === 'telemetry' || rest === 'event' || rest === 'status' || rest === 'cmd/ack') {
    return { deviceId, kind: rest };
  }
  return null;
}

function parseOptionalFinite(val: unknown, min: number, max: number): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

export function parseTelemetryPayload(raw: string): TelemetryPayload | null {
  const obj = parseJsonObject(raw);
  if (!obj || obj.v !== 1) return null;
  if (
    !isAdcInt(obj.flame) ||
    !isAdcInt(obj.gas) ||
    !isSystemState(obj.system_state) ||
    typeof obj.pump_on !== 'boolean' ||
    typeof obj.alarm_on !== 'boolean' ||
    typeof obj.mq_warmup !== 'boolean' ||
    typeof obj.pump_limit !== 'boolean'
  ) {
    return null;
  }
  return {
    v: 1,
    flame: obj.flame,
    gas: obj.gas,
    temperature: parseOptionalFinite(obj.temperature, -40, 125),
    humidity: parseOptionalFinite(obj.humidity, 0, 100),
    system_state: obj.system_state,
    pump_on: obj.pump_on,
    alarm_on: obj.alarm_on,
    mq_warmup: obj.mq_warmup,
    pump_limit: obj.pump_limit,
    manual_alarm: obj.manual_alarm === true,
  };
}

export function parseEventPayload(raw: string): EventPayload | null {
  const obj = parseJsonObject(raw);
  if (!obj || obj.v !== 1) return null;
  if (
    !isSystemState(obj.system_state) ||
    !isAdcInt(obj.flame) ||
    !isAdcInt(obj.gas) ||
    typeof obj.pump_on !== 'boolean'
  ) {
    return null;
  }
  const triggerSource =
    obj.trigger_source === IncidentTriggerSource.MANUAL_BUTTON
      ? IncidentTriggerSource.MANUAL_BUTTON
      : IncidentTriggerSource.SENSOR;
  return {
    v: 1,
    system_state: obj.system_state,
    flame: obj.flame,
    gas: obj.gas,
    pump_on: obj.pump_on,
    trigger_source: triggerSource,
  };
}

export function parseStatusPayload(raw: string): StatusPayload | null {
  const obj = parseJsonObject(raw);
  if (!obj || obj.v !== 1 || typeof obj.online !== 'boolean') return null;
  return {
    v: 1,
    online: obj.online,
    fw: typeof obj.fw === 'string' ? obj.fw : undefined,
    rssi: typeof obj.rssi === 'number' ? obj.rssi : undefined,
  };
}

export function parseCmdAckPayload(raw: string): CmdAckPayload | null {
  const obj = parseJsonObject(raw);
  if (!obj || obj.v !== 1) return null;
  if (
    typeof obj.command_id !== 'number' ||
    !Number.isInteger(obj.command_id) ||
    obj.command_id < 1 ||
    (obj.result !== 'EXECUTED' && obj.result !== 'REJECTED') ||
    (obj.reject_reason !== null && typeof obj.reject_reason !== 'string') ||
    typeof obj.pump_on !== 'boolean' ||
    typeof obj.alarm_on !== 'boolean'
  ) {
    return null;
  }
  return {
    v: 1,
    command_id: obj.command_id,
    result: obj.result,
    reject_reason: obj.reject_reason,
    pump_on: obj.pump_on,
    alarm_on: obj.alarm_on,
  };
}
