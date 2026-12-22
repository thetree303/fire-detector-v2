# 01. CONNECTION PROTOCOLS, MQTT CONTRACTS & FCM NOTIFICATION WORKFLOW

_(Streamlined MQTT & FCM Contracts - see overview in `docs/00_OVERVIEW.md`)_

---

## 1. Communication Protocol Matrix

| Connection                     | Protocol                                       | Direction               | Authentication                                                                                 |
| :----------------------------- | :--------------------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------------- |
| `ESP32-DevKit` ↔ `Mosquitto`   | MQTTS 3.1.1 / TLS 1.2 + mTLS (TCP `:8883` LAN) | Bidirectional (Pub/Sub) | X.509 Client Cert (`CN` = `device_id`, e.g. `dk-01`) + `use_identity_as_username` + `acl_file` |
| `Backend` ↔ `Mosquitto`        | MQTT 3.1.1 (TCP `127.0.0.1:1883` localhost)    | Bidirectional           | Dedicated `backend` user in Mosquitto `password_file` and `acl_file` (loopback only)           |
| `React PWA` ↔ `Backend`        | HTTPS REST JSON (Tunnel / LAN)                 | Client → Server         | `Authorization: Bearer <jwt>`                                                                  |
| `Backend` → `FCM HTTP v1 API`  | HTTPS (`fcm.googleapis.com:443`)               | Backend → Cloud         | Firebase Admin SDK (Service Account JSON)                                                      |
| `ESP32-CAM` → `Backend` (`P2`) | HTTP/1.1 POST (`:8080` internal LAN)           | Camera → Server         | `Authorization: Bearer <device_token>` (`SHA-256` hash in `devices` table)                     |

### Mosquitto `acl_file`

Each device's `device_id` MUST match its MQTT `username`. Backend MUST always extract `device_id` from the MQTT topic (`fire/{device_id}/...`), never trusting payload fields.

```text
user backend
topic read  fire/+/telemetry
topic read  fire/+/event
topic read  fire/+/status
topic read  fire/+/cmd/ack
topic write fire/+/cmd
topic write fire/+/config

pattern write fire/%u/telemetry
pattern write fire/%u/event
pattern write fire/%u/status
pattern write fire/%u/cmd/ack
pattern read  fire/%u/cmd
pattern read  fire/%u/config
```

---

## 2. MQTT Topics & Session Rules

| Topic                 | Direction        | QoS | Retained | Purpose                                                              |
| :-------------------- | :--------------- | :-: | :------: | :------------------------------------------------------------------- |
| `fire/{id}/telemetry` | DevKit → Backend |  0  |    No    | Periodic/immediate sensor readings and actuator states               |
| `fire/{id}/event`     | DevKit → Backend |  1  |    No    | Immediate notification whenever `system_state` transitions           |
| `fire/{id}/status`    | DevKit → Backend |  1  | **Yes**  | Device connectivity (`online: true` heartbeat & LWT `online: false`) |
| `fire/{id}/cmd`       | Backend → DevKit |  1  |    No    | Remote control command (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`)      |
| `fire/{id}/cmd/ack`   | DevKit → Backend |  1  |    No    | Immediate execution or rejection result for a remote command         |
| `fire/{id}/config`    | Backend → DevKit |  1  | **Yes**  | Threshold & pump timing configuration synced to ESP32                |

- **ESP32 MQTT Session:** Connect with `clean_session = true`, `keepalive = 30s`, and LWT on `fire/{id}/status` with payload `{"v":1,"online":false}` (`QoS 1`, `retain = true`). Reconnect non-blockingly every 5 seconds when WiFi/MQTT is down so the 1-second local safety loop is NEVER blocked.
- **Retained Status Rule on Backend:** When Backend restarts, Mosquitto delivers retained `fire/+/status` messages with `packet.retain == true`. Backend MUST NOT update `last_seen_at` when `retain == true && online == true` (only live packets refresh `last_seen_at`).

---

## 3. Canonical JSON Payloads (`v: 1`)

### 3.1. `telemetry` (`fire/{id}/telemetry`)

Published every **5 seconds** in `NORMAL`, every **1 second** during `WARNING` / `ALARM_*`, and **immediately** whenever `system_state`, `pump_on`, or `alarm_on` changes:

```json
{
  "v": 1,
  "flame": 120,
  "gas": 390,
  "temperature": 28.5,
  "humidity": 65.0,
  "system_state": "NORMAL",
  "pump_on": false,
  "alarm_on": false,
  "mq_warmup": false,
  "pump_limit": false,
  "manual_alarm": false
}
```

- `flame`, `gas`: integers `0..4095` (higher = higher hazard).
- `temperature` (°C) and `humidity` (%RH): optional numbers from DHT11 (`null` if read fails; purely ambient monitoring — never triggers alarms).
- `system_state`: `"NORMAL"` | `"WARNING"` | `"ALARM_GAS"` | `"ALARM_FIRE"`.
- `pump_on`, `alarm_on`, `mq_warmup`, `pump_limit`, `manual_alarm`: booleans (`pump_limit` is `true` if auto-pump hit `max_pump_duration_sec` cutoff during the current fire; `manual_alarm` is `true` while latched by the physical `GPIO14` button).

### 3.2. `event` (`fire/{id}/event`, QoS 1)

Published immediately whenever `system_state` transitions (e.g., `NORMAL` → `ALARM_FIRE`, `WARNING` → `ALARM_GAS`, `ALARM_FIRE` → `NORMAL`):

```json
{
  "v": 1,
  "system_state": "ALARM_FIRE",
  "flame": 3200,
  "gas": 480,
  "pump_on": true,
  "trigger_source": "SENSOR"
}
```

- `trigger_source` (optional, default `"SENSOR"`): `"SENSOR"` | `"MANUAL_BUTTON"` (when triggered or cleared via the `GPIO14` 5s hold button).

- **Backend Incident Handling on `event`:**
  - When `system_state` enters `WARNING`, `ALARM_GAS`, or `ALARM_FIRE` and the device has no `OPEN` incident: Backend inserts a new `OPEN` row in `incidents` (`started_at = NOW()`, `incident_type = 'GAS_LEAK'` if `ALARM_GAS` or `WARNING`, else `'FIRE'`; `severity = 'WARNING'` or `'ALARM'`).
  - When an existing `OPEN` incident escalates (`WARNING` → `ALARM_*` or `ALARM_GAS` → `ALARM_FIRE`): Backend updates `severity = 'ALARM'` (and upgrades `incident_type` to `'FIRE'` if `ALARM_FIRE`, never downgrading `'FIRE'` to `'GAS_LEAK'`).
  - While an incident is `OPEN`, Backend updates `peak_flame`, `peak_gas`, and `pump_activated` from incoming `event` and `telemetry` packets.
  - When `system_state` returns to `"NORMAL"`: Backend closes the `OPEN` incident (`status = 'CLOSED'`, `closed_at = NOW()`).

### 3.3. `status` (`fire/{id}/status`, Retained)

- Live heartbeat (on connect + every 30s): `{"v":1,"online":true,"fw":"1.0.0","rssi":-60}`
- Broker LWT on disconnect: `{"v":1,"online":false}`

### 3.4. `cmd` (`fire/{id}/cmd`) & `cmd/ack` (`fire/{id}/cmd/ack`)

Command sent by Backend:

```json
{
  "v": 1,
  "command_id": 42,
  "command_type": "PUMP_ON",
  "duration_sec": 15
}
```

- `command_type`: `"PUMP_ON"` | `"PUMP_OFF"` | `"SILENCE_ALARM"`. (`duration_sec` is `1..60` for `PUMP_ON`, omitted or `0` otherwise.)

Acknowledgment returned immediately by ESP32:

```json
{
  "v": 1,
  "command_id": 42,
  "result": "EXECUTED",
  "reject_reason": null,
  "pump_on": true,
  "alarm_on": false
}
```

- `result`: `"EXECUTED"` | `"REJECTED"`.
- `reject_reason`: `null` when `EXECUTED`; `"GAS_HAZARD"` | `"PUMP_LIMIT"` | `"NOT_IN_ALARM"` | `"INVALID"` when `REJECTED`.

### 3.5. `config` (`fire/{id}/config`, Retained)

Published as a retained message by Backend whenever an `ADMIN` updates thresholds/timers; ESP32 validates bounds, applies immediately, and saves to `Preferences` (NVS):

```json
{
  "v": 1,
  "flame_trigger_level": 2500,
  "gas_threshold": 2200,
  "confirm_cycles_n": 5,
  "max_pump_duration_sec": 60,
  "pump_hold_sec": 5
}
```

---

## 4. Direct FCM HTTP v1 Notification Workflow

Instead of a complex database outbox queue, Backend dispatches Web Push notifications **directly and asynchronously** via `firebase-admin` (`messaging().sendEachForMulticast()`) on meaningful incident transitions:

| Notification `kind`   | Trigger Condition on Backend                                | Recipients                   | Click Target (`data.url`)  |
| :-------------------- | :---------------------------------------------------------- | :--------------------------- | :------------------------- |
| `INCIDENT_WARNING`    | New incident opened at `severity = 'WARNING'`               | All active users' FCM tokens | `/incidents/{incident_id}` |
| `INCIDENT_ALARM_FIRE` | Incident enters `ALARM_FIRE` (once per incident fire alarm) | All active users' FCM tokens | `/incidents/{incident_id}` |
| `INCIDENT_ALARM_GAS`  | Incident enters `ALARM_GAS` (once per incident gas alarm)   | All active users' FCM tokens | `/incidents/{incident_id}` |
| `INCIDENT_CLOSED`     | Open incident transitions to `CLOSED`                       | All active users' FCM tokens | `/incidents/{incident_id}` |
| `DEVICE_OFFLINE`      | Device transitions from `ONLINE` to `OFFLINE`               | Active `ADMIN` FCM tokens    | `/devices`                 |

- **No Spam Guarantee:** Push notifications are triggered **only on state transitions** (never on periodic 1s/5s `telemetry`), so sustained high sensor readings send **exactly 1 alarm push**.
- **Dead Token Cleanup:** If FCM returns `messaging/registration-token-not-registered` or `messaging/invalid-argument` for any token, Backend immediately sets `fcm_tokens.is_active = FALSE` for that token. Any network/FCM error is caught and logged without blocking MQTT ingestion.
