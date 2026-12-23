# PROJECT IMPLEMENTATION PROGRESS

_(Streamlined 4 Core Phases for IoT Course Project — `ESP32-CAM` / `P2` camera scope removed)_

---

## Implementation Overview

|    Phase    | Core Work Package                                                                      | Priority |     Status      |
| :---------: | :------------------------------------------------------------------------------------- | :------: | :-------------: |
| **Phase 1** | Single-file Local Safety Firmware on `ESP32-DevKit` (no WiFi/MQTT required)            |  **P0**  | `[x]` Completed |
| **Phase 2** | Mosquitto, PostgreSQL (6 core tables), NestJS MQTT Ingest & ESP32 WiFi/MQTT connection |  **P0**  | `[x]` Completed |
| **Phase 3** | Direct FCM Web Push, HTTPS Tunnel & Core Monitoring React PWA (Complete MVP)           |  **P0**  | `[x]` Completed |
| **Phase 4** | Remote Pump/Silence Control (`cmd/ack`), Remote Threshold Config & Admin Screens       |  **P1**  | `[x]` Completed |

---

## Phase 1: Single-File Local Safety Firmware on `ESP32-DevKit` (`P0`)

_Specs: `docs/00_OVERVIEW.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`_

- [x] **Fail-Safe Boot & GPIO Setup:** Immediately drive Pump Relay (`GPIO26`), Buzzer (`GPIO27`), and Status LED (`GPIO25`) `OFF` on boot; configure `ADC1` pins (`GPIO34` flame, `GPIO32` MQ-6 gas), `DHT11` (`GPIO4`, ambient monitoring only), physical silence button (`GPIO33`, `INPUT_PULLUP`, 50 ms debounce), and 10s Hardware Watchdog.
- [x] **1-Second Sensor Read & `mq_warmup`:** Read 5-sample average per hazard sensor (`4095 - raw` active-low inversion for flame); bypass MQ-6 threshold during the first `60s` (`mq_warmup = true`) while monitoring flame immediately from `0s`. Sample DHT11 every `2s`.
- [x] **4-State Fire FSM:** Implement `NORMAL`, `WARNING` (`3s`), `ALARM_GAS` (`5s`), and `ALARM_FIRE` (`5s`) with `< 0.9 × threshold` clear hysteresis (`5s`).
- [x] **3-Mode Pump & Buzzer Control:** Implement `PUMP_OFF`, `PUMP_AUTO` (with `pump_hold_sec = 5s` post-fire hold and `max_pump_duration_sec = 60s` cutoff `pump_limit`), `PUMP_MANUAL` (`millis()` countdown), strict pump lockout on `ALARM_GAS`, and physical silence button (mutes buzzer only, auto-unsilences on escalation).
- [x] **Serial JSON Diagnostics (`v: 1`):** Output canonical `[EVENT]` on state transitions and `[TELEMETRY]` (5s in `NORMAL`, 1s in non-`NORMAL`, immediate on state/output change), ready to plug straight into `PubSubClient` in Phase 2.

> **Phase 1 Implementation Files (`esp32-firmware/esp32-devkit/`):**
>
> - Single-file Arduino firmware: `platformio.ini`, `src/main.cpp`
> - Host verification test: `test/sim_phase1_tests.cpp`

---

## Phase 2: Backend, Mosquitto, PostgreSQL & ESP32 MQTT (`P0`)

_Specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/04_DATABASE_SCHEMA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [x] **PostgreSQL Setup & Core Tables (TypeORM):** Create migrations & TypeORM entities for `users`, `fcm_tokens`, `devices`, `device_configs`, `sensor_readings`, `incidents`, and `device_commands` (including partial unique indexes `uq_one_open_incident_per_device` and `uq_one_pending_cmd_per_device`); seed initial `ADMIN` user and `dk-01` device.
- [x] **Mosquitto Configuration & Docker Compose:** Set up `docker-compose.yml` (`postgres:17-alpine`, `eclipse-mosquitto:2`), `mosquitto.conf`, `acl_file` (`backend` + `fire/%u/...`), and `init-passwords.sh`.
- [x] **WiFi & MQTT on `ESP32-DevKit`:** Add non-blocking WiFi + `PubSubClient` (`clean_session = true`, LWT `{"v":1,"online":false}` retained on `fire/{id}/status`) publishing `telemetry`, `event`, and 30s `status` heartbeat without blocking the 1s safety loop.
- [x] **NestJS MQTT Ingest & `/api/health`:** Ingest `telemetry` → `sensor_readings` (`NOW()`), `event` → open/escalate/close `incidents`, `status` → `ONLINE`/`OFFLINE` (ignoring `retain == true` for `last_seen_at`), plus daily 30-day retention cleanup.

> **Phase 2 Backend/Infra Implementation Files:**
>
> - Infra: `docker-compose.yml`, `infra/mosquitto/config/mosquitto.conf`, `infra/mosquitto/config/acl_file`, `infra/mosquitto/init-passwords.sh`, `.gitignore`
> - Backend (Feature-based NestJS modules): `backend-app/.env.example`, `backend-app/src/main.ts`, `backend-app/src/app.module.ts`, `backend-app/src/database/{database.module.ts,database-seed.service.ts,migrations/1765000000000-InitialSchema.ts}`, `backend-app/src/users/{users.module.ts,user.entity.ts,fcm-token.entity.ts,enums/user-role.enum.ts}`, `backend-app/src/devices/{devices.module.ts,device.entity.ts,device-config.entity.ts,device-command.entity.ts,enums/*.enum.ts}`, `backend-app/src/sensor-readings/{sensor-readings.module.ts,sensor-reading.entity.ts,sensor-readings.service.ts,enums/system-state.enum.ts}`, `backend-app/src/incidents/{incidents.module.ts,incident.entity.ts,enums/incident.enum.ts}`, `backend-app/src/mqtt/{mqtt.module.ts,mqtt.service.ts,mqtt-ingest.service.ts,interfaces/mqtt-payloads.interface.ts}`, `backend-app/src/health/{health.module.ts,health.controller.ts}`
> - Firmware (Phase 2 Non-blocking `WiFiManager` + `PubSubClient` MQTT/LWT): `esp32-firmware/esp32-devkit/{platformio.ini,include/secrets.h.example,src/main.cpp,test/sim_phase1_tests.cpp}`
> - Tests: `backend-app/src/mqtt/mqtt-payloads.spec.ts`, `backend-app/src/mqtt/mqtt-ingest.service.spec.ts`, `backend-app/src/health/health.controller.spec.ts`, `backend-app/test/app.e2e-spec.ts`

---

## Phase 3: Direct FCM Push, HTTPS Tunnel & Monitoring React PWA (`P0` - MVP)

_Specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [x] **Auth & FCM Token APIs:** Implement `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/fcm-tokens`, `DELETE /api/fcm-tokens`, global `JwtAuthGuard` & `RolesGuard`.
- [x] **Monitoring APIs & Direct FCM Sender:** Implement `GET /api/status`, `GET /api/devices/{id}/readings`, `GET /api/incidents`, `GET /api/incidents/{id}`, CORS, and direct `firebase-admin` multicast Web Push on incident state transitions (safe dry-run mode when JSON not yet configured).
- [x] **React PWA & Service Worker:** Build Login, Live Dashboard (3s polling, No-Optimistic-UI hardware badges), Sensor Charts, Incident List & Detail `/incidents/{id}`, and `firebase-messaging-sw.js` notification deep-linking (ready to expose via `Tailscale Funnel` or `Cloudflare Tunnel`).

> **Phase 3 Frontend Implementation Files (`frontend-app/`):**
>
> - Config & PWA: `frontend-app/package.json`, `frontend-app/vite.config.ts`, `frontend-app/index.html`, `frontend-app/.env.example`, `frontend-app/public/firebase-messaging-sw.js`, `frontend-app/src/index.css`
> - API, Context & Utils: `frontend-app/src/api/{axiosClient.ts,fireApi.ts}`, `frontend-app/src/context/{AuthContext.tsx,StatusContext.tsx}`, `frontend-app/src/utils/firebase.ts`
> - Components & Pages: `frontend-app/src/components/{AppShell.tsx,Sidebar.tsx,PageContainer.tsx,StatusBadge.tsx,SensorChart.tsx}`, `frontend-app/src/pages/{LoginPage.tsx,DashboardPage.tsx,ChartsPage.tsx,IncidentsPage.tsx,IncidentDetailPage.tsx}`, `frontend-app/src/App.tsx`, `frontend-app/src/main.tsx`

> **Phase 3 Backend Implementation Files:**
>
> - Auth: `backend-app/src/auth/{auth.module.ts,auth.controller.ts,auth.service.ts,auth.service.spec.ts,decorators/*.ts,guards/*.ts,interfaces/jwt-payload.interface.ts}`
> - Notifications (FCM): `backend-app/src/notifications/{notifications.module.ts,notifications.service.ts}`
> - Monitoring APIs: `backend-app/src/devices/{status.controller.ts,devices.service.ts,devices.service.spec.ts,devices.module.ts}`, `backend-app/src/sensor-readings/{sensor-readings.controller.ts,sensor-readings.service.ts,sensor-readings.module.ts}`, `backend-app/src/incidents/{incidents.controller.ts,incidents.service.ts,incidents.module.ts}`
> - Wiring & Config: `backend-app/src/mqtt/{mqtt-ingest.service.ts,mqtt-ingest.service.spec.ts,mqtt.module.ts}`, `backend-app/src/health/health.controller.ts`, `backend-app/src/app.module.ts`, `backend-app/src/main.ts`, `backend-app/.env.example`

---

## Phase 4: Remote Control & Administration (`P1`)

_Specs: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [x] **MQTT `cmd` & `config` on `ESP32-DevKit`:** Handle `fire/{id}/cmd` (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`) → reply `fire/{id}/cmd/ack`; handle retained `fire/{id}/config` → validate & persist in `Preferences`.

> **Phase 4 ESP32 Firmware Implementation Files (`esp32-firmware/esp32-devkit/`):**
>
> - Firmware (`Preferences` NVS, strict JSON parser, MQTT `cmd`/`cmd/ack` & retained `config`): `esp32-firmware/esp32-devkit/src/main.cpp`
> - Host simulation tests (Phase 1 + Phase 2 + Phase 4): `esp32-firmware/esp32-devkit/test/sim_phase1_tests.cpp`

- [x] **Backend Command, Config & Admin APIs:** Implement `POST /api/devices/{id}/commands`, `GET /api/commands/{id}`, MQTT `cmd/ack` ingest, 2s `TIMEOUT` sweep (10s TTL), 30s `OFFLINE` sweep (90s threshold), `GET`/`PUT /api/devices/{id}/config` (retained MQTT), and `ADMIN` `/api/devices` & `/api/users` CRUD.

> **Phase 4 Backend Implementation Files (`backend-app/`):**
>
> - MQTT `cmd/ack` & LWT Offline Push: `backend-app/src/mqtt/{interfaces/mqtt-payloads.interface.ts,mqtt-ingest.service.ts,mqtt-ingest.service.spec.ts,mqtt.module.ts}`
> - Commands, Config, Device CRUD & Timers: `backend-app/src/devices/{commands.service.ts,commands.controller.ts,commands.service.spec.ts,devices.service.ts,devices.controller.ts,devices.service.spec.ts,devices.module.ts}`
> - Admin User Management: `backend-app/src/users/{users.service.ts,users.controller.ts,users.service.spec.ts,users.module.ts}`

- [x] **React PWA Control & Admin UI:** Add No-Optimistic-UI Pump/Silence controls, Threshold Config form, and `ADMIN` Device/User screens.

> **Phase 4 Frontend Implementation Files (`frontend-app/`):**
>
> - API & Context: `frontend-app/src/api/fireApi.ts`, `frontend-app/src/context/StatusContext.tsx`
> - Remote Control (No-Optimistic-UI): `frontend-app/src/components/RemoteControlPanel.tsx`, `frontend-app/src/pages/DashboardPage.tsx`
> - Admin Routing & Screens: `frontend-app/src/App.tsx`, `frontend-app/src/components/Sidebar.tsx`, `frontend-app/src/pages/DevicesPage.tsx`, `frontend-app/src/pages/UsersPage.tsx`

---

## Scope Update: Camera Removal

- [x] **Removed `ESP32-CAM` (`P2`) scope across Backend, Frontend, and Docs:** Removed `DeviceType.CAMERA`, `api_token_hash` / `api_token` generation, empty `backend-app/src/media/`, CAMERA UI/filter/token banner in React PWA, `docs/03_FIRMWARE_ESP32_CAM_P2.md`, and all camera references across `docs/` & `AGENTS.md`.
  - Modified/Created: `backend-app/src/database/{database-seed.service.ts,migrations/1769000000000-RemoveCameraSupport.ts}`, `backend-app/src/app.module.ts`, `backend-app/src/devices/{device.entity.ts,devices.service.ts,enums/device-type.enum.ts,dto/create-device.dto.ts,dto/list-devices-query.dto.ts}`, `frontend-app/src/api/fireApi.ts`, `frontend-app/src/pages/DevicesPage.tsx`, `AGENTS.md`, `docs/{00_OVERVIEW.md,01_CONTRACTS_MQTT_AND_FCM.md,02_FIRMWARE_ESP32_DEVKIT.md,04_DATABASE_SCHEMA.md,05_BACKEND_API_AND_JOBS.md,07_OPS_SECURITY_AND_QA.md,PROGRESS.md}`

---

## Acceptance Test Checklist (`docs/07_OPS_SECURITY_AND_QA.md`)

- [ ] **TC-01:** Autonomous fire alarm + water pump while WiFi is OFF.
- [ ] **TC-02:** Brief 1–2s flame spike causes zero false alarm.
- [ ] **TC-03:** Extinguished flame holds pump `pump_hold_sec` then returns cleanly to `NORMAL`.
- [ ] **TC-04:** Gas leak triggers `ALARM_GAS` (buzzer/LED ON) while keeping water pump strictly OFF.
- [ ] **TC-05:** Auto-pump cuts off at `max_pump_duration_sec` (`pump_limit = true`); physical `RST` boots with pump/buzzer OFF.
- [ ] **TC-06:** Online fire creates incident + delivers 1 FCM Web Push deep-linking to `/incidents/{id}`; logout stops pushes.
- [ ] **TC-07:** Remote 15s `PUMP_ON` shows `PENDING` → `EXECUTED` → `PUMP ON` from telemetry → auto-off after 15s.
- [ ] **TC-08:** Remote `PUMP_ON` during `ALARM_GAS` returns `REJECTED (GAS_HAZARD)`; unplugged ESP32 times out without false ON UI.
