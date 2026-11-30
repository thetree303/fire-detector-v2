# 01. CONNECTION PROTOCOLS, MQTT CONTRACTS & FCM NOTIFICATION WORKFLOW

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Section 4.2, Sections 6.1–6.6, Section 9; see system overview in `docs/00_OVERVIEW.md`)_

---

## 4.2. Communication Protocol Summary Matrix

| Connection                    | Protocol                                                                  | Initiation Direction            | Authentication Mechanism                                                                         |
| :---------------------------- | :------------------------------------------------------------------------ | :------------------------------ | :----------------------------------------------------------------------------------------------- |
| `ESP32-DevKit` ↔ `Mosquitto`  | MQTT 3.1.1 (TCP `:1883` on LAN)                                           | Bidirectional (Pub/Sub)         | MQTT `username` (= `device_id`) + password (`password_file`) + topic ACL (`acl_file`)            |
| `ESP32-CAM` → `Mosquitto`     | MQTT 3.1.1 (TCP `:1883` on LAN)                                           | Device publishes `status`       | MQTT `username` (= `device_id`) + password (`password_file`) + topic ACL (`acl_file`)            |
| `Backend` ↔ `Mosquitto`       | MQTT 3.1.1 (Internal TCP `:1883`)                                         | Bidirectional (Persistent Sess) | Dedicated `backend` account in `password_file` and `acl_file`                                    |
| `ESP32-DevKit` ↔ `ESP32-CAM`  | UART 3.3V (`115200 8N1`)                                                  | Bidirectional (`\n`-terminated) | Direct physical 3.3V serial wiring between boards                                                |
| `ESP32-CAM` → `Backend`       | HTTP/1.1 POST (`:8080` internal LAN only)                                 | Camera calls Backend            | `Authorization: Bearer <device_token>` header (Backend verifies `SHA-256` hash)                  |
| `React PWA` ↔ `Backend`       | **HTTPS** REST JSON (via Tailscale Funnel / Cloudflare Tunnel or Nginx)   | Browser / PWA calls API         | `Authorization: Bearer <jwt>` header issued upon login                                           |
| `Backend` → `FCM HTTP v1 API` | HTTPS POST (`:443` to `fcm.googleapis.com`)                               | Backend calls Internet          | OAuth 2.0 Access Token auto-minted by Firebase Admin SDK from Service Account JSON               |

---

## 6. Data Flow and Communication (Sections 6.1 to 6.6)

_(Note: Section 6.7 covering ESP32-CAM UART communication and HTTP photo synchronization is specified separately in `docs/03_FIRMWARE_ESP32_CAM_P2.md`.)_

### 6.1. Device Identification and Authentication

- **Identifier Convention:** Every edge device has a unique `device_id` (e.g., `dk-01` for `ESP32-DevKit`, `cam-01` for `ESP32-CAM`). `device_id` **MUST equal the device's MQTT `username`**.
- **Anti-spoofing via MQTT ACL:** Mosquitto's `acl_file` uses the `%u` substitution variable (authenticated MQTT username) to lock each device strictly to its own `fire/%u/...` topic subtree. Upon receiving any MQTT message, Backend **MUST extract `device_id` directly from the MQTT topic path** and MUST NOT trust any device identifier field inside the JSON payload.
- **HTTP Authentication for ESP32-CAM (`P2`):** When an `ADMIN` provisions a `CAMERA` device, Backend generates a cryptographically random 32-byte `api_token` (64-character hex string), returns the plaintext token **exactly once** in the creation response for flashing into firmware, and stores only its `SHA-256` hex digest in `devices.api_token_hash`.

Reference Mosquitto `acl_file`:

```text
# Dedicated Backend service account
user backend
topic read  fire/+/telemetry
topic read  fire/+/event
topic read  fire/+/status
topic read  fire/+/cmd/ack
topic read  fire/+/config/ack
topic write fire/+/cmd
topic write fire/+/config

# Per-device pattern rules (%u = MQTT username = device_id)
pattern write fire/%u/telemetry
pattern write fire/%u/event
pattern write fire/%u/status
pattern write fire/%u/cmd/ack
pattern write fire/%u/config/ack
pattern read  fire/%u/cmd
pattern read  fire/%u/config
```

### 6.2. MQTT Topic Registry and Session Configuration

| Topic                  | Direction             | QoS | Retained | Purpose                                                                 |
| :--------------------- | :-------------------- | :-: | :------: | :---------------------------------------------------------------------- |
| `fire/{id}/telemetry`  | DevKit → Backend      |  0  |    No    | Periodic/immediate sensor values and actuator output states             |
| `fire/{id}/event`      | DevKit → Backend      |  1  |    No    | Incident lifecycle snapshots (open, escalation, update, close)          |
| `fire/{id}/status`     | DevKit, CAM → Backend |  1  | **Yes**  | Connectivity status (LWT `offline` and periodic `online` heartbeat)     |
| `fire/{id}/cmd`        | Backend → DevKit      |  1  |    No    | Remote control commands (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`)        |
| `fire/{id}/cmd/ack`    | DevKit → Backend      |  1  |    No    | Device execution/rejection acknowledgment for a remote command          |
| `fire/{id}/config`     | Backend → DevKit      |  1  | **Yes**  | Latest sensor threshold and pump timing configuration synced to device  |
| `fire/{id}/config/ack` | DevKit → Backend      |  1  |    No    | Device confirmation of persisted and applied configuration `version`    |

**MQTT Session Parameters:**

- **On `ESP32-DevKit` and `ESP32-CAM`:** MUST connect with `clean_session = true`, `keepalive = 30s`, and configure Last Will and Testament (LWT) on `fire/{id}/status` with payload `{"v": 1, "online": false}` (QoS 1, `retain = true`). Setting `clean_session = true` guarantees the broker NEVER queues stale `PUMP_ON` commands while a device is offline to replay unexpectedly upon reconnection.
- **On `Backend`:** MUST connect with `clean_session = false` and fixed `client_id = "fire-backend-main"`, paired with `persistence true` in Mosquitto so QoS 1 `event` packets are never lost across brief Backend restarts.
- **Non-blocking Reconnect Backoff:** On WiFi or MQTT disconnect, ESP32 MUST retry asynchronously using exponential backoff `1s → 2s → 4s → 8s → ... → max 60s` (plus `0–500 ms` random jitter) and MUST NEVER block the 1-second local sensor/safety loop.

### 6.3. Canonical JSON Payload Contracts

All MQTT messages MUST be UTF-8 encoded JSON objects containing `"v": 1`. Field names match database columns and REST API DTOs. Backend MUST validate field types and reject malformed payloads lacking required fields (log a warning without crashing the process).

#### 1) `telemetry` Payload (`fire/{id}/telemetry`)

```json
{
  "v": 1,
  "uptime_ms": 1234567,
  "flame": 120,
  "smoke": 850,
  "gas": 410,
  "system_state": "NORMAL",
  "pump_on": false,
  "alarm_on": false,
  "mq_warmup": false,
  "faults": [],
  "reason": "PERIODIC"
}
```

- **Required:** `v` (`1`), `flame` (`0–4095` or `null` on sensor fault), `smoke` (`0–4095` or `null`), `gas` (`0–4095` or `null`), `system_state` (`NORMAL` | `WARNING` | `ALARM_GAS` | `ALARM_FIRE` | `COOLDOWN`), `pump_on` (`boolean`), `alarm_on` (`boolean`), `mq_warmup` (`boolean`), `faults` (empty array or subset of `FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`, `CAMERA`, `PUMP_LIMIT`), `reason` (`PERIODIC` | `STATE_CHANGE` | `OUTPUT_CHANGE`).
- **Optional:** `uptime_ms` (non-negative integer for diagnostics).

#### 2) `event` Payload (`fire/{id}/event`)

Every `event` packet is a **self-contained cumulative snapshot** of the incident up to the emission instant, enabling Backend to process real-time transitions and coalesced post-outage backfills identically:

```json
{
  "v": 1,
  "event_id": "7b1f6c9e-3d2a-4c1b-9d8e-5a4f2b1c0e77",
  "rev": 3,
  "incident_type": "FIRE",
  "severity": "ALARM",
  "last_state": "ALARM_FIRE",
  "alarm_seq": 1,
  "peak_flame": 3200,
  "peak_smoke": 2400,
  "peak_gas": 500,
  "pump_activated": true,
  "pump_runtime_sec": 12,
  "started_at": 1764470000,
  "closed_at": null,
  "closed": false,
  "close_reason": null,
  "uptime_ms": 1234567
}
```

- **Required:**
  - `v` (`1`), `event_id` (lowercase UUID v4 generated by ESP32 when opening the incident), `rev` (strictly increasing positive integer `1, 2, 3...` incremented on each incident update).
  - `incident_type` (`FIRE` or `GAS_LEAK`), `severity` (`WARNING` or `ALARM` — highest severity reached so far), `last_state` (system FSM state at emission time).
  - `alarm_seq` (integer `>= 0`: incremented by 1 each time the incident enters an `ALARM_*` state or escalates from `ALARM_GAS` to `ALARM_FIRE`).
  - `peak_flame`, `peak_smoke`, `peak_gas` (maximum normalized ADC values observed during the incident; `null` only if that sensor faulted throughout the entire incident).
  - `pump_activated` (`boolean`), `pump_runtime_sec` (cumulative seconds automatic pump ran during this incident), `closed` (`boolean`).
- **Nullable / Optional:**
  - `started_at` (UTC epoch seconds; `null` if ESP32 has not yet synced NTP).
  - `closed_at` (UTC epoch seconds when `closed = true`; `null` while open or when NTP is unavailable).
  - `close_reason` (`null` when `closed = false`; `RECOVERED` or `DEVICE_REBOOT` when `closed = true`).
  - `uptime_ms` (optional).

#### 3) `status` Payload (`fire/{id}/status`, Retained)

- While online (published immediately upon MQTT connect and every 30 seconds thereafter):
  ```json
  { "v": 1, "online": true, "uptime_ms": 987654, "fw": "1.0.0", "rssi": -62 }
  ```
  _(`ESP32-CAM` MAY include optional fields `"sd_ok": true, "pending_images": 0`.)_
- On ungraceful disconnect (automatically published by Mosquitto via LWT):
  ```json
  { "v": 1, "online": false }
  ```
- **Required:** `v` (`1`), `online` (`boolean`). All other fields are optional.
- **Backend MQTT `retain` Flag Handling Rule:** When Backend restarts and subscribes to `fire/+/status`, Mosquitto replays retained messages with the MQTT packet flag `retain = true`. If `retain == true` and `online == true`, Backend **MUST NOT** update `last_seen_at = NOW()` (preventing false `ONLINE` status for a device powered down earlier); ONLY live packets (`retain == false`) update `last_seen_at` and transition the device to `ONLINE`.

#### 4) `cmd` (`fire/{id}/cmd`) and `cmd/ack` (`fire/{id}/cmd/ack`) Payloads

```json
{
  "v": 1,
  "command_id": 42,
  "command_type": "PUMP_ON",
  "duration_sec": 20,
  "expires_at": 1764470010
}
```

```json
{
  "v": 1,
  "command_id": 42,
  "result": "EXECUTED",
  "reject_reason": null,
  "pump_on": true,
  "alarm_on": true
}
```

- In `cmd`: required fields are `v`, `command_id`, `command_type` (`PUMP_ON` | `PUMP_OFF` | `SILENCE_ALARM`), `expires_at` (UTC epoch seconds); `duration_sec` is required (`1–60`) when `command_type = "PUMP_ON"` and MUST be `null` for other commands.
- In `cmd/ack`: required fields are `v`, `command_id`, `result` (`EXECUTED` | `REJECTED`), `pump_on`, `alarm_on`; `reject_reason` MUST be `null` on `EXECUTED`, or one of `GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID` on `REJECTED`.

#### 5) `config` (`fire/{id}/config`, Retained) and `config/ack` Payloads

```json
{
  "v": 1,
  "version": 5,
  "flame_trigger_level": 2500,
  "smoke_threshold": 2000,
  "gas_threshold": 2200,
  "confirm_cycles_n": 5,
  "max_pump_duration_sec": 60,
  "pump_hold_sec": 10
}
```

```json
{ "v": 1, "version": 5, "result": "APPLIED", "reject_reason": null }
```

- In `config`: all 8 fields are required. In `config/ack`: required fields are `v`, `version`, `result` (`APPLIED` | `REJECTED`); `reject_reason` is `null` or `OUT_OF_RANGE`.

### 6.4. Periodic Intervals and Immediate Trigger Conditions

| Data Stream              | Condition                                                         | Cadence / Trigger Timing                                                      |
| :----------------------- | :---------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| Sensor sampling & filter | Always active internally on `ESP32-DevKit`                        | Hard **1-second** cycle                                                       |
| Normal `telemetry`       | When `system_state = NORMAL`                                      | Every **5 seconds** (~17,280 rows/day)                                        |
| Fast `telemetry`         | During active non-normal states (`WARNING`, `ALARM_*`, `COOLDOWN`)| Every **1 second** for high-resolution React PWA tracking                     |
| Immediate `telemetry`    | Whenever `system_state`, `pump_on`, or `alarm_on` changes value   | **Immediately** (`reason` = `STATE_CHANGE` or `OUTPUT_CHANGE`)                |
| Urgent `event`           | Incident open, severity/type escalation, re-alarm, or close       | **Immediately** (QoS 1)                                                       |
| `status` heartbeat       | Any device while connected to MQTT                                | Immediately upon connect, then every **30 seconds**                           |

### 6.5. Timestamp Resolution Rules

- **For `telemetry`:** ESP32 MUST NOT send a wall-clock timestamp. Backend assigns **server reception time** as `recorded_at` (`telemetry` is live-only QoS 0 with sub-100ms LAN latency, eliminating clock-skew artifacts on charts).
- **For `event` and incident photos:** Actual occurrence timestamps are required because records may be backfilled after offline periods:
  - When online, ESP32 syncs UTC via NTP. Once synced at least once, ESP32's internal software RTC maintains accurate time across WiFi drops.
  - Firmware treats its clock as valid iff `epoch > 1700000000`. If a device cold-boots in an isolated network without NTP, it MUST send `started_at = null` (or omit/empty `X-Captured-At`); Backend substitutes server reception time and sets `is_time_estimated = TRUE`. If a device sends a timestamp more than 5 minutes ahead of server UTC time, Backend MUST also override it with server time and set `is_time_estimated = TRUE`.

### 6.6. Disconnection Buffering, Retries, and Idempotency

| Stream               | Offline Buffering & Retry Mechanism                                                                                                                                                                             | Deduplication / Idempotency Guarantee                                                                                                                                         |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`telemetry`**      | QoS 0, **no buffering, no retry** to conserve ESP32 RAM and flash wear                                                                                                                                          | Not required (dropped packets during outage appear only as a brief gap on charts)                                                                                             |
| **`event`**          | QoS 1 + **10-slot circular buffer in NVS**. Subsequent offline updates for an existing `event_id` **overwrite that `event_id`'s slot in-place** (coalescing), preserving 10 distinct incidents. Cleared on `PUBACK` | Backend checks PK `event_id` and `rev`: **updates iff `incoming.rev > db.rev`** (inserts new row if unseen; safely ignores `incoming.rev <= db.rev`)                          |
| **`cmd`**            | Backend allows command creation only when device is `ONLINE`, max 1 `PENDING` command per device, **never auto-retries** on `TIMEOUT`                                                                           | ESP32 caches the **last 8 processed `command_id`s** in a RAM ring buffer; if QoS 1 redelivers a seen `command_id`, ESP32 re-emits the cached `cmd/ack` **without re-running** |
| **`config`**         | Broker retains the latest message (`retain = true`), automatically delivering it on reconnect                                                                                                                   | ESP32 compares `version`: if `version == applied_version`, re-sends `config/ack` (`APPLIED`) without re-writing NVS flash; if `version < applied_version`, ignores            |
| **Photo Upload (P2)**| Saves JPEG files and upload manifest on MicroSD; retries HTTP POST with backoff `2s → 5s → 15s → 60s`                                                                                                           | PostgreSQL `UNIQUE (event_id, sequence_no)`; on duplicate upload, Backend returns `200 OK {"duplicate": true}` so camera marks the frame synced                               |

---

## 9. FCM Notification Workflow

### 9.1. Role and Fault Isolation Principles

- **Firebase Cloud Messaging (FCM HTTP v1 API)** serves strictly as a **one-way Web Push channel** from Backend to the React PWA Service Worker (`firebase-messaging-sw.js`) on desktop and mobile browsers.
- Tapping a system push notification navigates via the Service Worker directly to the incident detail route (`/incidents/{event_id}`) inside React PWA, where the user views live state and issues control commands via Backend REST API.
- **Firebase Realtime Database and Firestore MUST NOT be used** as a command channel; PostgreSQL is the single source of truth.
- FCM dispatch is completely decoupled from MQTT ingestion via the `notifications` transactional outbox table. Even if FCM is unreachable, Internet is down, or Service Account credentials fail, ESP32 local fire suppression and LAN-based React PWA monitoring/control **MUST continue uninterrupted with zero added latency**.

### 9.2. Notification Trigger Conditions and Deduplication Keys (`dedupe_key`)

Notifications **MUST ONLY be enqueued on meaningful state transitions** and **MUST NEVER be triggered by periodic `telemetry` packets**. Consequently, sustained sensor readings above threshold within the same alarm wave (unchanged `alarm_seq`) enqueue **exactly one notification**.

| Notification `kind`     | Backend Trigger Condition                                                     | Target Recipients                                                 | `dedupe_key` Format                            |
| :---------------------- | :---------------------------------------------------------------------------- | :---------------------------------------------------------------- | :--------------------------------------------- |
| `INCIDENT_WARNING`      | Newly opened incident at `severity = WARNING` (not yet `ALARM`)               | All `is_active` users with at least 1 active `fcm_tokens` row     | `{event_id}:WARNING`                           |
| `INCIDENT_ALARM_FIRE`   | Incident has `incident_type = FIRE` and `incoming.alarm_seq > db.alarm_count` | All `is_active` users with at least 1 active `fcm_tokens` row     | `{event_id}:ALARM_FIRE:{alarm_seq}`            |
| `INCIDENT_ALARM_GAS`    | Incident has `incident_type = GAS_LEAK` and `incoming.alarm_seq > db.alarm_count` | All `is_active` users with at least 1 active `fcm_tokens` row | `{event_id}:ALARM_GAS:{alarm_seq}`             |
| `INCIDENT_CLOSED`       | Incident transitions from `OPEN` to `CLOSED`                                  | All `is_active` users with at least 1 active `fcm_tokens` row     | `{event_id}:CLOSED`                            |
| `INCIDENT_PHOTO`        | (`P2`) Incident reaches `image_sync_status = SYNCED` with `>= 1` photo        | All `is_active` users with at least 1 active `fcm_tokens` row     | `{event_id}:PHOTO`                             |
| `DEVICE_OFFLINE_ALARM`  | Device transitions to `OFFLINE` while owning an `OPEN` incident at `ALARM`    | All `is_active` users with at least 1 active `fcm_tokens` row     | `{event_id}:OFFLINE:{offline_epoch}`           |
| `DEVICE_OFFLINE`        | Device transitions to `OFFLINE` under normal non-alarm conditions             | Active `ADMIN` users with at least 1 active `fcm_tokens` row      | `{device_id}:OFFLINE:{offline_epoch}`          |
| `DEVICE_ONLINE`         | Device returns `ONLINE` after previously being `OFFLINE`                      | Active `ADMIN` users with at least 1 active `fcm_tokens` row      | `{device_id}:ONLINE:{offline_epoch}`           |
| `DEVICE_FAULT`          | Device `faults` array gains a fault code not previously present               | Active `ADMIN` users with at least 1 active `fcm_tokens` row      | `{device_id}:FAULT:{fault_code}:{fault_epoch}` |

> **Post-outage Backfill Behavior:** If a fire starts and fully recovers while WiFi is down, upon reconnecting ESP32 publishes a coalesced snapshot with `alarm_seq = 1, closed = true`. Seeing `alarm_seq (1) > db.alarm_count (0)` AND `closed = true`, Backend enqueues BOTH the fire alarm notification (displaying original `started_at`) and the incident closed notification (`closed_at`), ensuring operators receive complete visibility into the offline incident.

### 9.3. Transactional DB Outbox, Multi-device Fan-out, and FCM Error Handling

1. **Atomic Enqueue:** Within the exact same PostgreSQL transaction that upserts `incidents` (or updates `devices`), Backend executes `INSERT INTO notifications ... ON CONFLICT (user_id, dedupe_key) DO NOTHING` for each eligible recipient. The `UNIQUE (user_id, dedupe_key)` constraint guarantees QoS 1 MQTT duplicates never produce duplicate notifications.
2. **FCM HTTP v1 Message Structure and `INCIDENT_PHOTO` (`P2`) Handling:**
   - Notification content MUST include the **zone (`zone_code`)**, **original timestamp (`started_at`)**, peak sensor readings, pump status, and navigation target `data.url = "/incidents/{event_id}"` (or `"/devices"` for device-level alerts). _(Note: Human-readable `title` and `body` notification strings may be localized to Vietnamese at runtime, whereas all `data.*` payload keys, `kind` enums, and `data.url` routes MUST remain exact.)_
   - **`INCIDENT_PHOTO` (`P2`) Security Rule:** Backend sends `data.url = "/incidents/{event_id}"` so tapping the push opens the incident detail page in React PWA, which fetches images using its authenticated session. _(Because `/api/media/{media_id}` requires a Bearer JWT header, Backend MUST NOT embed protected `/api/media/*` URLs directly into FCM `notification.image` unless short-lived signed URLs are added as a `P3` extension.)_
3. **Multi-device Fan-out Rules:**
   A single `user_id` may hold multiple logged-in browsers/devices in `fcm_tokens`. Every **2 seconds**, the background outbox worker fetches up to 10 `notifications` rows where `status = 'PENDING'` and `next_attempt_at <= NOW()` (prioritizing `INCIDENT_ALARM_*` first). For each notification's `user_id`, Backend queries all `fcm_tokens` with `is_active = TRUE` and dispatches via Firebase Admin SDK (FCM HTTP v1 API):

| FCM HTTP v1 API Outcome                                                                                                                                            | Action on `fcm_tokens` and `notifications`                                                                                                                                                                                                               |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **At least 1 token succeeds (`200 OK`)**                                                                                                                           | Update `notifications.status = 'SENT'`, `sent_at = NOW()` (the user received the alert on at least one active device)                                                                                                                                    |
| **Token returns permanent registration error** (`404 UNREGISTERED`, `registration-token-not-registered`, or `400 INVALID_ARGUMENT`)                                | Immediately set `fcm_tokens.is_active = FALSE` on that dead token so it is never retried. If no active valid tokens remain for that user (and 0 tokens succeeded), mark `notifications.status = 'FAILED'`                                                |
| **Transient error on remaining tokens** (no Internet, DNS failure, timeout, HTTP `5xx` `UNAVAILABLE`/`INTERNAL`, or `429 QUOTA_EXCEEDED`) with 0 successful tokens | Increment `attempts = attempts + 1`. If `attempts < 5`, keep `status = 'PENDING'` and schedule `next_attempt_at` using backoff **5s → 15s → 60s → 5m → 15m**. Once all 5 attempts fail, set `status = 'FAILED'` and record `last_error`                  |
| **Server credential/configuration error** (`401 UNAUTHENTICATED` / `403 PERMISSION_DENIED` due to invalid Service Account JSON or disabled FCM API)                | Immediately mark `notifications.status = 'FAILED'` with `last_error` and log an `ERROR`-level alert for `ADMIN` remediation                                                                                                                              |

```mermaid
sequenceDiagram
    autonumber
    participant M as Mosquitto
    participant B as Backend (MQTT Handler)
    participant DB as PostgreSQL
    participant J as Background Sender (2s)
    participant FCM as FCM HTTP v1 API
    participant SW as React PWA (Service Worker)

    M->>B: Receive event (event_id, rev, alarm_seq)
    B->>DB: BEGIN: Upsert incidents + INSERT notifications (ON CONFLICT DO NOTHING) + COMMIT
    Note over B: MQTT handler finishes immediately (< 20ms), decoupled from Internet
    loop Every 2 seconds
        J->>DB: Fetch due PENDING notifications + active fcm_tokens (is_active=TRUE)
        J->>FCM: Call FCM HTTP v1 (OAuth 2.0 Service Account) for user_id tokens
        alt At least 1 token succeeds (200 OK)
            FCM->>SW: Deliver Web Push (title, body, data.url="/incidents/{event_id}")
            Note over SW: Show OS notification; tap navigates to incident page in PWA
            opt Secondary token returns 404 UNREGISTERED
                J->>DB: UPDATE fcm_tokens SET is_active=FALSE for stale token
            end
            J->>DB: UPDATE notifications SET status='SENT', sent_at=NOW()
        else All tokens fail permanently (404 UNREGISTERED / 400)
            J->>DB: UPDATE fcm_tokens SET is_active=FALSE & notifications SET status='FAILED'
        else Transient failure (Offline / Timeout / 5xx / 429)
            J->>DB: UPDATE notifications SET attempts=attempts+1, next_attempt_at=NOW()+backoff
        else Service Account auth error (401 / 403)
            J->>DB: UPDATE notifications SET status='FAILED', last_error='FCM_AUTH_ERROR'
        end
    end
```
