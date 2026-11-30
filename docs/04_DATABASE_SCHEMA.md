# 04. POSTGRESQL DATABASE SCHEMA (9 TABLES & CONSTRAINTS)

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Full Section 10; see system overview in `docs/00_OVERVIEW.md`)_

---

## 10. Database Design

The system uses PostgreSQL with **9 normalized tables** and zero redundant state. Notation: `PK` = Primary Key, `FK` = Foreign Key, `UQ` = Unique Constraint, `NN` = `NOT NULL`. Every timestamp column MUST use `TIMESTAMPTZ` (stored in UTC).

### 10.1. Entity-Relationship Diagram (ER Diagram)

```mermaid
erDiagram
    USERS ||--o{ FCM_TOKENS : "registers push devices"
    USERS ||--o{ DEVICE_CONFIGS : "updates"
    USERS ||--o{ DEVICE_COMMANDS : "issues"
    USERS ||--o{ INCIDENTS : "acknowledges"
    USERS ||--o{ NOTIFICATIONS : "receives"

    DEVICES ||--o| DEVICE_CONFIGS : "configured by"
    DEVICES ||--o{ SENSOR_READINGS : "reports"
    DEVICES ||--o{ DEVICE_COMMANDS : "receives"
    DEVICES ||--o{ INCIDENTS : "detects"
    DEVICES ||--o{ INCIDENT_MEDIA : "captures"
    DEVICES |o--o{ NOTIFICATIONS : "triggers device alert"

    INCIDENTS ||--o{ INCIDENT_MEDIA : "has photo evidence"
    INCIDENTS |o--o{ NOTIFICATIONS : "emits alert"
    INCIDENT_MEDIA |o--o{ NOTIFICATIONS : "references photo"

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
        varchar device_label
        boolean is_active
    }
    DEVICES {
        varchar device_id PK
        varchar device_type
        varchar zone_code
        varchar status
        timestamptz last_seen_at
        jsonb faults
    }
    DEVICE_CONFIGS {
        varchar device_id PK
        int version
        int applied_version
        bigint updated_by_user_id FK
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
        bigint issued_by_user_id FK
        varchar command_type
        varchar status
    }
    INCIDENTS {
        uuid event_id PK
        varchar device_id FK
        varchar incident_type
        varchar severity
        varchar status
        int rev
    }
    INCIDENT_MEDIA {
        bigint media_id PK
        uuid event_id FK
        varchar camera_device_id FK
        int sequence_no
    }
    NOTIFICATIONS {
        bigint notification_id PK
        bigint user_id FK
        uuid event_id FK
        varchar dedupe_key
        varchar status
    }
```

### 10.2. Table Specifications

#### 1) `users` Table (User Accounts)

| Column                  | Data Type                             | Constraints                                | Description                                              |
| :---------------------- | :------------------------------------ | :----------------------------------------- | :------------------------------------------------------- |
| `user_id`               | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                       | Auto-incrementing user primary key                       |
| `username`              | `VARCHAR(50)`                         | `UQ, NN`                                   | Unique login username                                    |
| `password_hash`         | `VARCHAR(255)`                        | `NN`                                       | Hashed password (`bcrypt` or `argon2`)                   |
| `full_name`             | `VARCHAR(100)`                        | `NN`                                       | Display name                                             |
| `role`                  | `VARCHAR(20)`                         | `NN, CHECK (role IN ('ADMIN','OPERATOR'))` | Authorization role                                       |
| `is_active`             | `BOOLEAN`                             | `NN, DEFAULT TRUE`                         | Permits login and FCM push delivery when `TRUE`          |
| `failed_login_attempts` | `INT`                                 | `NN, DEFAULT 0, CHECK (>= 0)`              | Consecutive failed password attempts                     |
| `locked_until`          | `TIMESTAMPTZ`                         | `NULL`                                     | Temporary lockout expiration (set after 5 failed logins) |
| `created_at`            | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                        | Account creation timestamp                               |

#### 2) `fcm_tokens` Table (Registered User Device Web Push Tokens)

| Column         | Data Type                             | Constraints                                 | Description                                                                    |
| :------------- | :------------------------------------ | :------------------------------------------ | :----------------------------------------------------------------------------- |
| `token_id`     | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                        | Token record identifier                                                        |
| `user_id`      | `BIGINT`                              | `NN, FK → users(user_id) ON DELETE CASCADE` | Current owner of this browser/PWA session                                      |
| `token`        | `VARCHAR(512)`                        | `UQ, NN`                                    | FCM Registration Token issued by Firebase JS SDK                               |
| `device_label` | `VARCHAR(100)`                        | `NULL`                                      | Human-readable device label (e.g., `"Chrome Android"`, `"Edge Laptop"`, `"iOS PWA"`) |
| `is_active`    | `BOOLEAN`                             | `NN, DEFAULT TRUE`                          | Set to `FALSE` on user logout or when FCM returns `UNREGISTERED`               |
| `created_at`   | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                         | Initial registration timestamp                                                 |
| `last_seen_at` | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                         | Most recent timestamp React PWA refreshed/confirmed this token                 |

- **Indexes:** `INDEX idx_fcm_tokens_user_active ON fcm_tokens (user_id, is_active)` for fast lookup of active tokens during outbox dispatch.

#### 3) `devices` Table (Edge IoT Device Registry)

| Column           | Data Type      | Constraints                                                     | Description                                                                   |
| :--------------- | :------------- | :-------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| `device_id`      | `VARCHAR(50)`  | `PK`                                                            | Unique device ID (e.g., `dk-01`, `cam-01`), **MUST equal MQTT `username`**    |
| `device_type`    | `VARCHAR(20)`  | `NN, CHECK (device_type IN ('CONTROLLER','CAMERA'))`            | `CONTROLLER` = `ESP32-DevKit`; `CAMERA` = `ESP32-CAM`                         |
| `device_name`    | `VARCHAR(100)` | `NN`                                                            | Human-readable label (e.g., `"Lab Main Controller"`)                          |
| `zone_code`      | `VARCHAR(50)`  | `NN`                                                            | Zone identifier (pairs a `CONTROLLER` and `CAMERA` within the same zone)      |
| `status`         | `VARCHAR(10)`  | `NN, DEFAULT 'OFFLINE', CHECK (status IN ('ONLINE','OFFLINE'))` | Current network connectivity state                                            |
| `last_seen_at`   | `TIMESTAMPTZ`  | `NULL`                                                          | Timestamp of the most recent live non-retained packet                         |
| `offline_since`  | `TIMESTAMPTZ`  | `NULL`                                                          | Timestamp when device transitioned to `OFFLINE` (`NULL` while `ONLINE`)       |
| `faults`         | `JSONB`        | `NN, DEFAULT '[]'::jsonb`                                       | Active hardware fault code array (orthogonal to connectivity `status`)        |
| `api_token_hash` | `CHAR(64)`     | `NULL`                                                          | `SHA-256` hex digest of HTTP Device Token (populated ONLY for `CAMERA`)       |
| `created_at`     | `TIMESTAMPTZ`  | `NN, DEFAULT NOW()`                                             | Device provisioning timestamp                                                 |

- **Table Constraints & Indexes:** `UNIQUE (zone_code, device_type)` (at most 1 controller and 1 camera per zone); Index `(status)`.

#### 4) `device_configs` Table (Controller Threshold & Pump Configuration)

`1 – 0..1` relationship with `devices` (created ONLY for `device_type = 'CONTROLLER'`).

| Column                  | Data Type     | Constraints                                     | Description                                                              |
| :---------------------- | :------------ | :---------------------------------------------- | :----------------------------------------------------------------------- |
| `device_id`             | `VARCHAR(50)` | `PK, FK → devices(device_id) ON DELETE CASCADE` | Target controller device                                                 |
| `flame_trigger_level`   | `INT`         | `NN, CHECK (BETWEEN 500 AND 4000)`              | Flame trigger threshold                                                  |
| `smoke_threshold`       | `INT`         | `NN, CHECK (BETWEEN 300 AND 4000)`              | Smoke trigger threshold                                                  |
| `gas_threshold`         | `INT`         | `NN, CHECK (BETWEEN 300 AND 4000)`              | Gas trigger threshold                                                    |
| `confirm_cycles_n`      | `INT`         | `NN, CHECK (BETWEEN 3 AND 20)`                  | Required consecutive confirmation cycles                                 |
| `max_pump_duration_sec` | `INT`         | `NN, CHECK (BETWEEN 5 AND 300)`                 | Max duration per automatic pump cycle (seconds)                          |
| `pump_hold_sec`         | `INT`         | `NN, CHECK (BETWEEN 0 AND 60)`                  | Post-fire pump hold duration after flame clears (seconds)                |
| `version`               | `INT`         | `NN, DEFAULT 1, CHECK (version >= 1)`           | Monotonically increasing config version incremented by Backend on update |
| `applied_version`       | `INT`         | `NN, DEFAULT 0, CHECK (applied_version >= 0)`   | Latest config version confirmed by ESP32 via `config/ack`                |
| `updated_by_user_id`    | `BIGINT`      | `FK → users(user_id) ON DELETE SET NULL, NULL`  | `ADMIN` user who last updated this config                                |
| `updated_at`            | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                             | Last configuration update timestamp                                      |

#### 5) `sensor_readings` Table (Time-Series Sensor Telemetry)

| Column         | Data Type                             | Constraints                                                                            | Description                                             |
| :------------- | :------------------------------------ | :------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `reading_id`   | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                                   | Auto-incrementing reading ID                            |
| `device_id`    | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE CASCADE`                                        | Reporting `CONTROLLER` device                           |
| `recorded_at`  | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                                    | Server reception timestamp                              |
| `flame`        | `SMALLINT`                            | `NULL, CHECK (flame BETWEEN 0 AND 4095)`                                               | Normalized flame value (`NULL` on flame sensor fault)   |
| `smoke`        | `SMALLINT`                            | `NULL, CHECK (smoke BETWEEN 0 AND 4095)`                                               | Normalized smoke value (`NULL` on MQ-2 fault)           |
| `gas`          | `SMALLINT`                            | `NULL, CHECK (gas BETWEEN 0 AND 4095)`                                                 | Normalized gas value (`NULL` on MQ-6 fault)             |
| `system_state` | `VARCHAR(12)`                         | `NN, CHECK (system_state IN ('NORMAL','WARNING','ALARM_GAS','ALARM_FIRE','COOLDOWN'))` | Device safety FSM state at emission                     |
| `pump_on`      | `BOOLEAN`                             | `NN`                                                                                   | Actual physical pump relay control state                |
| `alarm_on`     | `BOOLEAN`                             | `NN`                                                                                   | Actual physical audible buzzer state                    |
| `mq_warmup`    | `BOOLEAN`                             | `NN, DEFAULT FALSE`                                                                    | `TRUE` during initial 60s MQ sensor heater warm-up      |

- **Indexes & Retention Policy:** Create `INDEX idx_readings_device_time ON sensor_readings (device_id, recorded_at DESC)` for instant latest-row lookup (`LIMIT 1`) and time-window chart queries. A daily background job runs `DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days'`. At 1 sample per 5 seconds, 30 days for 1 device totals ~518,000 rows (~45 MB), handled effortlessly by standard PostgreSQL without table partitioning or TimescaleDB.

#### 6) `device_commands` Table (Remote Pump & Buzzer Command History)

| Column              | Data Type                             | Constraints                                                                                     | Description                                                                                 |
| :------------------ | :------------------------------------ | :---------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| `command_id`        | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                                            | Command ID (published in MQTT `cmd`)                                                        |
| `device_id`         | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE CASCADE`                                                 | Target `CONTROLLER` device                                                                  |
| `issued_by_user_id` | `BIGINT`                              | `NULL, FK → users(user_id) ON DELETE SET NULL`                                                  | User who issued the command                                                                 |
| `command_type`      | `VARCHAR(20)`                         | `NN, CHECK (command_type IN ('PUMP_ON','PUMP_OFF','SILENCE_ALARM'))`                            | Remote command type                                                                         |
| `duration_sec`      | `INT`                                 | `NULL, CHECK (duration_sec BETWEEN 1 AND 60)`                                                   | Required when `command_type = 'PUMP_ON'`; `NULL` otherwise                                  |
| `status`            | `VARCHAR(10)`                         | `NN, DEFAULT 'PENDING', CHECK (status IN ('PENDING','EXECUTED','REJECTED','TIMEOUT','FAILED'))` | Command lifecycle status                                                                    |
| `reject_reason`     | `VARCHAR(50)`                         | `NULL`                                                                                          | Device rejection code (`GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID`)  |
| `issued_at`         | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                                             | Command creation timestamp                                                                  |
| `expires_at`        | `TIMESTAMPTZ`                         | `NN`                                                                                            | Command expiration deadline (`issued_at + 10s`)                                             |
| `acked_at`          | `TIMESTAMPTZ`                         | `NULL`                                                                                          | Timestamp when `cmd/ack` was received                                                       |

- **Table Constraints & Indexes:**
  - `CHECK ((command_type = 'PUMP_ON' AND duration_sec IS NOT NULL) OR (command_type <> 'PUMP_ON' AND duration_sec IS NULL))`
  - Partial Unique Index: `CREATE UNIQUE INDEX uq_one_pending_cmd_per_device ON device_commands (device_id) WHERE status = 'PENDING'` (guarantees at most 1 in-flight unacknowledged command per device).
  - Index `(device_id, issued_at DESC)`.

#### 7) `incidents` Table (Fire / Gas Leak Incident Records & Lifecycle)

| Column                    | Data Type     | Constraints                                                                    | Description                                                                          |
| :------------------------ | :------------ | :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| `event_id`                | `UUID`        | `PK`                                                                           | UUID v4 generated by `ESP32-DevKit` upon opening the incident                        |
| `device_id`               | `VARCHAR(50)` | `NN, FK → devices(device_id) ON DELETE RESTRICT`                               | Detecting `CONTROLLER` device                                                        |
| `incident_type`           | `VARCHAR(10)` | `NN, CHECK (incident_type IN ('FIRE','GAS_LEAK'))`                             | Hazard classification (monotonic: `GAS_LEAK` MAY upgrade to `FIRE`, never reverse)   |
| `severity`                | `VARCHAR(10)` | `NN, CHECK (severity IN ('WARNING','ALARM'))`                                  | Highest severity reached during the incident                                         |
| `status`                  | `VARCHAR(10)` | `NN, DEFAULT 'OPEN', CHECK (status IN ('OPEN','CLOSED'))`                      | Incident lifecycle status                                                            |
| `last_state`              | `VARCHAR(12)` | `NN`                                                                           | Latest device FSM state reported for this incident                                   |
| `alarm_count`             | `INT`         | `NN, DEFAULT 0, CHECK (alarm_count >= 0)`                                      | Highest `alarm_seq` processed so far                                                 |
| `rev`                     | `INT`         | `NN, CHECK (rev >= 1)`                                                         | Latest `event` snapshot revision applied                                             |
| `peak_flame`              | `SMALLINT`    | `NULL`                                                                         | Peak flame ADC value recorded across the incident                                    |
| `peak_smoke`              | `SMALLINT`    | `NULL`                                                                         | Peak smoke ADC value recorded across the incident                                    |
| `peak_gas`                | `SMALLINT`    | `NULL`                                                                         | Peak gas ADC value recorded across the incident                                      |
| `pump_activated`          | `BOOLEAN`     | `NN, DEFAULT FALSE`                                                            | Whether automatic pumping ever activated during this incident                        |
| `pump_runtime_sec`        | `INT`         | `NN, DEFAULT 0, CHECK (pump_runtime_sec >= 0)`                                 | Cumulative automatic pump runtime in seconds                                         |
| `started_at`              | `TIMESTAMPTZ` | `NN`                                                                           | Incident start timestamp                                                             |
| `closed_at`               | `TIMESTAMPTZ` | `NULL, CHECK (closed_at IS NULL OR closed_at >= started_at)`                   | Incident close timestamp                                                             |
| `close_reason`            | `VARCHAR(20)` | `NULL, CHECK (close_reason IN ('RECOVERED','DEVICE_REBOOT','MANUAL'))`         | Reason the incident closed                                                           |
| `is_time_estimated`       | `BOOLEAN`     | `NN, DEFAULT FALSE`                                                            | `TRUE` if `started_at` was estimated by Backend due to missing ESP32 NTP             |
| `image_sync_status`       | `VARCHAR(10)` | `NN, DEFAULT 'NONE', CHECK (image_sync_status IN ('NONE','PENDING','SYNCED'))` | `NONE`: no photos expected; `PENDING`: awaiting `ESP32-CAM`; `SYNCED`: all uploaded  |
| `images_total`            | `INT`         | `NULL, CHECK (images_total >= 0)`                                              | Total frame count reported by camera via `/complete`                                 |
| `acknowledged_by_user_id` | `BIGINT`      | `NULL, FK → users(user_id) ON DELETE SET NULL`                                 | (`P3`) Operator who acknowledged the incident                                        |
| `acknowledged_at`         | `TIMESTAMPTZ` | `NULL`                                                                         | (`P3`) Timestamp when incident was acknowledged                                      |
| `created_at`              | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                                                            | Database row creation timestamp                                                      |
| `updated_at`              | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                                                            | Most recent row update timestamp                                                     |

- **Table Constraints & Indexes:**
  - `CHECK (NOT pump_activated OR incident_type = 'FIRE')` (hard database invariant: gas-only incidents NEVER record automatic pump activation).
  - Partial Unique Index: `CREATE UNIQUE INDEX uq_one_open_incident_per_device ON incidents (device_id) WHERE status = 'OPEN'`. If Backend receives a new open `event_id` for a device that still has an older `OPEN` incident in PostgreSQL (because the pre-reboot close packet was lost or delayed), Backend MUST automatically close the stale `OPEN` row (`status = 'CLOSED'`, `close_reason = 'DEVICE_REBOOT'`, `closed_at = NOW()`) inside the same SQL transaction before inserting the new incident.
  - Indexes `(device_id, started_at DESC)` and `(status)`.

#### 8) `incident_media` Table (Scene Photo Evidence – P2)

| Column              | Data Type                             | Constraints                                      | Description                                                                   |
| :------------------ | :------------------------------------ | :----------------------------------------------- | :---------------------------------------------------------------------------- |
| `media_id`          | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                             | Media record ID                                                               |
| `event_id`          | `UUID`                                | `NN, FK → incidents(event_id) ON DELETE CASCADE` | Owning incident                                                               |
| `camera_device_id`  | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE RESTRICT` | Uploading `CAMERA` device                                                     |
| `sequence_no`       | `INT`                                 | `NN, CHECK (sequence_no >= 0)`                   | Zero-based frame index within the burst (`0, 1, 2...`)                        |
| `file_path`         | `VARCHAR(500)`                        | `NN`                                             | Backend-generated relative path on disk (e.g., `events/<uuid>/0001.jpg`)      |
| `size_bytes`        | `INT`                                 | `NN, CHECK (size_bytes > 0)`                     | JPEG file size in bytes                                                       |
| `captured_at`       | `TIMESTAMPTZ`                         | `NN`                                             | Frame capture timestamp                                                       |
| `is_time_estimated` | `BOOLEAN`                             | `NN, DEFAULT FALSE`                              | `TRUE` if camera had not yet synced NTP at capture time                       |
| `uploaded_at`       | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                              | Server storage timestamp                                                      |

- **Table Constraints:** `UNIQUE (event_id, sequence_no)`.

#### 9) `notifications` Table (FCM Transactional Outbox)

| Column            | Data Type                             | Constraints                                                            | Description                                                            |
| :---------------- | :------------------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| `notification_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                   | Outbox notification ID                                                 |
| `user_id`         | `BIGINT`                              | `NN, FK → users(user_id) ON DELETE CASCADE`                            | Recipient user (fanned out to active `fcm_tokens` of this user)        |
| `kind`            | `VARCHAR(30)`                         | `NN`                                                                   | Notification category (see Table 9.2 in `01_CONTRACTS_MQTT_AND_FCM.md`)|
| `dedupe_key`      | `VARCHAR(120)`                        | `NN`                                                                   | Idempotency deduplication key                                          |
| `event_id`        | `UUID`                                | `NULL, FK → incidents(event_id) ON DELETE CASCADE`                     | Associated incident (`NULL` for standalone device connectivity alerts) |
| `device_id`       | `VARCHAR(50)`                         | `NULL, FK → devices(device_id) ON DELETE CASCADE`                      | Associated device                                                      |
| `media_id`        | `BIGINT`                              | `NULL, FK → incident_media(media_id) ON DELETE SET NULL`               | Representative photo reference when `kind = 'INCIDENT_PHOTO'`          |
| `status`          | `VARCHAR(10)`                         | `NN, DEFAULT 'PENDING', CHECK (status IN ('PENDING','SENT','FAILED'))` | Outbox FCM dispatch status                                             |
| `attempts`        | `INT`                                 | `NN, DEFAULT 0`                                                        | Failed dispatch attempt counter                                        |
| `next_attempt_at` | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                    | Next scheduled dispatch attempt timestamp                              |
| `last_error`      | `VARCHAR(255)`                        | `NULL`                                                                 | Most recent FCM error code/message                                     |
| `created_at`      | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                    | Outbox enqueue timestamp                                               |
| `sent_at`         | `TIMESTAMPTZ`                         | `NULL`                                                                 | Timestamp when delivered to at least 1 active user device              |

- **Table Constraints & Indexes:** `UNIQUE (user_id, dedupe_key)`; Index `(status, next_attempt_at)`.
