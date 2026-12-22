# 04. POSTGRESQL DATABASE SCHEMA (6 CORE TABLES + 1 OPTIONAL P2 TABLE)

_(Streamlined Course-Project Schema - Server-assigned `TIMESTAMPTZ` UTC timestamps, zero redundant outbox/version tables)_

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ FCM_TOKENS : "registers push devices"
    USERS ||--o{ DEVICE_COMMANDS : "issues"

    DEVICES ||--o| DEVICE_CONFIGS : "has thresholds"
    DEVICES ||--o{ SENSOR_READINGS : "streams telemetry"
    DEVICES ||--o{ DEVICE_COMMANDS : "executes"
    DEVICES ||--o{ INCIDENTS : "triggers"
    INCIDENTS ||--o{ INCIDENT_MEDIA : "has photos (P2)"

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
    INCIDENT_MEDIA {
        bigint media_id PK
        bigint incident_id FK
        int sequence_no
        varchar file_path
    }
```

---

## 2. Core Table Definitions (`P0` & `P1`)

### 1) `users` (User Accounts)

| Column          | Type                                  | Constraints                                      | Description              |
| :-------------- | :------------------------------------ | :----------------------------------------------- | :----------------------- |
| `user_id`       | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                             | User primary key         |
| `username`      | `VARCHAR(50)`                         | `UNIQUE, NOT NULL`                               | Login username           |
| `password_hash` | `VARCHAR(255)`                        | `NOT NULL`                                       | `bcrypt` / `argon2` hash |
| `full_name`     | `VARCHAR(100)`                        | `NOT NULL`                                       | Display name             |
| `role`          | `VARCHAR(20)`                         | `NOT NULL, CHECK (role IN ('ADMIN','OPERATOR'))` | Access role              |
| `is_active`     | `BOOLEAN`                             | `NOT NULL, DEFAULT TRUE`                         | Active login & push flag |
| `created_at`    | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                        | Creation timestamp       |

### 2) `fcm_tokens` (Web Push Device Tokens)

| Column         | Type                                  | Constraints                                       | Description                                       |
| :------------- | :------------------------------------ | :------------------------------------------------ | :------------------------------------------------ |
| `token_id`     | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                              | Token primary key                                 |
| `user_id`      | `BIGINT`                              | `NOT NULL, FK → users(user_id) ON DELETE CASCADE` | Current logged-in owner                           |
| `token`        | `VARCHAR(512)`                        | `UNIQUE, NOT NULL`                                | Firebase Web Push registration token              |
| `device_label` | `VARCHAR(100)`                        | `NULL`                                            | Optional browser/phone label                      |
| `is_active`    | `BOOLEAN`                             | `NOT NULL, DEFAULT TRUE`                          | Set `FALSE` on logout or FCM `UNREGISTERED` error |
| `updated_at`   | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                         | Last refresh timestamp                            |

### 3) `devices` (Registered IoT Boards)

| Column           | Type           | Constraints                                                           | Description                                             |
| :--------------- | :------------- | :-------------------------------------------------------------------- | :------------------------------------------------------ |
| `device_id`      | `VARCHAR(50)`  | `PK`                                                                  | Must match MQTT `username` (e.g., `dk-01`, `cam-01`)    |
| `device_type`    | `VARCHAR(20)`  | `NOT NULL, CHECK (device_type IN ('CONTROLLER','CAMERA'))`            | Board role                                              |
| `device_name`    | `VARCHAR(100)` | `NOT NULL`                                                            | Display label                                           |
| `zone_code`      | `VARCHAR(50)`  | `NOT NULL`                                                            | Zone identifier (e.g., `zone-01`)                       |
| `status`         | `VARCHAR(10)`  | `NOT NULL, DEFAULT 'OFFLINE', CHECK (status IN ('ONLINE','OFFLINE'))` | Live connectivity state                                 |
| `last_seen_at`   | `TIMESTAMPTZ`  | `NULL`                                                                | Timestamp of latest live (non-retained) MQTT packet     |
| `api_token_hash` | `CHAR(64)`     | `NULL`                                                                | Optional `SHA-256` token hash for `ESP32-CAM` HTTP auth |
| `created_at`     | `TIMESTAMPTZ`  | `NOT NULL, DEFAULT NOW()`                                             | Provisioning timestamp                                  |

### 4) `device_configs` (Controller Thresholds & Pump Timers)

| Column                  | Type          | Constraints                                     | Default |
| :---------------------- | :------------ | :---------------------------------------------- | :-----: |
| `device_id`             | `VARCHAR(50)` | `PK, FK → devices(device_id) ON DELETE CASCADE` |    -    |
| `flame_trigger_level`   | `INT`         | `NOT NULL, CHECK (BETWEEN 500 AND 4000)`        | `2500`  |
| `gas_threshold`         | `INT`         | `NOT NULL, CHECK (BETWEEN 300 AND 4000)`        | `2200`  |
| `confirm_cycles_n`      | `INT`         | `NOT NULL, CHECK (BETWEEN 3 AND 20)`            |   `5`   |
| `max_pump_duration_sec` | `INT`         | `NOT NULL, CHECK (BETWEEN 5 AND 300)`           |  `60`   |
| `pump_hold_sec`         | `INT`         | `NOT NULL, CHECK (BETWEEN 0 AND 60)`            |   `5`   |
| `updated_at`            | `TIMESTAMPTZ` | `NOT NULL, DEFAULT NOW()`                       | `NOW()` |

### 5) `sensor_readings` (Time-Series Telemetry)

| Column         | Type                                  | Constraints                                                                       |
| :------------- | :------------------------------------ | :-------------------------------------------------------------------------------- |
| `reading_id`   | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                              |
| `device_id`    | `VARCHAR(50)`                         | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE`                             |
| `recorded_at`  | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                                                         |
| `flame`        | `INT`                                 | `NOT NULL, CHECK (BETWEEN 0 AND 4095)`                                            |
| `gas`          | `INT`                                 | `NOT NULL, CHECK (BETWEEN 0 AND 4095)`                                            |
| `temperature`  | `REAL`                                | `NULL` (DHT11 ambient temperature °C, informational only)                         |
| `humidity`     | `REAL`                                | `NULL` (DHT11 ambient relative humidity %RH, informational only)                  |
| `system_state` | `VARCHAR(20)`                         | `NOT NULL, CHECK (system_state IN ('NORMAL','WARNING','ALARM_GAS','ALARM_FIRE'))` |
| `pump_on`      | `BOOLEAN`                             | `NOT NULL`                                                                        |
| `alarm_on`     | `BOOLEAN`                             | `NOT NULL`                                                                        |
| `mq_warmup`    | `BOOLEAN`                             | `NOT NULL, DEFAULT FALSE`                                                         |
| `pump_limit`   | `BOOLEAN`                             | `NOT NULL, DEFAULT FALSE`                                                         |
| `manual_alarm` | `BOOLEAN`                             | `NOT NULL, DEFAULT FALSE` (latched via physical `GPIO14` 5s-hold alarm button)    |

- **Index:** `INDEX idx_readings_device_time ON sensor_readings (device_id, recorded_at DESC)` (auto-cleaned after 30 days by a daily timer).

### 6) `incidents` (Fire & Gas Leak Incident History)

| Column           | Type                                  | Constraints                                              |
| :--------------- | :------------------------------------ | :------------------------------------------------------- |
| `incident_id`    | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                     |
| `device_id`      | `VARCHAR(50)`                         | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE`    |
| `incident_type`  | `VARCHAR(20)`                         | `NOT NULL, CHECK (incident_type IN ('FIRE','GAS_LEAK'))` |
| `severity`       | `VARCHAR(20)`                         | `NOT NULL, CHECK (severity IN ('WARNING','ALARM'))`      |
| `status`         | `VARCHAR(20)`                         | `NOT NULL, CHECK (status IN ('OPEN','CLOSED'))`                      |
| `trigger_source` | `VARCHAR(20)`                         | `NOT NULL, DEFAULT 'SENSOR', CHECK (trigger_source IN ('SENSOR','MANUAL_BUTTON'))` |
| `peak_flame`     | `INT`                                 | `NOT NULL, DEFAULT 0`                                    |
| `peak_gas`       | `INT`                                 | `NOT NULL, DEFAULT 0`                                    |
| `pump_activated` | `BOOLEAN`                             | `NOT NULL, DEFAULT FALSE`                                |
| `started_at`     | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                                |
| `closed_at`      | `TIMESTAMPTZ`                         | `NULL`                                                   |

- **Partial Unique Index:** `CREATE UNIQUE INDEX uq_one_open_incident_per_device ON incidents (device_id) WHERE status = 'OPEN';` (guarantees at most 1 open incident per controller at any time).

### 7) `device_commands` (Remote Pump & Silence Commands - `P1`)

| Column              | Type                                  | Constraints                                                                |
| :------------------ | :------------------------------------ | :------------------------------------------------------------------------- |
| `command_id`        | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                       |
| `device_id`         | `VARCHAR(50)`                         | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE`                      |
| `issued_by_user_id` | `BIGINT`                              | `NULL, FK → users(user_id) ON DELETE SET NULL`                             |
| `command_type`      | `VARCHAR(20)`                         | `NOT NULL, CHECK (command_type IN ('PUMP_ON','PUMP_OFF','SILENCE_ALARM'))` |
| `duration_sec`      | `INT`                                 | `NULL, CHECK (duration_sec IS NULL OR duration_sec BETWEEN 1 AND 60)`      |
| `status`            | `VARCHAR(20)`                         | `NOT NULL, CHECK (status IN ('PENDING','EXECUTED','REJECTED','TIMEOUT'))`  |
| `reject_reason`     | `VARCHAR(30)`                         | `NULL`                                                                     |
| `issued_at`         | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                                                  |
| `acked_at`          | `TIMESTAMPTZ`                         | `NULL`                                                                     |

- **Partial Unique Index:** `CREATE UNIQUE INDEX uq_one_pending_cmd_per_device ON device_commands (device_id) WHERE status = 'PENDING';` (prevents command stacking).

### 8) `refresh_tokens` (Rotating HttpOnly Cookie Sessions)

| Column       | Type                                  | Constraints                                       | Description                                          |
| :----------- | :------------------------------------ | :------------------------------------------------ | :--------------------------------------------------- |
| `token_id`   | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                              | Refresh token record ID                              |
| `user_id`    | `BIGINT`                              | `NOT NULL, FK → users(user_id) ON DELETE CASCADE` | Session owner                                        |
| `token_hash` | `CHAR(64)`                            | `UNIQUE, NOT NULL`                                | `SHA-256` hash of random opaque refresh token        |
| `expires_at` | `TIMESTAMPTZ`                         | `NOT NULL`                                        | Expiration timestamp (default 7 days)                |
| `revoked_at` | `TIMESTAMPTZ`                         | `NULL`                                            | Set on rotation, logout, password change, or lockout |
| `created_at` | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                         | Creation timestamp                                   |

- **Indexes:** `idx_refresh_tokens_user (user_id)`, `idx_refresh_tokens_expires (expires_at)` (auto-cleaned daily at 3:00 AM).

---

## 3. Optional `P2` Table (`ESP32-CAM` Phase 5)

### 8) `incident_media`

| Column             | Type                                  | Constraints                                               |
| :----------------- | :------------------------------------ | :-------------------------------------------------------- |
| `media_id`         | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                      |
| `incident_id`      | `BIGINT`                              | `NOT NULL, FK → incidents(incident_id) ON DELETE CASCADE` |
| `camera_device_id` | `VARCHAR(50)`                         | `NOT NULL, FK → devices(device_id) ON DELETE CASCADE`     |
| `sequence_no`      | `INT`                                 | `NOT NULL`                                                |
| `file_path`        | `VARCHAR(255)`                        | `NOT NULL`                                                |
| `captured_at`      | `TIMESTAMPTZ`                         | `NOT NULL, DEFAULT NOW()`                                 |
