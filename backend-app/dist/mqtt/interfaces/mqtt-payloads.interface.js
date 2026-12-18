import { SystemState } from '../../sensor-readings/enums/system-state.enum.js';
const VALID_STATES = new Set(Object.values(SystemState));
function isAdcInt(val) {
    return typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 4095;
}
function isSystemState(val) {
    return typeof val === 'string' && VALID_STATES.has(val);
}
function parseJsonObject(raw) {
    try {
        const parsed = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            return null;
        }
        return parsed;
    }
    catch {
        return null;
    }
}
export function parseFireTopic(topic) {
    const parts = topic.split('/');
    if (parts[0] !== 'fire' || !parts[1])
        return null;
    const deviceId = parts[1];
    const rest = parts.slice(2).join('/');
    if (rest === 'telemetry' || rest === 'event' || rest === 'status' || rest === 'cmd/ack') {
        return { deviceId, kind: rest };
    }
    return null;
}
export function parseTelemetryPayload(raw) {
    const obj = parseJsonObject(raw);
    if (!obj || obj.v !== 1)
        return null;
    if (!isAdcInt(obj.flame) ||
        !isAdcInt(obj.smoke) ||
        !isAdcInt(obj.gas) ||
        !isSystemState(obj.system_state) ||
        typeof obj.pump_on !== 'boolean' ||
        typeof obj.alarm_on !== 'boolean' ||
        typeof obj.mq_warmup !== 'boolean' ||
        typeof obj.pump_limit !== 'boolean') {
        return null;
    }
    return {
        v: 1,
        flame: obj.flame,
        smoke: obj.smoke,
        gas: obj.gas,
        system_state: obj.system_state,
        pump_on: obj.pump_on,
        alarm_on: obj.alarm_on,
        mq_warmup: obj.mq_warmup,
        pump_limit: obj.pump_limit,
    };
}
export function parseEventPayload(raw) {
    const obj = parseJsonObject(raw);
    if (!obj || obj.v !== 1)
        return null;
    if (!isSystemState(obj.system_state) ||
        !isAdcInt(obj.flame) ||
        !isAdcInt(obj.smoke) ||
        !isAdcInt(obj.gas) ||
        typeof obj.pump_on !== 'boolean') {
        return null;
    }
    return {
        v: 1,
        system_state: obj.system_state,
        flame: obj.flame,
        smoke: obj.smoke,
        gas: obj.gas,
        pump_on: obj.pump_on,
    };
}
export function parseStatusPayload(raw) {
    const obj = parseJsonObject(raw);
    if (!obj || obj.v !== 1 || typeof obj.online !== 'boolean')
        return null;
    return {
        v: 1,
        online: obj.online,
        fw: typeof obj.fw === 'string' ? obj.fw : undefined,
        rssi: typeof obj.rssi === 'number' ? obj.rssi : undefined,
    };
}
export function parseCmdAckPayload(raw) {
    const obj = parseJsonObject(raw);
    if (!obj || obj.v !== 1)
        return null;
    if (typeof obj.command_id !== 'number' ||
        !Number.isInteger(obj.command_id) ||
        obj.command_id < 1 ||
        (obj.result !== 'EXECUTED' && obj.result !== 'REJECTED') ||
        (obj.reject_reason !== null && typeof obj.reject_reason !== 'string') ||
        typeof obj.pump_on !== 'boolean' ||
        typeof obj.alarm_on !== 'boolean') {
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
//# sourceMappingURL=mqtt-payloads.interface.js.map