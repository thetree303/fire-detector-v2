# 05. BACKEND REST API, REMOTE CONTROL & BACKGROUND JOBS

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Section 8.3, Full Section 11, and consolidated Background Jobs from Sections 3, 6.3, 8.3, 9.3, 10.2, 12; see MQTT/FCM contracts in `docs/01_CONTRACTS_MQTT_AND_FCM.md` and Database Schema in `docs/04_DATABASE_SCHEMA.md`)_

---

## 8.3. Command Execution Lifecycle, Timeouts, and UI Synchronization

Backend tracks the lifecycle of every remote command in `device_commands` across 5 states:

- `PENDING`: Persisted in PostgreSQL and successfully published to Mosquitto, awaiting `cmd/ack`. (Strictly capped at **at most 1 `PENDING` command per device** at any instant via partial unique index to prevent command stacking.)
- `EXECUTED`: Received `cmd/ack` confirming execution from ESP32.
- `REJECTED`: Received `cmd/ack` rejecting execution with `reject_reason` (`GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID`).
- `TIMEOUT`: More than **10 seconds** elapsed since `issued_at` without receiving `cmd/ack` (swept every 2 seconds by Backend's background timer). If a delayed `cmd/ack` arrives after `TIMEOUT`, Backend MUST still update the row to `EXECUTED` or `REJECTED` with `acked_at` for accurate audit history.
- `FAILED`: Backend failed to publish the command to Mosquitto (broker unreachable).

> [!IMPORTANT]
> **Isolated-LAN-Friendly Command Expiration (`expires_at`) Rule:** Backend assigns `expires_at = issued_at + 10s`. If ESP32 has synced valid NTP time (`epoch > 1700000000`), ESP32 MUST reject commands where `now > expires_at` (`EXPIRED`). If ESP32 is running in an offline lab LAN without Internet/NTP (`epoch <= 1700000000`), ESP32 skips the `expires_at` comparison (because `clean_session = true` combined with Backend's `ONLINE` gate already prevents stale queued commands), allowing manual remote control to function cleanly during offline demos.

```mermaid
sequenceDiagram
    autonumber
    participant W as React PWA
    participant B as Backend
    participant DB as PostgreSQL
    participant M as Mosquitto
    participant E as ESP32-DevKit
    participant R as Pump Relay

    W->>B: POST /api/devices/dk-01/commands {command_type: "PUMP_ON", duration_sec: 15}
    B->>DB: Check device is ONLINE & no other PENDING command exists
    alt Device OFFLINE or another command is PENDING
        B-->>W: 409 Conflict (DEVICE_OFFLINE / COMMAND_IN_PROGRESS)
    else Valid precondition
        B->>DB: Insert device_commands (status = PENDING)
        B->>M: Publish fire/dk-01/cmd (QoS 1)
        B-->>W: 202 Accepted {command_id, status: "PENDING"}
        Note over W: Display "Awaiting device confirmation...", MUST NOT flip Pump badge to ON
        M->>E: Deliver cmd packet
        E->>E: Check duplicate command_id, expires_at, ALARM_GAS, LOCKOUT
        alt Safety preconditions satisfied
            E->>R: Energize pump relay, arm 15s hardware millis() timer
            E->>M: Publish cmd/ack {result: "EXECUTED", pump_on: true}
            E->>M: Publish telemetry {reason: "OUTPUT_CHANGE", pump_on: true}
        else Safety check failed (e.g. currently in ALARM_GAS)
            E->>M: Publish cmd/ack {result: "REJECTED", reject_reason: "GAS_HAZARD", pump_on: false}
        end
        M->>B: Receive cmd/ack and telemetry
        B->>DB: Update device_commands (EXECUTED/REJECTED) & insert sensor_readings
        W->>B: Poll GET /api/status & GET /api/commands/{id}
        B-->>W: Return command outcome + actual hardware pump_on from sensor_readings
    end
```

_(The detailed UI synchronization rules table for React PWA from Section 8.3 is specified in `docs/06_FRONTEND_REACT_PWA.md`.)_

---

## 11. REST API Design

**Global API Conventions:**

- **React PWA APIs** are mounted under `/api` (JSON payloads, ISO-8601 UTC timestamps such as `"2026-11-30T03:00:00Z"`, served over HTTPS, authenticated via `Authorization: Bearer <jwt>`).
- **`ESP32-CAM` Device APIs** are mounted under `/device-api` (restricted strictly to internal LAN source IPs, authenticated via `Authorization: Bearer <device_token>`).
- **Uniform Error Envelope:** `{"error": {"code": "ERROR_CODE", "message": "Human-readable description"}}`.

### 11.1. Authentication, FCM Token Management, and User Administration

| Method   | Endpoint               | Auth / Role   | Purpose                                                               | Request Body                                         | Primary Responses                                                                                                                                                                  |
| :------- | :--------------------- | :------------ | :-------------------------------------------------------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/auth/login`      | Public        | Authenticate and issue JWT (8-hour TTL)                               | `{"username": "op1", "password": "..."}`             | `200 {"token": "...", "user": {"user_id": 1, "username": "op1", "role": "OPERATOR"}}`; `401` invalid credentials; `423` account temporarily locked                                 |
| `GET`    | `/api/auth/me`         | Authenticated | Fetch current authenticated user profile                              | —                                                    | `200 {"user_id": 1, "username": "op1", "full_name": "...", "role": "OPERATOR"}`                                                                                                    |
| `POST`   | `/api/fcm-tokens`      | Authenticated | Register or refresh FCM token for current browser/mobile PWA          | `{"token": "...", "device_label": "Chrome Android"}` | `200 OK` _(Upsert on `token`: reassigns `user_id` to current user to prevent cross-account push leaks on shared devices, sets `is_active = true`, updates `last_seen_at = NOW()`)_ |
| `DELETE` | `/api/fcm-tokens`      | Authenticated | Revoke FCM token when user logs out on React PWA                      | `{"token": "..."}`                                   | `204 No Content` _(Sets `is_active = false` or deletes row matching `token` owned by current user)_                                                                                |
| `GET`    | `/api/users`           | `ADMIN`       | List all user accounts                                                | —                                                    | `200 {"items": [{"user_id": 1, "username": "...", "full_name": "...", "role": "...", "is_active": true}]}`                                                                         |
| `POST`   | `/api/users`           | `ADMIN`       | Create a new user account                                             | `{"username", "password", "full_name", "role"}`      | `201 {"user_id": 2}`; `409` duplicate `username`                                                                                                                                   |
| `PATCH`  | `/api/users/{user_id}` | `ADMIN`       | Update role, reset password, or activate/deactivate account           | Partial fields to update                             | `200 OK`; `409` if attempting to deactivate or demote the last active `ADMIN`                                                                                                      |

### 11.2. System Status, Sensor Telemetry, and Incidents

| Method | Endpoint                        | Auth / Role   | Purpose                                                        | Query / Request Params                                                           | Primary Responses                                                                                                                                                                                                                                                                                                                                                    |
| :----- | :------------------------------ | :------------ | :------------------------------------------------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/status`                   | Authenticated | System-wide live overview (polled every 3s while PWA is open)  | —                                                                                | `200 {"devices": [{"device_id": "dk-01", "device_type": "CONTROLLER", "zone_code": "zone-01", "status": "ONLINE", "last_seen_at": "...", "faults": [], "latest_reading": {"recorded_at": "...", "flame": 110, "smoke": 640, "gas": 390, "system_state": "NORMAL", "pump_on": false, "alarm_on": false, "mq_warmup": false, "stale": false}}], "open_incidents": [...]}` |
| `GET`  | `/api/devices/{id}/readings`    | Authenticated | Fetch time-series telemetry points for charting                | Query: `from`, `to`, `bucket_sec` (optional average bucketing `5`, `60`, `300`)  | `200 {"device_id": "dk-01", "points": [{"recorded_at": "...", "flame": 120, "smoke": 700, "gas": 400, "system_state": "NORMAL", "pump_on": false}]}` (max 1,500 points)                                                                                                                                                                                              |
| `GET`  | `/api/incidents`                | Authenticated | List and filter incidents with pagination                      | Query: `status`, `incident_type`, `severity`, `from`, `to`, `page`, `page_size`  | `200 {"items": [{"event_id": "...", "device_id": "dk-01", "incident_type": "FIRE", "severity": "ALARM", "status": "CLOSED", "pump_activated": true, "started_at": "...", "closed_at": "...", "image_sync_status": "SYNCED"}], "total": 12}`                                                                                                                          |
| `GET`  | `/api/incidents/{event_id}`     | Authenticated | Get full incident details, media, notifications, and commands  | —                                                                                | `200 {"incident": {...}, "media": [{"media_id": 10, "sequence_no": 0, "captured_at": "..."}], "notifications": [{"user_id": 1, "kind": "INCIDENT_ALARM_FIRE", "status": "SENT"}], "commands": [...]}` _(includes commands for the same `device_id` within `[started_at, COALESCE(closed_at, NOW())]` )_                                                              |
| `GET`  | `/api/media/{media_id}`         | Authenticated | Stream/download incident JPEG photo (`P2`)                     | —                                                                                | `200` (`Content-Type: image/jpeg`)                                                                                                                                                                                                                                                                                                                                   |
| `POST` | `/api/incidents/{event_id}/ack` | Authenticated | (`P3`) Mark incident as acknowledged by operator               | —                                                                                | `200 {"acknowledged_at": "...", "acknowledged_by_user_id": 1}`                                                                                                                                                                                                                                                                                                       |
| `GET`  | `/api/health`                   | Public        | Service liveness/readiness check                               | —                                                                                | `200` or `503` `{"db": "ok", "mqtt": "ok", "server_time": "...", "pending_notifications": 0}`                                                                                                                                                                                                                                                                        |

_(Note: In `/api/status`, Backend dynamically computes `latest_reading.stale = true` whenever `devices.status = 'OFFLINE'` OR `NOW() - recorded_at > 15 seconds`.)_

### 11.3. Actuator Control and Remote Device Configuration

| Method | Endpoint                     | Auth / Role   | Purpose                                    | Request Body                                                                                                                                             | Primary Responses                                                                                                                                                   |
| :----- | :--------------------------- | :------------ | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST` | `/api/devices/{id}/commands` | Authenticated | Issue pump on/off or silence alarm command | `{"command_type": "PUMP_ON", "duration_sec": 15}` _(omit `duration_sec` for `PUMP_OFF` and `SILENCE_ALARM`)_                                             | `202 {"command_id": 42, "status": "PENDING", "expires_at": "..."}`; `409 DEVICE_OFFLINE` or `COMMAND_IN_PROGRESS`; `422` invalid params; `503 BROKER_UNAVAILABLE`   |
| `GET`  | `/api/commands/{command_id}` | Authenticated | Poll execution status of a specific command| —                                                                                                                                                        | `200 {"command_id": 42, "command_type": "PUMP_ON", "status": "EXECUTED", "reject_reason": null, "issued_at": "...", "acked_at": "..."}`                             |
| `GET`  | `/api/devices/{id}/commands` | Authenticated | Paginated command history for a device     | Query: `page`, `page_size`                                                                                                                               | `200 {"items": [...], "total": 25}`                                                                                                                                 |
| `GET`  | `/api/devices/{id}/config`   | Authenticated | Get current threshold & pump configuration | —                                                                                                                                                        | `200 {"device_id": "dk-01", ..., "version": 5, "applied_version": 5, "is_synced": true}`                                                                            |
| `PUT`  | `/api/devices/{id}/config`   | `ADMIN`       | Update remote threshold & pump parameters  | `{"flame_trigger_level": 2500, "smoke_threshold": 2000, "gas_threshold": 2200, "confirm_cycles_n": 5, "max_pump_duration_sec": 60, "pump_hold_sec": 10}` | `200 {"version": 6, "applied_version": 5, "is_synced": false}` (Backend publishes retained message to `fire/{id}/config`); `422` out of safe bounds                 |

### 11.4. Device Registry (`ADMIN`) and `ESP32-CAM` Media Upload APIs (`P2`)

| Method   | Endpoint                                        | Authentication                   | Purpose                                                                     | Primary Request                                                                                                | Primary Responses                                                                                                                                                                   |
| :------- | :---------------------------------------------- | :------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/devices`                                  | JWT (`ADMIN`)                    | List all registered IoT devices                                             | —                                                                                                              | `200 {"items": [...]}`                                                                                                                                                              |
| `POST`   | `/api/devices`                                  | JWT (`ADMIN`)                    | Register new device (auto-creates default `device_configs` if `CONTROLLER`) | `{"device_id": "cam-01", "device_type": "CAMERA", "device_name": "...", "zone_code": "zone-01"}`               | `201 {"device_id": "cam-01", "api_token": "..."}` _(`api_token` is generated and returned **once only** for `CAMERA`)_; `409` duplicate ID or `(zone_code, device_type)` taken       |
| `POST`   | `/api/devices/{id}/rotate-token`                | JWT (`ADMIN`)                    | Rotate HTTP Device Token for a `CAMERA`                                     | —                                                                                                              | `200 {"api_token": "..."}`                                                                                                                                                          |
| `DELETE` | `/api/devices/{id}`                             | JWT (`ADMIN`)                    | Delete a device                                                             | —                                                                                                              | `204 No Content`; `409` if device already has historical incidents                                                                                                                  |
| `POST`   | `/device-api/events/{event_id}/images`          | Device Token (`CAMERA`, LAN only)| Upload 1 raw JPEG frame from `ESP32-CAM`                                    | Headers `Content-Type: image/jpeg`, `X-Seq: 0`, `X-Captured-At: 1764470002`; Raw JPEG binary body (`<= 200 KB`) | `201 {"stored": true}`; `200 {"duplicate": true}` if `(event_id, seq)` exists; `403` mismatched `zone_code` or non-LAN source; `404 EVENT_NOT_FOUND` (camera retains & retries)      |
| `POST`   | `/device-api/events/{event_id}/images/complete` | Device Token (`CAMERA`, LAN only)| Signal completion of incident photo burst                                   | `{"total": 18}`                                                                                                | `200 {"image_sync_status": "SYNCED"}` if all frames uploaded; `200 {"image_sync_status": "PENDING", "missing_seq": [4, 5]}` if frames are still missing                             |

---

## Consolidated Background Jobs in Backend Monolith

Per the monolithic simplicity architecture (Section 3), **all background jobs MUST run via in-process timers inside the single Backend process**, with zero external worker processes or message brokers:

| # | Background Job Name | Cadence | Sweep Condition & Exact Execution Logic | Source Sections |
| :-: | :--- | :---: | :--- | :--- |
| **1** | **Command Timeout Scanner** | Every **2 seconds** | - Query `device_commands` for rows with `status = 'PENDING'` past their 10-second TTL (`NOW() > expires_at`).<br/>- Update `status = 'TIMEOUT'` and **MUST NOT auto-republish** the command to MQTT (preventing unexpected delayed pump activation).<br/>- If a late `cmd/ack` arrives from ESP32 after `TIMEOUT`, the MQTT handler MUST still update the row to `EXECUTED` or `REJECTED` with `acked_at`. | Sections 6.6, 8.3, 12 (#7) |
| **2** | **FCM Outbox Sender** | Every **2 seconds** | - Fetch up to **10 rows** from `notifications` where `status = 'PENDING'` and `next_attempt_at <= NOW()`, ordering `INCIDENT_ALARM_*` first.<br/>- For each row, fetch all `fcm_tokens` with `is_active = TRUE` for `user_id` and invoke FCM HTTP v1 API via Firebase Admin SDK.<br/>- **At least 1 token returns `200 OK`:** set `notifications.status = 'SENT'`, `sent_at = NOW()`.<br/>- **Permanent token error (`404 UNREGISTERED`, `registration-token-not-registered`, `400 INVALID_ARGUMENT`):** immediately set `fcm_tokens.is_active = FALSE`; if zero valid tokens remain and none succeeded, set `notifications.status = 'FAILED'`.<br/>- **Transient error (`5xx`, `429 QUOTA_EXCEEDED`, timeout/offline):** increment `attempts = attempts + 1`; if `attempts < 5`, schedule `next_attempt_at` with backoff **`5s → 15s → 60s → 5m → 15m`**; after 5 failed attempts, set `status = 'FAILED'` with `last_error`.<br/>- **Server auth error (`401`/`403`):** immediately set `status = 'FAILED'` with `last_error` and log at `ERROR` level. | Sections 9.3, 12 (#4) |
| **3** | **Device Offline Watchdog** | Periodic (worst-case detection **≤ 90 seconds**) | - Combines two triggers: (a) immediate handling upon receiving LWT `{"v": 1, "online": false}` on `fire/+/status` (~45s after drop with `keepalive = 30s`), and (b) periodic sweep for devices with `status = 'ONLINE'` where `NOW() - last_seen_at > 90 seconds` (note: MQTT packets with `retain = true` MUST NOT refresh `last_seen_at`).<br/>- On disconnect detection: set `devices.status = 'OFFLINE'`, `offline_since = NOW()`.<br/>- **Keep any `OPEN` incidents `OPEN`** (do NOT auto-close). If the device owns an `OPEN` incident at `severity = 'ALARM'`, enqueue `DEVICE_OFFLINE_ALARM` for **all active users**; otherwise enqueue `DEVICE_OFFLINE` for **active `ADMIN` users**. | Sections 2.3, 6.3, 9.2, 10.2, 12 (#8) |
| **4** | **Sensor Readings Retention Cleanup** | **Once per day** | - Execute `DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days'`.<br/>- At standard 5s sampling, 30 days for 1 device occupies ~518,000 rows (~45 MB), keeping PostgreSQL lean while preserving `incidents`, `device_commands`, and `notifications` indefinitely. | Sections 3, 10.2 (Table 5) |
