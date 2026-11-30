# PROJECT IMPLEMENTATION PROGRESS

_(Aligned strictly with the 6-Phase Roadmap in Section 15.1 and the 12 Acceptance Test Cases in Section 15.2 of `SYSTEM_DESIGN.md`)_

> **Usage Guide:** Update `[ ]` to `[x]` immediately after implementing and verifying each item in practice. The exact specification files required for each phase are listed at the top of every section to minimize context window overhead.

---

## 6-Phase Implementation Overview (Section 15.1)

|   Phase     | Core Work Package                                                                 | Priority |       Status        |
| :---------: | :-------------------------------------------------------------------------------- | :------: | :-----------------: |
| **Phase 1** | Local safety firmware on `ESP32-DevKit` (no WiFi/MQTT required)                   |  **P0**  | `[ ]` Not started   |
| **Phase 2** | Backend, Mosquitto & PostgreSQL infrastructure (9 tables + MQTT Ingest)           |  **P0**  | `[ ]` Not started   |
| **Phase 3** | Offline NVS incident queue & NTP sync on `ESP32-DevKit`                           |  **P0**  | `[ ]` Not started   |
| **Phase 4** | FCM Outbox, HTTPS Tunnel & core monitoring React PWA (Complete MVP)               |  **P0**  | `[ ]` Not started   |
| **Phase 5** | Remote control & administration on React PWA (`cmd/ack`, `config/ack`, `OFFLINE`) |  **P1**  | `[ ]` Not started   |
| **Phase 6** | `ESP32-CAM` scene photo capture & synchronization over UART & HTTP                |  **P2**  | `[ ]` Not started   |

---

## Phase 1: Local Safety Firmware on `ESP32-DevKit` (`P0`)

_Required specs: `docs/00_OVERVIEW.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`_

- [ ] **Fail-Safe Boot & GPIO Init (`setup()`):** On the very first line of `setup()`, de-energize Pump Relay (`GPIO26`), Buzzer (`GPIO27`), and Warning LED (`GPIO25`); initialize `ADC1` sensor channels (`GPIO34` flame, `GPIO35` MQ-2 smoke, `GPIO32` MQ-6 gas) and physical silence button (`GPIO33`, `INPUT_PULLUP`, 50 ms software debounce).
- [ ] **ADC Sampling & Noise Filtering (hard 1s cycle):** Sample 5 readings spaced 10 ms apart per sensor, compute trimmed mean (drop min/max, average middle 3), normalize 12-bit ADC `0–4095` (invert `4095 - raw` if flame sensor outputs active-low voltage near flame).
- [ ] **Sensor Fault Detection (`Sensor Fault`):** Flag sensor faults (`FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`) when pinned at dead-band rails `0` or `4095` continuously for `FAULT_CYCLES = 10s` (emit `null`, reset breach counter, disable automatic pump on `FLAME_SENSOR` fault); auto-recover after 10 consecutive valid cycles.
- [ ] **Gas Heater Warm-up Flag (`mq_warmup`):** During the first `MQ_WARMUP_SEC = 60s` after power-on, bypass MQ-2/MQ-6 threshold evaluation while **monitoring the IR flame sensor immediately from second zero**.
- [ ] **5-State Fire Detection FSM:** Implement full transitions `NORMAL` ↔ `WARNING` (`WARN_CYCLES = 3s`) ↔ `ALARM_GAS` / `ALARM_FIRE` (`confirm_cycles_n = 5s` default) → `COOLDOWN` (`COOLDOWN_SEC = 60s`) → `NORMAL` with `< 0.9 × threshold` recovery hysteresis across `CLEAR_CYCLES = 5s`; generate `event_id` (UUID v4), `rev`, `alarm_seq`, `peak_*`.
- [ ] **Unified 7-State Pump FSM:** Implement `IDLE`, `MANUAL_RUNNING`, `AUTO_RUNNING`, `AUTO_HOLD` (`pump_hold_sec = 10s`), `AUTO_REST` (`PUMP_REST_SEC = 10s`), `OVERRIDE_HOLD` (`60s`), and `LOCKOUT` (emit `"PUMP_LIMIT"` after `PUMP_MAX_CYCLES = 3` cycles); **hard-inhibit pump in `ALARM_GAS`**.
- [ ] **Physical Silence Button & Hardware Watchdog:** Isolate `alarm_silenced` flag (mutes buzzer only, preserves LED and pump; auto-unsilences on escalation/re-alarm); arm `10-second` Hardware Task Watchdog Timer.
- [ ] **Phase 1 Acceptance Gate:** With WiFi completely disconnected, board detects flame/gas, rejects transient spikes `< N` seconds (`TC-01`, `TC-02`, `TC-03`, `TC-04`, `TC-05`), drives buzzer/pump per rules, and shuts off safely.

---

## Phase 2: Backend, Mosquitto & PostgreSQL Infrastructure (`P0`)

_Required specs: `docs/00_OVERVIEW.md`, `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/04_DATABASE_SCHEMA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **PostgreSQL Setup & 9-Table Migrations:** Create all 9 tables (`users`, `fcm_tokens`, `devices`, `device_configs`, `sensor_readings`, `device_commands`, `incidents`, `incident_media`, `notifications`) with all `PK`, `FK`, `UQ`, `CHECK`, Indexes, and 2 Partial Unique Indexes (`uq_one_pending_cmd_per_device`, `uq_one_open_incident_per_device`); seed `INIT_ADMIN_USER`.
- [ ] **Eclipse Mosquitto Configuration:** Configure `mosquitto.conf` (`allow_anonymous false`, `persistence true`, `max_queued_messages 1000`), provision `password_file` and `acl_file` authorizing `backend` and locking devices to `fire/%u/...`.
- [ ] **Baseline WiFi & MQTT on `ESP32-DevKit`:** Connect with `clean_session = true`, `keepalive = 30s`, LWT `{"v": 1, "online": false}` (QoS 1, `retain = true`); publish `telemetry` (5s in `NORMAL`, 1s during incidents, immediate on state/output change), `event` (QoS 1), and `status` heartbeat (30s).
- [ ] **Backend MQTT Ingest:** Connect with persistent session (`clean_session = false`, `client_id = "fire-backend-main"`), extract `device_id` strictly from topic path, and validate `v: 1` JSON schemas.
- [ ] **Persistence & Idempotent Deduplication:**
  - Ingest `telemetry` → insert `sensor_readings` (`recorded_at = NOW()`) and update `devices.faults`, `last_seen_at`.
  - Ingest `event` → upsert `incidents` **iff `incoming.rev > db.rev`**; auto-close stale `OPEN` incident with `DEVICE_REBOOT` if a new open `event_id` arrives; enforce `is_time_estimated` timestamp rules.
  - Ingest `status` → update `ONLINE`/`OFFLINE` (do NOT refresh `last_seen_at` if MQTT `retain == true` and `online == true`).
- [ ] **`sensor_readings` Retention Job & `/api/health`:** Implement daily job deleting telemetry older than 30 days and `/api/health` checking PostgreSQL + MQTT liveness.
- [ ] **Phase 2 Acceptance Gate:** ESP32 persists live data into PostgreSQL; rebooting ESP32, restarting Backend, or replaying duplicate MQTT packets creates zero duplicate/corrupt rows.

---

## Phase 3: Offline NVS Queue & NTP Sync on `ESP32-DevKit` (`P0`)

_Required specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **NTP UTC Synchronization:** Configure UTC NTP sync on ESP32 and validate `epoch > 1700000000` (send `started_at = null` / `closed_at = null` when unsynced so Backend assigns server time with `is_time_estimated = TRUE`).
- [ ] **10-Slot Coalescing Circular NVS Queue:** While MQTT is disconnected, write/overwrite the latest cumulative snapshot per `event_id` in its matching NVS slot (up to 10 distinct incidents); clear a slot ONLY after receiving MQTT `PUBACK`.
- [ ] **Stale Open Incident Recovery on Reboot (`DEVICE_REBOOT`):** Persist `open_event_id` in NVS upon incident creation; if `setup()` detects an unclosed `open_event_id` after reboot, enqueue a closing snapshot (`closed = true`, `close_reason = "DEVICE_REBOOT"`) into NVS.
- [ ] **Non-blocking Reconnect Backoff:** Retry WiFi/MQTT asynchronously using `1s → 2s → 4s → 8s → ... → max 60s` (+ `0–500 ms` jitter) with zero impact on the 1-second sensor/safety loop.
- [ ] **Phase 3 Acceptance Gate:** Power off WiFi Router, run a test fire through full recovery, power Router back on → complete incident syncs accurately to PostgreSQL (`TC-06`, `TC-07`).

---

## Phase 4: FCM Outbox, HTTPS Tunnel & Core Monitoring React PWA (`P0` — Complete MVP)

_Required specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **Backend Auth & FCM Token APIs:** Implement `POST /api/auth/login` (`bcrypt`/`argon2`, 8h JWT, 15m lockout `423` after 5 failed attempts), `GET /api/auth/me`, `POST /api/fcm-tokens` (upsert reassigning `user_id`), and `DELETE /api/fcm-tokens` (revoke on logout).
- [ ] **Backend Monitoring APIs:** Implement `GET /api/status` (dynamically computing `latest_reading.stale`), `GET /api/devices/{id}/readings` (supporting `bucket_sec`, max 1,500 points), `GET /api/incidents`, and `GET /api/incidents/{event_id}`.
- [ ] **Transactional DB Outbox & 2s FCM Sender Job:** Atomically insert `notifications` (`ON CONFLICT (user_id, dedupe_key) DO NOTHING`) inside incident/device transactions; dispatch FCM HTTP v1 multi-device fan-out via Firebase Admin SDK, deactivate dead `404 UNREGISTERED` / `400` tokens, and apply 5-step retry backoff (`5s → 15m`).
- [ ] **React PWA Bootstrap & Service Worker:** Configure React + Vite + `vite-plugin-pwa` + `manifest.webmanifest` + `firebase-messaging-sw.js` (`notificationclick` deep-linking to `/incidents/{event_id}`); wire login/logout flows to register/revoke `fcm_tokens`.
- [ ] **Core Monitoring Views on React PWA:** Dashboard (polling `/api/status` every 3s, rendering sensor values, `system_state`, `pump_on`, `alarm_on`, `mq_warmup`, `faults`), Sensor History Charts, Incident List, and Incident Detail `/incidents/{event_id}`.
- [ ] **HTTPS Tunnel Publishing:** Serve static `dist/` from Backend and expose `/` and `/api` via `Tailscale Funnel` or `Cloudflare Tunnel` (blocking `/device-api` from non-LAN sources).
- [ ] **Phase 4 Acceptance Gate (MVP):** Fire detected → local suppression → DB persisted → mobile Web Push received → tap opens incident page in React PWA; logged-out device stops receiving pushes (`TC-08`, `TC-09`).

---

## Phase 5: Remote Control & Administration on React PWA (`P1`)

_Required specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [ ] **`cmd` & `config` Handling on `ESP32-DevKit`:**
  - Subscribe `fire/{id}/cmd` (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`), deduplicate via 8-entry `command_id` RAM ring buffer, enforce `expires_at` (only when NTP is valid), enforce `ALARM_GAS` (`GAS_HAZARD`) and `LOCKOUT` (`PUMP_LOCKOUT`) guards, publish `cmd/ack` and immediate `telemetry` (`OUTPUT_CHANGE`).
  - Subscribe `fire/{id}/config` (retained), validate safe bounds (`OUT_OF_RANGE`), apply when `version > applied_version`, persist in NVS, and reply `config/ack` (`APPLIED`).
- [ ] **Backend Command, Config & Timeout Scanner APIs:**
  - Implement `POST /api/devices/{id}/commands`, `GET /api/commands/{command_id}`, `GET /api/devices/{id}/commands`, and the 2-second `TIMEOUT` sweep job (marks expired after 10s, never auto-retries).
  - Implement `GET` / `PUT /api/devices/{id}/config` (publish retained `fire/{id}/config` and update `applied_version` upon `config/ack`).
- [ ] **`OFFLINE` Watchdog & Hardware Fault Alerts:** Complete 90-second heartbeat watchdog + LWT handler, enqueuing `DEVICE_OFFLINE_ALARM`, `DEVICE_OFFLINE`, `DEVICE_ONLINE`, and `DEVICE_FAULT`.
- [ ] **`ADMIN` Management APIs:** Implement `GET`/`POST`/`DELETE /api/devices`, `POST /api/devices/{id}/rotate-token`, and `GET`/`POST`/`PATCH /api/users` (preventing self-lockout or demoting/disabling the last active `ADMIN`).
- [ ] **Remote Control & Admin Views on React PWA:**
  - Pump On (`duration_sec` 1–60s), Pump Off, and Silence Alarm controls strictly obeying the **Pump State Synchronization UI Matrix (No Optimistic UI)**.
  - Threshold & Pump Config screen (showing `version` vs `applied_version` sync badge), Device Management screen, and User Management screen (`ADMIN` only).
- [ ] **Phase 5 Acceptance Gate:** React PWA accurately reflects hardware pump state; blocks `PUMP_ON` during gas leak (`GAS_HAZARD`); detects device offline within `<= 90s` (`TC-10`, `TC-11`, `TC-12`).

---

## Phase 6: `ESP32-CAM` Scene Photo Capture & Sync (`P2`)

_Required specs: `docs/03_FIRMWARE_ESP32_CAM_P2.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [ ] **Non-blocking UART on `ESP32-DevKit`:** Send `START:<event_id>` upon entering `ALARM_*` and `STOP` upon entering `COOLDOWN` or stepping down from `ALARM_FIRE` to `WARNING` over `UART2` (`GPIO17`/`GPIO16`, `115200 8N1`); retry asynchronously `500 ms × 3`, appending `"CAMERA"` to `faults` on failure without blocking safety control.
- [ ] **Capture & 1-Bit MicroSD Firmware on `ESP32-CAM`:** Initialize MicroSD in **1-bit mode** (`GPIO14`, `GPIO15`, `GPIO2`), wire UART (`GPIO13` RX, `GPIO4` TX, avoid `GPIO12`), capture 1 VGA JPEG/s to `/events/<event_id>/<seq>.jpg` + `index.txt` (capped at 60 frames or 120s/incident; evict oldest synced incident when SD > 85%), and publish MQTT `status` heartbeat + LWT.
- [ ] **LAN HTTP Photo Sync & `/device-api` Endpoints:**
  - Backend: implement `POST /device-api/events/{event_id}/images` (`SHA-256` Device Token auth, LAN IP guard, JPEG validation `<= 200 KB`, server-generated path preventing Path Traversal, `200 {"duplicate": true}` on duplicate), `POST /device-api/events/{event_id}/images/complete` (sets `image_sync_status = 'SYNCED'` and enqueues `INCIDENT_PHOTO`), and `GET /api/media/{media_id}`.
  - `ESP32-CAM`: background uploader with `2s → 5s → 15s → 60s` backoff (retain & retry in 5s on `404 EVENT_NOT_FOUND`), calling `/complete` once all frames are uploaded.
- [ ] **Incident Photo Gallery on React PWA:** Fetch and render the scene photo sequence with `captured_at` timestamps inside `/incidents/{event_id}` (fetched via Bearer JWT header into Object URLs) upon tapping `INCIDENT_PHOTO` notifications.
- [ ] **Phase 6 Acceptance Gate:** During alarms, `/incidents/{event_id}` displays the full scene photo sequence and delivers `INCIDENT_PHOTO` push once synced (including post-outage backfill).

---

## Master Acceptance Test Checklist (Section 15.2)

- [ ] **TC-01:** Autonomous fire alarm and water pump activation while **WiFi Router is powered OFF**.
- [ ] **TC-02:** Zero false alarm when sweeping flame/light briefly for `1–2 seconds`.
- [ ] **TC-03:** Post-fire `pump_hold_sec` (10s) → `COOLDOWN` (60s) → `NORMAL` transition after flame is extinguished.
- [ ] **TC-04:** Gas leak alarm `ALARM_GAS` — buzzer/LED active, **water pump strictly OFF**.
- [ ] **TC-05:** Runs/rests across max 3 pump cycles, then enters `LOCKOUT` and reports `"PUMP_LIMIT"`.
- [ ] **TC-06:** Fire starts and ends while WiFi is OFF → restoring WiFi syncs 1 closed incident and delivers non-duplicated FCM pushes.
- [ ] **TC-07:** Pressing physical `RST` while pumping → immediately turns pump/buzzer OFF on boot and closes prior incident with `DEVICE_REBOOT`.
- [ ] **TC-08:** Sensor high continuously for 3 minutes sends **exactly 1 FCM push**; tap opens `/incidents/{event_id}`; logout stops pushes.
- [ ] **TC-09:** WAN Internet down (LAN up) → incident visible immediately on LAN PWA; restoring Internet auto-retries and delivers FCM push.
- [ ] **TC-10:** Manual 15s pump on in `NORMAL` → `PENDING` → `EXECUTED` → `PUMP ON` via `telemetry` → auto-off after 15s.
- [ ] **TC-11:** `PUMP_ON` during `ALARM_GAS` rejected with `GAS_HAZARD`; unplugged ESP32 returns `409` or `TIMEOUT` after 10s without false ON UI.
- [ ] **TC-12:** Disconnecting flame sensor analog wire > 10s → emits `flame = null`, `"FLAME_SENSOR"` fault, no false pumping, `ADMIN` receives `DEVICE_FAULT`.
