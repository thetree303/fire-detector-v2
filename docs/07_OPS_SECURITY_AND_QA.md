# 07. ERROR HANDLING, SECURITY, DEPLOYMENT & ACCEPTANCE QA (OPS, SECURITY & QA)

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Full Section 12, Section 13.2, Full Section 14, Section 15.2, and Appendix A; see hardware safety rules from Section 13.1 in `docs/02_FIRMWARE_ESP32_DEVKIT.md`)_

---

## 12. Error Handling and Recovery

Every failure mode has an explicit owning component and enforces one foundational invariant: **network or server-layer failures MUST NEVER degrade `ESP32-DevKit`'s autonomous local fire protection**.

|   #    | Failure / Fault Scenario                                                   | Required Recovery Behavior & Safeguards                                                                                                                                                                                                                                                                                                                                                                                                       | Owning Components                       |
| :----: | :------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- |
| **1**  | **ESP32 loses connectivity to Backend / WiFi / Mosquitto**                 | Local sensor polling, fire confirmation, and buzzer/pump control **continue uninterrupted**. QoS 0 `telemetry` packets are dropped. All new or updated incidents coalesce by `event_id` into the **10-slot circular NVS buffer**. The non-blocking network task retries with `1s → 60s` backoff; upon reconnect, it flushes NVS slots sequentially and clears each slot ONLY upon receiving MQTT `PUBACK`.                                     | `ESP32-DevKit`                          |
| **2**  | **Backend process stops (Mosquitto remains running)**                      | ESP32 operates and publishes to Mosquitto normally. Because Backend connects with `clean_session = false` and Mosquitto enables `persistence true`, QoS 1 `event` packets are buffered at the broker (up to 1,000 messages). Upon restart, Backend drains all queued events, writes to PostgreSQL, and dispatches FCM HTTP v1 notifications carrying original `started_at` timestamps. While Backend is down, React PWA reports server offline. | `Mosquitto`, `Backend`                  |
| **3**  | **Database (PostgreSQL) unavailable**                                      | REST APIs return `503 Service Unavailable`. For incoming MQTT `event` packets while PostgreSQL is unreachable, Backend retries DB writes up to 3 times (`1s, 3s, 5s` intervals); if still failing, Backend buffers up to 100 events in bounded RAM and temporarily disconnects its MQTT client until PostgreSQL recovers so Mosquitto retains subsequent QoS 1 packets. Local buzzer and pump on ESP32 are completely unaffected.               | `Backend`                               |
| **4**  | **FCM HTTP v1 API error, Internet outage, or expired push token**          | PostgreSQL incident persistence already committed beforehand, so operators opening React PWA on the internal LAN see alerts immediately. The background outbox worker retries transient network/`5xx`/`429` errors across a 5-step backoff (`5s → 15m`). Dead tokens returning `404 UNREGISTERED` / `400 INVALID_ARGUMENT` are immediately marked `fcm_tokens.is_active = FALSE` without impacting the user's other active devices.              | `Backend`                               |
| **5**  | **Open wire, short circuit, or stuck-at-rail sensor reading**              | When an ADC channel stays pinned at `0` or `4095` continuously for 10 cycles (`10 seconds`), ESP32 flags that sensor faulted: resets its breach counter to `0`, excludes it from threshold checks, sends `null` in `telemetry`, and adds its code to `faults`. On `FLAME_SENSOR` fault, automatic pumping is disabled to prevent false flooding while smoke/gas alarms remain active; Backend dispatches `DEVICE_FAULT` to `ADMIN`s. Auto-clears after 10 consecutive valid cycles. | `ESP32-DevKit`, `Backend`               |
| **6**  | **Unexpected ESP32 reboot (power loss, brown-out, Watchdog reset)**        | On the very first line of `setup()`, configure GPIOs to **de-energize pump relay, buzzer, and LEDs**, initialize FSM to `NORMAL`, and start the 60s `mq_warmup` window. NEVER restore prior pump-on state. If NVS still holds an `open_event_id` from before the reset, enqueue a closing snapshot (`close_reason = "DEVICE_REBOOT"`) into the NVS queue. If physical flame still exists, ESP32 re-confirms `N` fresh cycles before opening a new incident and pumping. | `ESP32-DevKit`                          |
| **7**  | **Remote pump command rejected or unacknowledged**                         | On safety violation (active `ALARM_GAS`, `LOCKOUT`, or expired TTL), ESP32 immediately replies `cmd/ack` with `result = "REJECTED"` and `reject_reason`. If packet loss causes > 10s with no `cmd/ack`, Backend's background job marks the command `TIMEOUT` and **MUST NOT auto-retry** (preventing surprise delayed pumping). React PWA surfaces the rejection/timeout and keeps the pump badge strictly synced to `telemetry`.               | `ESP32-DevKit`, `Backend`, `React PWA`  |
| **8**  | **Device disconnects during an active fire alarm**                         | On-site, ESP32 autonomously completes pumping, hold, rest/re-pump, or `COOLDOWN`/`NORMAL` recovery. Server-side, upon receiving LWT `offline` or > 90s silence, Backend marks the device `OFFLINE`, **keeps the incident `OPEN`**, displays a red offline-alarm banner on React PWA, and dispatches `DEVICE_OFFLINE_ALARM` to **all active users**. Upon reconnection, NVS `event` snapshots accurately update/close the incident.             | `ESP32-DevKit`, `Backend`               |
| **9**  | **Duplicate packets or duplicate commands on Backend or ESP32**            | - Duplicate/stale `event`: Backend ignores `incoming.rev <= db.rev`.<br/>- Retransmitted MQTT `cmd`: ESP32 checks its 8-entry `command_id` RAM ring buffer and re-sends the cached `cmd/ack` without re-triggering the pump.<br/>- Double-click on React PWA: partial unique index `WHERE status = 'PENDING'` rejects with `409 COMMAND_IN_PROGRESS`.<br/>- Duplicate photo: `UNIQUE (event_id, sequence_no)` returns `200 {"duplicate": true}`.<br/>- Duplicate push: `UNIQUE (user_id, dedupe_key)` safely ignores. | `Backend`, `PostgreSQL`, `ESP32-DevKit` |
| **10** | **Firmware task hang / infinite loop**                                     | Enable ESP32 Hardware Task Watchdog Timer (`10 seconds`); if the control loop stalls and fails to feed the watchdog, the MCU automatically resets into the safe boot default state (Scenario #6).                                                                                                                                                                                                                                            | `ESP32-DevKit`                          |

---

## 13.2. Course-Appropriate System Security

- **Authentication, RBAC, and Push Session Hygiene:** Hash user passwords with `bcrypt` or `argon2`; enforce a 15-minute temporary login lockout (`423 Locked`) after 5 consecutive failed password attempts; enforce `ADMIN` role guards server-side on all configuration and management endpoints. On shared browsers/devices, `POST /api/fcm-tokens` reassigns token ownership to the newly authenticated `user_id`, and `DELETE /api/fcm-tokens` revokes the token immediately upon logout to prevent cross-account notification leakage.
- **IoT Device Authentication & Isolation:** Disable anonymous MQTT access (`allow_anonymous false`); assign per-device passwords and enforce `%u` topic isolation via Mosquitto `acl_file`. For `ESP32-CAM`, store only the `SHA-256` digest of its HTTP Device Token, cap upload bodies at `<= 200 KB`, validate JPEG magic bytes/format, and generate server-side storage paths (`events/<uuid>/<seq>.jpg`) to prevent Path Traversal attacks.
- **Secrets Management:** Inject `FIREBASE_SERVICE_ACCOUNT_PATH` (Firebase Admin SDK Service Account JSON path), `JWT_SECRET`, `DATABASE_URL`, and Backend MQTT credentials via environment variables. Both `.env` and the Service Account JSON file **MUST be listed in `.gitignore` and NEVER committed to Git**. _(Note: Client-side `firebaseConfig` and `vapidKey` in React PWA are public Web Push identifiers by Firebase design and cannot send push notifications.)_
- **Transport Encryption & User-Network vs. Device-LAN Segmentation:**
  - Publish **React PWA** and `/api` user endpoints over **valid HTTPS** (**Tailscale Funnel** or **Cloudflare Tunnel**) to satisfy browser Service Worker / Web Push security requirements and encrypt JWTs/credentials over mobile networks.
  - Restrict edge devices (`ESP32-DevKit`, `ESP32-CAM`) to communicating with `Mosquitto (:1883)` and `/device-api (:8080)` **strictly inside the internal LAN** (matching `ESP32-CAM` RAM constraints when uploading JPEGs). **NEVER expose port `:1883` to the Internet**, and enforce Backend middleware that rejects any `/device-api` request arriving through the public tunnel or from non-LAN source IPs.

---

## 14. Deployment Architecture

All server components deploy cleanly onto **a single personal computer (Laptop/Mini PC) or Raspberry Pi** connected to the same 2.4 GHz WiFi LAN as the ESP32 boards, paired with a lightweight HTTPS tunnel agent (`Tailscale Funnel` or `cloudflared`) exposing React PWA.

```mermaid
flowchart TB
    subgraph WIFI_LAN ["Internal 2.4 GHz WiFi / LAN (Lab / Demo Zone)"]
        direction TB
        ROUTER["WiFi Router / Access Point (DHCP Static Lease by MAC for Server)"]

        subgraph HOST ["Single Host Machine (Laptop / Mini PC / Raspberry Pi)"]
            direction TB
            MOSQ["Eclipse Mosquitto - TCP :1883 (LAN only)"]
            APP["Backend + Static React PWA - HTTP :8080 (LAN)"]
            TUNNEL["HTTPS Tunnel Agent (Tailscale Funnel / Cloudflare Tunnel)"]
            PG[("PostgreSQL - TCP :5432 (127.0.0.1 only)")]
            STORAGE[("Local Media Dir ./data/images")]

            MOSQ <-->|"127.0.0.1:1883"| APP
            APP <-->|"127.0.0.1:5432"| PG
            APP <--> STORAGE
            TUNNEL <-->|"Proxy / and /api to 127.0.0.1:8080"| APP
        end

        DEVKIT["ESP32-DevKit (Sensors + Buzzer + LED + Pump Relay)"]
        CAM["ESP32-CAM - P2 (Camera + MicroSD)"]

        DEVKIT <-->|"3-wire UART (TX, RX, GND)"| CAM
        ROUTER --- HOST
        ROUTER --- DEVKIT
        ROUTER --- CAM

        DEVKIT <-->|"MQTT :1883 (LAN)"| MOSQ
        CAM -->|"MQTT :1883 (status - LAN)"| MOSQ
        CAM -->|"HTTP :8080 (/device-api JPEG POST - LAN)"| APP
    end

    INTERNET(("Internet"))
    FCM_CLOUD["Firebase Cloud Messaging (fcm.googleapis.com:443)"]
    NTP_SRV["NTP Server (pool.ntp.org:123)"]
    PWA_CLIENT["React PWA on Mobile / Desktop (Service Worker + Web Push)"]

    ROUTER -.->|"WAN Uplink"| INTERNET
    TUNNEL <-->|"Outbound HTTPS Tunnel (:443)"| INTERNET
    INTERNET <-->|"Valid HTTPS (PWA + /api)"| PWA_CLIENT
    APP -->|"HTTPS Outbound (OAuth 2.0)"| FCM_CLOUD
    FCM_CLOUD -->|"Web Push Notification"| PWA_CLIENT
    DEVKIT -.->|"UDP :123"| NTP_SRV
    CAM -.->|"UDP :123"| NTP_SRV
    INTERNET --- FCM_CLOUD
    INTERNET --- NTP_SRV
```

**Production-Ready Reference Configuration:**

- **Host Packaging:** Run directly or via `docker-compose.yml` comprising `postgres`, `mosquitto`, `backend` (serving the compiled React PWA `dist/` bundle including `manifest.webmanifest` and `firebase-messaging-sw.js` at `/`), and `tunnel` (`cloudflared` or `tailscale funnel`). Bind PostgreSQL strictly to `127.0.0.1:5432`, and expose Mosquitto `:1883` strictly on the local LAN.
- **Minimal `mosquitto.conf`:**
  ```text
  listener 1883 0.0.0.0
  allow_anonymous false
  password_file /mosquitto/config/password_file
  acl_file /mosquitto/config/acl_file
  persistence true
  persistence_location /mosquitto/data/
  max_queued_messages 1000
  ```
- **Backend Environment Variables:** `PORT=8080`, `DATABASE_URL`, `MQTT_BROKER_URL=mqtt://localhost:1883`, `MQTT_USERNAME=backend`, `MQTT_PASSWORD`, `JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT_PATH=./secrets/firebase-service-account.json`, `IMAGE_STORAGE_DIR=./data/images`, `PUBLIC_PWA_URL=https://<tunnel-domain>`, `INIT_ADMIN_USER`, `INIT_ADMIN_PASSWORD`.
- **React PWA Build Environment Variables (`Vite`):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_VAPID_KEY`.

---

## 15.2. Acceptance Test Cases (`TC-01`..`TC-12`)

|    ID     | Test Scenario                                                                                                              | Expected Pass Criteria                                                                                                                                                                                       |
| :-------: | :------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TC-01** | Apply test flame to flame sensor while **WiFi Router is powered OFF**                                                      | After exactly `confirm_cycles_n` seconds: transitions to `ALARM_FIRE`, buzzer sounds, LED turns solid ON, water pump activates                                                                               |
| **TC-02** | Sweep a brief spark / flashlight across flame sensor for `1–2 seconds` then remove                                         | Breach counter increments then resets to `0`; system remains in `NORMAL` with **zero** false alarm                                                                                                           |
| **TC-03** | Extinguish an active test flame                                                                                            | After `CLEAR_CYCLES` (5s), pump continues for `pump_hold_sec` (10s) then turns OFF, enters `COOLDOWN` (60s), then returns to `NORMAL`                                                                        |
| **TC-04** | Release unlit butane gas onto MQ-6 sensor for `N` consecutive seconds                                                      | Transitions to `ALARM_GAS`, buzzer and fast-blinking LED turn ON, gas alert sent; **water pump MUST remain strictly OFF**                                                                                    |
| **TC-05** | Sustain test flame continuously beyond 3 cycles of `max_pump_duration_sec`                                                 | Pump runs and rests (`PUMP_REST_SEC`) across exactly 3 cycles, then shuts off into `LOCKOUT`, emits `"PUMP_LIMIT"` fault, while buzzer stays ON                                                              |
| **TC-06** | Trigger fire while WiFi is OFF, wait until fire fully recovers, then restore WiFi                                          | PostgreSQL records exactly 1 closed incident with accurate `peak_flame`, `started_at`, `closed_at`; installed mobile React PWA receives both fire alarm and resolved FCM pushes with zero duplicates         |
| **TC-07** | Press physical `RST` button on `ESP32-DevKit` while in `ALARM_FIRE` with pump running                                      | Pump and buzzer turn OFF immediately upon boot; prior open incident closes with `DEVICE_REBOOT`; pump does NOT auto-restart if flame is gone                                                                 |
| **TC-08** | Keep sensor above threshold continuously for 3 minutes (with Internet up, React PWA backgrounded); tap push, then log out  | Phone receives **exactly 1 FCM push** on initial confirmation; tapping push opens `/incidents/{event_id}`; after clicking Logout (`DELETE /api/fcm-tokens`), that device receives no further alerts          |
| **TC-09** | Unplug WAN Internet from router (keep LAN up), trigger fire alarm, restore WAN Internet 2 minutes later                    | Opening React PWA via LAN IP shows the active incident immediately; queued `notifications` rows auto-retry and deliver FCM Web Push once Internet returns                                                    |
| **TC-10** | Click `"Turn Pump On (15s)"` in React PWA while system is `NORMAL`                                                         | Command shows `PENDING` → receives `ack` (`EXECUTED`) → hardware pump badge switches to `PUMP ON` from `telemetry` → automatically turns OFF after 15s                                                       |
| **TC-11** | Send `PUMP_ON` during `ALARM_GAS` or after unplugging `ESP32-DevKit` power                                                 | During `ALARM_GAS`: ESP32 returns `REJECTED (GAS_HAZARD)`. Unplugged: API rejects with `409` (if already `OFFLINE`) or marks `TIMEOUT` after 10s; UI NEVER shows pump ON                                     |
| **TC-12** | Disconnect flame sensor analog wire so ADC pins at `0` / `4095` for > 10 seconds                                           | ESP32 sends `flame = null`, adds `"FLAME_SENSOR"` to `faults`, does NOT false-trigger pump; `ADMIN` receives `DEVICE_FAULT` push notification                                                                |

---

## Appendix A. Standardized Engineering Resolutions for High-Risk Edge Cases

|  #  | Common IoT Course Project Pitfall                                                                                                      | Standardized Resolution in This Specification                                                                                                                                                                     |
| :-: | :------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|  1  | Gas sensor heater warm-up locks out the entire system for 60s, missing a real fire immediately after boot/reset                        | `mq_warmup` flag bypasses ONLY MQ-2/MQ-6 for the first 60s while keeping IR flame detection and suppression active from second zero (Section 7.2)                                                                 |
|  2  | Manual pump commands and automatic suppression race when a fire or gas leak occurs mid-manual run                                      | Unified **7-state Pump FSM** (`IDLE`, `MANUAL_RUNNING`, `AUTO_RUNNING`, `AUTO_HOLD`, `AUTO_REST`, `OVERRIDE_HOLD`, `LOCKOUT`) with deterministic priority transitions (Section 8.2)                               |
|  3  | Silencing buzzer (`SILENCE_ALARM` / physical button) desyncs UI or accidentally turns off water pump                                   | Dedicated `alarm_silenced` flag mutes buzzer ONLY, preserves LEDs and pump, emits immediate `telemetry` (`OUTPUT_CHANGE`), auto-unsilences on escalation/re-alarm, and sends `UART: STOP` on `ALARM_FIRE` → `WARNING` (Sections 7.3, 8.2) |
|  4  | Peak sensor values (`peak_*`) and push alerts are lost when an incident opens and closes completely while WiFi is down                 | Self-contained cumulative `event` snapshots (`peak_flame/smoke/gas`, `alarm_seq`, `rev`) coalesced per `event_id` across 10 NVS slots; Backend checks `alarm_seq > db.alarm_count` to backfill FCM pushes (Sections 6.3, 6.6, 9.2) |
|  5  | Unversioned LWT payload or replayed retained `online: true` message causes false `ONLINE` status on Backend restart                    | Versioned LWT `{"v": 1, "online": false}`; Backend ignores MQTT `retain = true` packets when updating `last_seen_at` (Section 6.3)                                                                                |
|  6  | Mobile browsers block Service Workers / FCM Web Push over plain LAN HTTP, or exposing tunnels leaks raw IoT ports to the Internet      | Expose ONLY React PWA and `/api` via HTTPS Tunnel (`Tailscale Funnel` / `Cloudflare Tunnel`), while locking Mosquitto `:1883` and `/device-api` strictly to internal LAN (Sections 13.2, 14)                      |
|  7  | Multi-device logins, account switching on shared browsers, or PWA uninstalls accumulate stale/leaking FCM tokens                       | Dedicated `fcm_tokens` table: upsert reassigns `user_id` on login, revokes on logout, and auto-marks `is_active = FALSE` on `404 UNREGISTERED` (Sections 9.3, 10.2, 11.1)                                         |
|  8  | Hard-rejecting `PUMP_ON` when ESP32 lacks NTP breaks manual remote control in isolated offline lab LANs                                | Enforce `expires_at` on ESP32 ONLY when NTP clock is valid (`epoch > 1700000000`); without NTP, `clean_session = true` + Backend `ONLINE` check + local `millis()` timer preserve full safety (Section 8.3)       |
