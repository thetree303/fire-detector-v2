import { SystemState } from '../../sensor-readings/enums/system-state.enum.js';
export type FireTopicKind = 'telemetry' | 'event' | 'status' | 'cmd/ack';
export interface ParsedFireTopic {
    deviceId: string;
    kind: FireTopicKind;
}
export interface TelemetryPayload {
    v: 1;
    flame: number;
    smoke: number;
    gas: number;
    system_state: SystemState;
    pump_on: boolean;
    alarm_on: boolean;
    mq_warmup: boolean;
    pump_limit: boolean;
}
export interface EventPayload {
    v: 1;
    system_state: SystemState;
    flame: number;
    smoke: number;
    gas: number;
    pump_on: boolean;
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
export declare function parseFireTopic(topic: string): ParsedFireTopic | null;
export declare function parseTelemetryPayload(raw: string): TelemetryPayload | null;
export declare function parseEventPayload(raw: string): EventPayload | null;
export declare function parseStatusPayload(raw: string): StatusPayload | null;
export declare function parseCmdAckPayload(raw: string): CmdAckPayload | null;
