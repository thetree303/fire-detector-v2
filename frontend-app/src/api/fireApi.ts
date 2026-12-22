import axios from 'axios';
import { axiosClient } from './axiosClient';

export type UserRole = 'ADMIN' | 'OPERATOR';
export type DeviceType = 'CONTROLLER' | 'CAMERA';
export type SystemState = 'NORMAL' | 'WARNING' | 'ALARM_GAS' | 'ALARM_FIRE';
export type DeviceStatus = 'ONLINE' | 'OFFLINE';
export type IncidentType = 'FIRE' | 'GAS_LEAK';
export type IncidentSeverity = 'WARNING' | 'ALARM';
export type IncidentStatus = 'OPEN' | 'CLOSED';
export type IncidentTriggerSource = 'SENSOR' | 'MANUAL_BUTTON';
export type CommandType = 'PUMP_ON' | 'PUMP_OFF' | 'SILENCE_ALARM';
export type CommandStatus = 'PENDING' | 'EXECUTED' | 'REJECTED' | 'TIMEOUT';

export interface UserProfile {
  user_id: number;
  username: string;
  full_name: string;
  role: UserRole;
  created_at?: string;
}

export interface LoginResponse {
  token: string;
  user: UserProfile;
}

export interface LatestReading {
  recorded_at: string;
  flame: number;
  gas: number;
  temperature: number | null;
  humidity: number | null;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
  manual_alarm?: boolean;
  stale: boolean;
}

export interface DeviceStatusItem {
  device_id: string;
  device_type: DeviceType;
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
  trigger_source?: IncidentTriggerSource;
  peak_flame: number;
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
  gas: number;
  temperature: number | null;
  humidity: number | null;
  system_state: SystemState;
  pump_on: boolean;
  alarm_on: boolean;
  mq_warmup: boolean;
  pump_limit: boolean;
  manual_alarm?: boolean;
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
  issued_by_username?: string | null;
  issued_by_full_name?: string | null;
  command_type: CommandType;
  duration_sec: number | null;
  status: CommandStatus;
  reject_reason: string | null;
  issued_at: string;
  acked_at: string | null;
}

export interface CommandsListResponse {
  items: CommandItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface IssueCommandRequest {
  command_type: CommandType;
  duration_sec?: number;
}

export interface IssueCommandResponse {
  command_id: number;
  device_id: string;
  command_type: CommandType;
  duration_sec: number | null;
  status: CommandStatus;
  issued_at: string;
}

export interface DeviceConfig {
  device_id: string;
  flame_trigger_level: number;
  gas_threshold: number;
  confirm_cycles_n: number;
  max_pump_duration_sec: number;
  pump_hold_sec: number;
  updated_at: string;
}

export interface UpdateDeviceConfigRequest {
  flame_trigger_level: number;
  gas_threshold: number;
  confirm_cycles_n: number;
  max_pump_duration_sec: number;
  pump_hold_sec: number;
}

export interface UpdateDeviceConfigResponse extends DeviceConfig {
  mqtt_published: boolean;
}

export interface AdminDeviceItem {
  device_id: string;
  device_type: DeviceType;
  device_name: string;
  zone_code: string;
  status: DeviceStatus;
  last_seen_at: string | null;
  created_at: string;
}

export interface AdminDevicesListResponse {
  items: AdminDeviceItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface CreateDeviceRequest {
  device_id: string;
  device_type: DeviceType;
  device_name: string;
  zone_code: string;
}

export interface UpdateDeviceRequest {
  device_name?: string;
  zone_code?: string;
}

export interface CreateDeviceResponse {
  device_id: string;
  device_type: DeviceType;
  device_name: string;
  zone_code: string;
  status: DeviceStatus;
  api_token?: string;
}

export interface AdminUserItem {
  user_id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface AdminUsersListResponse {
  items: AdminUserItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface CreateUserRequest {
  username: string;
  password: string;
  full_name: string;
  role: UserRole;
}

export interface UpdateUserRequest {
  role?: UserRole;
  is_active?: boolean;
}

export interface IncidentDetailResponse {
  incident: IncidentItem;
  commands: CommandItem[];
}

export interface ParsedApiError {
  code: string | null;
  message: string;
  status: number | null;
}

export function extractApiError(err: unknown, fallback: string): ParsedApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? null;
    const rawError = (err.response?.data as { error?: { code?: unknown; message?: unknown } } | undefined)
      ?.error;
    const code = typeof rawError?.code === 'string' ? rawError.code : null;
    const message =
      typeof rawError?.message === 'string' && rawError.message.trim().length > 0
        ? rawError.message
        : fallback;
    return { code, message, status };
  }
  return {
    code: null,
    message: err instanceof Error && err.message ? err.message : fallback,
    status: null,
  };
}

export const fireApi = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const { data } = await axiosClient.post<LoginResponse>('/api/auth/login', {
      username,
      password,
    });
    return data;
  },

  async refresh(): Promise<LoginResponse> {
    const { data } = await axiosClient.post<LoginResponse>('/api/auth/refresh');
    return data;
  },

  async logout(): Promise<void> {
    await axiosClient.post('/api/auth/logout');
  },

  async updateMe(body: { username?: string; full_name?: string }): Promise<UserProfile> {
    const { data } = await axiosClient.patch<UserProfile>('/api/auth/me', body);
    return data;
  },

  async changePassword(current_password: string, new_password: string): Promise<void> {
    await axiosClient.post('/api/auth/change-password', {
      current_password,
      new_password,
    });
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
    device_id?: string;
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

  async issueCommand(
    deviceId: string,
    body: IssueCommandRequest,
  ): Promise<IssueCommandResponse> {
    const { data } = await axiosClient.post<IssueCommandResponse>(
      `/api/devices/${encodeURIComponent(deviceId)}/commands`,
      body,
    );
    return data;
  },

  async listCommands(params?: {
    device_id?: string;
    command_type?: CommandType;
    status?: CommandStatus;
    from?: string;
    to?: string;
    page?: number;
    page_size?: number;
  }): Promise<CommandsListResponse> {
    const { data } = await axiosClient.get<CommandsListResponse>('/api/commands', { params });
    return data;
  },

  async getCommand(commandId: number): Promise<CommandItem> {
    const { data } = await axiosClient.get<CommandItem>(`/api/commands/${commandId}`);
    return data;
  },

  async getDeviceConfig(deviceId: string): Promise<DeviceConfig> {
    const { data } = await axiosClient.get<DeviceConfig>(
      `/api/devices/${encodeURIComponent(deviceId)}/config`,
    );
    return data;
  },

  async updateDeviceConfig(
    deviceId: string,
    body: UpdateDeviceConfigRequest,
  ): Promise<UpdateDeviceConfigResponse> {
    const { data } = await axiosClient.put<UpdateDeviceConfigResponse>(
      `/api/devices/${encodeURIComponent(deviceId)}/config`,
      body,
    );
    return data;
  },

  async listDevices(params?: {
    search?: string;
    device_type?: DeviceType;
    status?: DeviceStatus;
    page?: number;
    page_size?: number;
  }): Promise<AdminDevicesListResponse> {
    const { data } = await axiosClient.get<AdminDevicesListResponse>('/api/devices', { params });
    return data;
  },

  async createDevice(body: CreateDeviceRequest): Promise<CreateDeviceResponse> {
    const { data } = await axiosClient.post<CreateDeviceResponse>('/api/devices', body);
    return data;
  },

  async updateDevice(
    deviceId: string,
    body: UpdateDeviceRequest,
  ): Promise<AdminDeviceItem> {
    const { data } = await axiosClient.patch<AdminDeviceItem>(
      `/api/devices/${encodeURIComponent(deviceId)}`,
      body,
    );
    return data;
  },

  async deleteDevice(deviceId: string): Promise<void> {
    await axiosClient.delete(`/api/devices/${encodeURIComponent(deviceId)}`);
  },

  async listUsers(params?: {
    search?: string;
    role?: UserRole;
    is_active?: boolean;
    page?: number;
    page_size?: number;
  }): Promise<AdminUsersListResponse> {
    const { data } = await axiosClient.get<AdminUsersListResponse>('/api/users', { params });
    return data;
  },

  async createUser(body: CreateUserRequest): Promise<AdminUserItem> {
    const { data } = await axiosClient.post<AdminUserItem>('/api/users', body);
    return data;
  },

  async updateUser(userId: number, body: UpdateUserRequest): Promise<AdminUserItem> {
    const { data } = await axiosClient.patch<AdminUserItem>(`/api/users/${userId}`, body);
    return data;
  },
};
