# 04. LƯỢC ĐỒ CƠ SỞ DỮ LIỆU POSTGRESQL (8 BẢNG)

_(Lược đồ tinh gọn cho Đồ án IoT — Dùng dấu thời gian `TIMESTAMPTZ` UTC do máy chủ gán, tách biệt bảng chuỗi thời gian chỉ ghi thêm với các bảng quản trị)_

---

## 1. Sơ đồ Thực thể — Liên kết (ER Diagram)

```mermaid
erDiagram
    USERS ||--o{ FCM_TOKENS : "đăng ký thiết bị nhận push"
    USERS ||--o{ REFRESH_TOKENS : "quản lý phiên đăng nhập"
    USERS ||--o{ DEVICE_COMMANDS : "gửi lệnh điều khiển"

    DEVICES ||--o| DEVICE_CONFIGS : "có cấu hình ngưỡng"
    DEVICES ||--o{ SENSOR_READINGS : "gửi dữ liệu telemetry"
    DEVICES ||--o{ DEVICE_COMMANDS : "thực thi lệnh"
    DEVICES ||--o{ INCIDENTS : "phát sinh sự cố"

    USERS {
        bigint user_id PK
        varchar username UK
        varchar role
        boolean is_active
    }
    FCM_TOKENS {
        bigint token_id PK
        bigint user_id FK
        varchar token UK
        boolean is_active
    }
    REFRESH_TOKENS {
        bigint token_id PK
        bigint user_id FK
        char token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }
    DEVICES {
        varchar device_id PK
        varchar device_type
        varchar zone_code
        varchar status
        timestamptz last_seen_at
    }
    DEVICE_CONFIGS {
        varchar device_id PK
        int flame_trigger_level
        int gas_threshold
        int confirm_cycles_n
    }
    SENSOR_READINGS {
        bigint reading_id PK
        varchar device_id FK
        timestamptz recorded_at
        varchar system_state
        boolean pump_on
    }
    DEVICE_COMMANDS {
        bigint command_id PK
        varchar device_id FK
        varchar command_type
        varchar status
    }
    INCIDENTS {
        bigint incident_id PK
        varchar device_id FK
        varchar incident_type
        varchar severity
        varchar status
    }
```

---

## 2. Định nghĩa chi tiết các bảng

### 1) `users` (Tài khoản người dùng)

| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `user_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` | Khóa chính người dùng |
| `username` | `VARCHAR(50)` | `UNIQUE, NOT NULL` | Tên đăng nhập |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Mã băm mật khẩu (`bcrypt`) |
| `full_name` | `VARCHAR(100)` | `NOT NULL` | Tên hiển thị |
| `role` | `VARCHAR(20)` | `NOT NULL, CHECK (role IN ('ADMIN','OPERATOR'))` | Vai trò phân quyền RBAC |
| `is_active` | `BOOLEAN` | `NOT NULL, DEFAULT TRUE` | Cờ kích hoạt đăng nhập & nhận push |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` | Thời điểm tạo tài khoản |

### 2) `fcm_tokens` (Mã thiết bị nhận Web Push FCM)

| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `token_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` | Khóa chính bản ghi token |
| `user_id` | `BIGINT` | `NOT NULL, FK → users(user_id) ON DELETE CASCADE` | Chủ sở hữu đang đăng nhập |
| `token` | `VARCHAR(512)` | `UNIQUE, NOT NULL` | Mã đăng ký Firebase Web Push |
| `device_label` | `VARCHAR(100)` | `NULL` | Nhãn trình duyệt/điện thoại (tùy chọn) |
| `is_active` | `BOOLEAN` | `NOT NULL, DEFAULT TRUE` | Đặt `FALSE` khi đăng xuất hoặc gặp lỗi `UNREGISTERED` từ FCM |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` | Thời điểm cập nhật gần nhất |

### 3) `devices` (Danh sách bo mạch IoT đã đăng ký)

| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `device_id` | `VARCHAR(50)` | `PK` | Phải trùng với MQTT `username` / mTLS `CN` (ví dụ `dk-01`) |
| `device_type` | `VARCHAR(20)` | `NOT NULL, CHECK (device_type IN ('CONTROLLER'))` | Loại bo mạch (`CONTROLLER`) |
| `device_name` | `VARCHAR(100)` | `NOT NULL` | Tên hiển thị thiết bị |
| `zone_code` | `VARCHAR(50)` | `NOT NULL` | Mã khu vực lắp đặt (ví dụ `zone-01`) |
| `status` | `VARCHAR(10)` | `NOT NULL, DEFAULT 'OFFLINE', CHECK (status IN ('ONLINE','OFFLINE'))` | Trạng thái kết nối trực tiếp |
| `last_seen_at` | `TIMESTAMPTZ` | `NULL` | Thời điểm nhận gói MQTT trực tiếp (không phải retained) gần nhất |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` | Thời điểm đăng ký thiết bị |

### 4) `device_configs` (Ngưỡng cảm biến & Thời gian bơm của bộ điều khiển)

| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định |
| :--- | :--- | :--- | :---: |
| `device_id` | `VARCHAR(50)` | `PK, FK → devices(device_id) ON DELETE CASCADE` | - |
| `flame_trigger_level` | `INT` | `NOT NULL, CHECK (BETWEEN 500 AND 4000)` | `2500` |
| `gas_threshold` | `INT` | `NOT NULL, CHECK (BETWEEN 300 AND 4000)` | `2200` |
| `confirm_cycles_n` | `INT` | `NOT NULL, CHECK (BETWEEN 3 AND 20)` | `5` |
| `max_pump_duration_sec` | `INT` | `NOT NULL, CHECK (BETWEEN 5 AND 300)` | `60` |
| `pump_hold_sec` | `INT` | `NOT NULL, CHECK (BETWEEN 0 AND 60)` | `5` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` | `NOW()` |

### 5) `sensor_readings` (Dữ liệu chuỗi thời gian — Chỉ ghi thêm)

| Cột | Kiểu dữ liệu | Ràng buộc |
| :--- | :--- | :--- |
| `reading_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` |
| `device_id` | `VARCHAR(50)` | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE` |
| `recorded_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` |
| `flame` | `INT` | `NOT NULL, CHECK (BETWEEN 0 AND 4095)` |
| `gas` | `INT` | `NOT NULL, CHECK (BETWEEN 0 AND 4095)` |
| `temperature` | `REAL` | `NULL` (Nhiệt độ môi trường DHT11 °C, chỉ để quan sát) |
| `humidity` | `REAL` | `NULL` (Độ ẩm tương đối DHT11 %RH, chỉ để quan sát) |
| `system_state` | `VARCHAR(20)` | `NOT NULL, CHECK (system_state IN ('NORMAL','WARNING','ALARM_GAS','ALARM_FIRE'))` |
| `pump_on` | `BOOLEAN` | `NOT NULL` |
| `alarm_on` | `BOOLEAN` | `NOT NULL` |
| `mq_warmup` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` |
| `pump_limit` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` |
| `manual_alarm` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` (Chốt báo cháy thủ công qua nút cứng `GPIO14` giữ 5s) |

- **Chỉ số kết hợp (Composite Index):** `INDEX idx_readings_device_time ON sensor_readings (device_id, recorded_at DESC)` — phục vụ truy vấn biểu đồ theo thiết bị & khoảng thời gian và truy vấn `DISTINCT ON (device_id)` lấy bản ghi mới nhất cho `/api/status`. Tự động xóa dữ liệu cũ hơn 30 ngày bởi cron job hằng ngày.

### 6) `incidents` (Lịch sử sự cố Cháy & Rò rỉ Khí Gas)

| Cột | Kiểu dữ liệu | Ràng buộc |
| :--- | :--- | :--- |
| `incident_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` |
| `device_id` | `VARCHAR(50)` | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE` |
| `incident_type` | `VARCHAR(20)` | `NOT NULL, CHECK (incident_type IN ('FIRE','GAS_LEAK'))` |
| `severity` | `VARCHAR(20)` | `NOT NULL, CHECK (severity IN ('WARNING','ALARM'))` |
| `status` | `VARCHAR(20)` | `NOT NULL, CHECK (status IN ('OPEN','CLOSED'))` |
| `trigger_source` | `VARCHAR(20)` | `NOT NULL, DEFAULT 'SENSOR', CHECK (trigger_source IN ('SENSOR','MANUAL_BUTTON'))` |
| `peak_flame` | `INT` | `NOT NULL, DEFAULT 0` |
| `peak_gas` | `INT` | `NOT NULL, DEFAULT 0` |
| `pump_activated` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` |
| `started_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` |
| `closed_at` | `TIMESTAMPTZ` | `NULL` |

- **Chỉ số duy nhất cục bộ (Partial Unique Index):** `CREATE UNIQUE INDEX uq_one_open_incident_per_device ON incidents (device_id) WHERE status = 'OPEN';` — bảo đảm tại mọi thời điểm mỗi thiết bị có tối đa 1 sự cố đang mở.

### 7) `device_commands` (Nhật ký lệnh điều khiển bơm & tắt còi từ xa)

| Cột | Kiểu dữ liệu | Ràng buộc |
| :--- | :--- | :--- |
| `command_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` |
| `device_id` | `VARCHAR(50)` | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE` |
| `issued_by_user_id` | `BIGINT` | `NULL, FK → users(user_id) ON DELETE SET NULL` |
| `command_type` | `VARCHAR(20)` | `NOT NULL, CHECK (command_type IN ('PUMP_ON','PUMP_OFF','SILENCE_ALARM'))` |
| `duration_sec` | `INT` | `NULL, CHECK (duration_sec IS NULL OR duration_sec BETWEEN 1 AND 60)` |
| `status` | `VARCHAR(20)` | `NOT NULL, CHECK (status IN ('PENDING','EXECUTED','REJECTED','TIMEOUT'))` |
| `reject_reason` | `VARCHAR(30)` | `NULL` |
| `issued_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` |
| `acked_at` | `TIMESTAMPTZ` | `NULL` |

- **Chỉ số duy nhất cục bộ:** `CREATE UNIQUE INDEX uq_one_pending_cmd_per_device ON device_commands (device_id) WHERE status = 'PENDING';` — chống gửi chồng lệnh khi thiết bị chưa kịp phản hồi.

### 8) `refresh_tokens` (Phiên đăng nhập xoay vòng bằng HttpOnly Cookie)

| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `token_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK` | Khóa chính bản ghi refresh token |
| `user_id` | `BIGINT` | `NOT NULL, FK → users(user_id) ON DELETE CASCADE` | Chủ sở hữu phiên đăng nhập |
| `token_hash` | `CHAR(64)` | `UNIQUE, NOT NULL` | Mã băm `SHA-256` của refresh token ngẫu nhiên |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Thời điểm hết hạn (mặc định 7 ngày) |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Ghi nhận khi xoay vòng, đăng xuất, đổi mật khẩu hoặc khóa tài khoản |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()` | Thời điểm tạo phiên |

- **Chỉ số:** `idx_refresh_tokens_user (user_id)`, `idx_refresh_tokens_expires (expires_at)` (tự động dọn dẹp token hết hạn/đã thu hồi lúc 3:00 sáng hằng ngày).
