import { axiosClient } from './axiosClient';

export type UserRole = 'ADMIN' | 'OPERATOR';
export type SystemState = 'NORMAL' | 'WARNING' | 'ALARM_GAS' | 'ALARM_FIRE';
export type DeviceStatus = 'ONLINE' | 'OFFLINE';
export type IncidentType = 'FIRE' | 'GAS_LEAK';
export type IncidentSeverity = 'WARNING' | 'ALARM';
export type IncidentStatus = 'OPEN' | 'CLOSED';

export interface UserProfile {
  user_id: number;
  username: string;
  full_name: string;
  role: UserRole;
}

export interface LoginResponse {
  token: string;
  user: UserProfile;
}

export interface LatestReading {
  recorded_at: string;
  flame: number;
  smoke: number;
  gas: number;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
  stale: boolean;
}

export interface DeviceStatusItem {
  device_id: string;
  device_type: 'CONTROLLER' | 'CAMERA';
  device_name: string;
  zone_code: string;
  status: DeviceStatus;
  last_seen_at: string | null;
  latest_reading: LatestReading | null;
}

export interface IncidentItem {
  incident_id: number;
  device_id: string;
  incident_type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  peak_flame: number;
  peak_smoke: number;
  peak_gas: number;
  pump_activated: boolean;
  started_at: string;
  closed_at: string | null;
}

export interface SystemStatusResponse {
  devices: DeviceStatusItem[];
  open_incidents: IncidentItem[];
}

export interface ReadingPoint {
  reading_id: number;
  recorded_at: string;
  flame: number;
  smoke: number;
  gas: number;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
}

export interface ReadingsResponse {
  device_id: string;
  points: ReadingPoint[];
}

export interface IncidentsListResponse {
  items: IncidentItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface CommandItem {
  command_id: number;
  device_id: string;
  issued_by_user_id: number | null;
  command_type: 'PUMP_ON' | 'PUMP_OFF' | 'SILENCE_ALARM';
  duration_sec: number | null;
  status: 'PENDING' | 'EXECUTED' | 'REJECTED' | 'TIMEOUT';
  reject_reason: string | null;
  issued_at: string;
  acked_at: string | null;
}

export interface IncidentDetailResponse {
  incident: IncidentItem;
  commands: CommandItem[];
}

export const fireApi = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const { data } = await axiosClient.post<LoginResponse>('/api/auth/login', {
      username,
      password,
    });
    return data;
  },

  async getMe(): Promise<UserProfile> {
    const { data } = await axiosClient.get<UserProfile>('/api/auth/me');
    return data;
  },

  async registerFcmToken(token: string, deviceLabel: string): Promise<void> {
    await axiosClient.post('/api/fcm-tokens', { token, device_label: deviceLabel });
  },

  async revokeFcmToken(token: string): Promise<void> {
    await axiosClient.delete('/api/fcm-tokens', { data: { token } });
  },

  async getStatus(): Promise<SystemStatusResponse> {
    const { data } = await axiosClient.get<SystemStatusResponse>('/api/status');
    return data;
  },

  async getDeviceReadings(
    deviceId: string,
    params?: { limit?: number; from?: string; to?: string },
  ): Promise<ReadingsResponse> {
    const { data } = await axiosClient.get<ReadingsResponse>(
      `/api/devices/${encodeURIComponent(deviceId)}/readings`,
      { params },
    );
    return data;
  },

  async getIncidents(params?: {
    status?: IncidentStatus;
    incident_type?: IncidentType;
    page?: number;
    page_size?: number;
  }): Promise<IncidentsListResponse> {
    const { data } = await axiosClient.get<IncidentsListResponse>('/api/incidents', { params });
    return data;
  },

  async getIncidentDetail(incidentId: number | string): Promise<IncidentDetailResponse> {
    const { data } = await axiosClient.get<IncidentDetailResponse>(
      `/api/incidents/${encodeURIComponent(String(incidentId))}`,
    );
    return data;
  },
};
