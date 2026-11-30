# 00. SYSTEM OVERVIEW, SCOPE & CONTEXT NAVIGATION

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Sections 1, 2, 3, 4.1, 5, 15.1)_

---

## Context Navigation Guide

To optimize context window usage during implementation, the system design specification is split into **9 specialized files**. Always read `docs/00_OVERVIEW.md` first to understand the core principles, then **load only the additional files directly relevant to your current task** according to the guide below:

| Specification File                          | Core Contents                                                                                                                                                                                                                                                                                                                             | When to Read                                                                                                                                           |
| :------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`docs/00_OVERVIEW.md`** _(Current file)_  | System goals, 4 core principles, Actors, FRs (`P0`–`P3`), NFRs, Assumptions `A1`–`A9`, Tech Stack, Overall Architecture & 3 isolated paths, Component Responsibilities & Anti-responsibilities, 6-Phase Implementation Roadmap                                                                                                            | Starting a new session; verifying requirement scope, Edge-first safety principles, or strict component boundaries                                      |
| **`docs/01_CONTRACTS_MQTT_AND_FCM.md`**     | Protocol matrix (Section 4.2), Device authentication & Mosquitto `acl_file`, MQTT Topics/QoS/Retain/LWT, all canonical JSON Payloads (`v: 1`), Intervals, Timestamps, Idempotency (Sections 6.1–6.6), FCM HTTP v1 workflow, `dedupe_key` table, DB Outbox retry & Multi-device fan-out (Section 9)                                        | Implementing MQTT communication on ESP32 or Backend; configuring Mosquitto; handling incident sync/deduplication; integrating Firebase Admin SDK & FCM |
| **`docs/02_FIRMWARE_ESP32_DEVKIT.md`**      | Distinction across 6 conceptual levels, Anti-false-alarm logic, Fire detection FSM (`NORMAL`/`WARNING`/`ALARM_GAS`/`ALARM_FIRE`/`COOLDOWN`), Protection parameters & constants, Fire Sequence Diagram (Section 7), Control priority & 7-state Pump FSM (Sections 8.1–8.2), Hardware safety (Section 13.1), BOM & DevKit GPIO (Appendix B) | Writing `ESP32-DevKit` firmware, wiring sensors/relays/buzzer/button, verifying ADC filtering, `mq_warmup`, pump hold, `LOCKOUT`, or gas pump-inhibit  |
| **`docs/03_FIRMWARE_ESP32_CAM_P2.md`**      | Internal UART `115200 8N1` protocol (`START`/`STOP`/`ACK`/`ERR`), 1-bit MicroSD storage, Burst capture rules & storage quota, Binary JPEG HTTP POST upload + retry backoff (Section 6.7), and `ESP32-CAM` hardware specs (Appendix B)                                                                                                     | Implementing optional **P2** features (Phase 6): writing `ESP32-CAM` firmware, wiring UART to DevKit, or building `/device-api/*` media endpoints      |
| **`docs/04_DATABASE_SCHEMA.md`**            | Mermaid ER Diagram, detailed schema for **9 PostgreSQL tables** (`users`, `fcm_tokens`, `devices`, `device_configs`, `sensor_readings`, `device_commands`, `incidents`, `incident_media`, `notifications`) including data types, `PK`/`FK`/`UQ`/`NN`/`CHECK`, Partial Unique Indexes, and 30-day retention policy (Section 10)            | Writing SQL migrations, defining Backend ORM/Models/Queries, verifying data integrity constraints and deduplication keys                               |
| **`docs/05_BACKEND_API_AND_JOBS.md`**       | `device_commands` lifecycle, `TIMEOUT` & `expires_at` handling, Remote Control Sequence Diagram (Section 8.3), full REST API specification for `/api/*` and `/device-api/*` with HTTP error codes (Section 11), and specification of 4 periodic Background Jobs                                                                           | Implementing Backend REST APIs, `ADMIN`/`OPERATOR` RBAC, remote pump/alarm control flows, remote threshold configuration, and background timers        |
| **`docs/06_FRONTEND_REACT_PWA.md`**         | UI functional requirements (from Section 2.2), Pump state synchronization & No-Optimistic-UI rules (Section 8.3), `firebase-messaging-sw.js` Service Worker integration, `/incidents/{event_id}` deep-linking, `fcm_tokens` login/logout lifecycle (Sections 9.1–9.2), `VITE_*` environment variables (Section 14)                        | Building the **React PWA** UI, Dashboard, sensor charts, incident details, pump/alarm controls, admin views, and Web Push notification handling        |
| **`docs/07_OPS_SECURITY_AND_QA.md`**        | 10 failure & recovery scenarios (Section 12), Security & HTTPS Tunnel / LAN network isolation (Section 13.2), Deployment architecture, `mosquitto.conf`, Backend environment variables (Section 14), 12 acceptance test cases `TC-01`..`TC-12` (Section 15.2), and 8 standardized core design resolutions (Appendix A)                    | Configuring `docker-compose` and `mosquitto.conf`, exposing Tailscale Funnel / Cloudflare Tunnel, auditing security, edge fault handling, and QA tests |
| **`docs/PROGRESS.md`**                      | Detailed implementation progress checklist structured across the 6 Implementation Phases (`Phase 1` → `Phase 6`) aligned with Section 15.1                                                                                                                                                                                                | Before and after completing each implementation task to check deliverables and update `[ ]` / `[x]` status                                             |

(**Note:** Files inside `docs/original` are the original Vietnamese design reference. Do **NOT** read or modify files in `docs/original`.)

---

## 1. Project Overview

### 1.1. System Objectives

Build a small-scale **simulation prototype** of an automated fire detection, warning, and suppression system for an IoT course project:

- Detect early anomalies in **flame, smoke, and combustible gas** using sensors connected to an `ESP32-DevKit` microcontroller.
- Automatically trigger **local audible/visual alarms (buzzer, LEDs)** upon confirmed hazard; automatically **activate the water pump upon confirmed fire** and **MUST NOT activate the water pump when only a gas leak is present**.
- Record sensor telemetry, incident history, and command history, and send **Web Push notifications via Firebase Cloud Messaging (FCM HTTP v1 API)**.
- Provide a **React PWA (Progressive Web App)** accessible on desktop browsers and installable on mobile devices to receive push notifications, deep-link directly to incident details, monitor actual device state, and issue safety-validated remote control commands.
- Capture a **burst sequence of scene photos** during alarms using `ESP32-CAM` (optional `P2` feature, strictly decoupled from the fire-suppression loop).

### 1.2. Core Design Principles

1. **Edge-first & Local Fail-safe:** `ESP32-DevKit` autonomously reads sensors, confirms fire/gas hazards, and drives the buzzer, LEDs, and water pump. WiFi, Internet, Backend, Database, FCM, and React PWA **MUST NOT lie on the critical safety control path**.
2. **Strict Separation of Concerns:** Edge devices own immediate physical safety; the Backend owns authentication, persistence, FCM push delivery, and forwarding user command requests. **FCM MUST ONLY be used for one-way push notifications** (Backend → React PWA); Firebase Realtime Database and Firestore **MUST NOT** be used as a device control bridge.
3. **Never Equate "Command Sent" with "Command Executed":** Every remote control command MUST traverse `React PWA` → `Backend REST API` → `Mosquitto MQTT` → `ESP32-DevKit` and await explicit acknowledgment (`ack`); the UI MUST reflect `pump_on` strictly from actual device telemetry.
4. **Simplicity (No Over-engineering):** Single monolithic Backend process, single PostgreSQL database, single lightweight MQTT broker (Eclipse Mosquitto), and single React PWA frontend. Do **NOT** introduce microservices, Kafka/RabbitMQ/Redis, complex WebSockets, or AI/ML pipelines.

---

## 2. System Scope and Requirements

### 2.1. System Actors

| Actor                                | Category                 | Primary Responsibilities                                                                                                                                                       |
| :----------------------------------- | :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Operator (`OPERATOR`)**            | Human User               | Logs into React PWA, grants FCM Web Push permission; views live status, sensor charts, incident history, and photos; issues manual pump on/off and alarm silence commands      |
| **Administrator (`ADMIN`)**          | Human User               | Inherits all `OPERATOR` permissions; manages IoT devices, manages user accounts, and configures sensor thresholds and pump timing parameters                                   |
| **ESP32-DevKit (`CONTROLLER`)**      | Edge Device              | Reads sensors, filters noise, confirms fire/gas hazards, controls local buzzer/LEDs/pump, communicates with camera over UART, publishes telemetry/events, receives MQTT cmds   |
| **ESP32-CAM (`CAMERA`)**             | Edge Device (Optional)   | Receives capture commands via UART during alarms, saves JPEGs to MicroSD, uploads photos to Backend over internal LAN HTTP, publishes MQTT heartbeats                          |
| **Firebase Cloud Messaging (`FCM`)** | External Cloud Service   | Delivers one-way push notifications (FCM HTTP v1 API) from Backend to the React PWA Service Worker on desktop browsers and mobile devices                                      |

### 2.2. Functional Requirements and Priority Levels

Priority tiers for milestone tracking:

- **P0 (Mandatory – Core MVP):** Required for the system to fulfill its primary safety and alerting objectives.
- **P1 (Important – Product Completeness):** Implemented immediately after `P0` for full remote control and administration.
- **P2 (Optional – Enhancement):** Implemented once `P0` and `P1` are stable.
- **P3 (Future Extension):** Architectural allowance only; not required for course project delivery.

| ID        | Requirement Description                                                                                                                                                                   | Implementing Components     | Priority |
| :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :------: |
| **FR-01** | Periodically read flame, smoke, and gas sensors; filter noise and detect sensor wiring faults                                                                                             | ESP32-DevKit                |  **P0**  |
| **FR-02** | Confirm fire/gas hazards across consecutive cycles; run safety state machine and activate local buzzer/LEDs                                                                               | ESP32-DevKit                |  **P0**  |
| **FR-03** | Automatically control water pump upon confirmed fire (max duration, post-fire hold, rest/re-pump lockout); inhibit pump on gas-only leaks                                                 | ESP32-DevKit                |  **P0**  |
| **FR-04** | Publish sensor `telemetry` and incident `event` messages via MQTT; persist offline incident queue in NVS during network outages                                                           | ESP32-DevKit                |  **P0**  |
| **FR-05** | Authenticate devices, validate payloads, deduplicate messages, and persist telemetry and incidents in PostgreSQL                                                                          | Backend + DB                |  **P0**  |
| **FR-06** | Register/revoke user device FCM tokens; send Web Push notifications via FCM HTTP v1 API using a DB outbox pattern with deduplication and automatic retry                                  | React PWA + Backend + FCM   |  **P0**  |
| **FR-07** | React PWA: login, receive Web Push via Service Worker (tapping notification deep-links to incident page), view live status, sensor charts, incident list, and incident details            | React PWA + Backend         |  **P0**  |
| **FR-08** | Monitor device connectivity (`ONLINE`/`OFFLINE`) via MQTT heartbeat + LWT; send FCM alert upon connection loss                                                                            | Backend + Mosquitto         |  **P1**  |
| **FR-09** | Manually turn water pump on/off from React PWA with edge safety validation on ESP32, `ack` confirmation, and `TIMEOUT` handling                                                           | React PWA + Backend + ESP32 |  **P1**  |
| **FR-10** | Silence audible alarm via physical onboard button or remote command from React PWA                                                                                                        | ESP32 + React PWA + Backend |  **P1**  |
| **FR-11** | Remotely configure sensor thresholds and pump timing parameters, persist in ESP32 NVS, and track configuration version synchronization                                                    | React PWA + Backend + ESP32 |  **P1**  |
| **FR-12** | Manage IoT device registry and user accounts (`ADMIN`/`OPERATOR`)                                                                                                                         | React PWA + Backend         |  **P1**  |
| **FR-13** | Capture alarm photo bursts via ESP32-CAM, store on MicroSD, backfill via HTTP, and send `INCIDENT_PHOTO` FCM push deep-linking to the incident photo gallery on React PWA                 | ESP32-CAM + Backend + FCM   |  **P2**  |
| **FR-14** | Mark incidents as acknowledged (`acknowledge`) or manually close stale incidents from React PWA                                                                                           | React PWA + Backend         |  **P3**  |

### 2.3. Non-Functional Requirements (Verification Targets)

| Metric                                                                                            | Design Target                                                                                          |
| :------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------- |
| Local actuation latency (from `N`-th confirmation cycle to buzzer/pump relay activation)          | **≤ 1 second**, operating autonomously even without WiFi/Backend                                       |
| Default alarm confirmation window (`confirm_cycles_n × 1s`)                                       | **5 seconds** (configurable from 3 to 20 seconds)                                                      |
| End-to-end FCM Web Push latency on React PWA (from Backend event ingestion, with active Internet) | **≤ 10 seconds**                                                                                       |
| Remote command round-trip latency (`cmd` → `cmd/ack`)                                             | Typically **≤ 3 seconds**; marked `TIMEOUT` after **10 seconds**                                       |
| Device offline detection latency                                                                  | Immediate on clean disconnect / LWT (~45 seconds), or worst-case **≤ 90 seconds** via heartbeat sweep  |
| Offline resilience during active fire                                                             | Buzzer/pump operate normally; up to **10 complete incidents** persisted in NVS for post-outage sync    |

### 2.4. Technical Assumptions

| ID     | Assumption Specification                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1** | The demo prototype deploys **1 zone** (`zone_code = "zone-01"`) consisting of 1 `ESP32-DevKit` and (optional `P2`) 1 `ESP32-CAM`. The database schema natively supports multi-zone expansion.                                                                                                                                                                                                                                                                                            |
| **A2** | All reported sensor readings are **normalized 12-bit ADC integers (`0–4095`)** following one universal convention: **higher value = higher hazard** (for active-low flame sensors whose voltage drops near flame, firmware MUST invert `4095 - raw_adc` immediately upon sampling).                                                                                                                                                                                                      |
| **A3** | The prototype **has no water-level sensor and no water-flow sensor**. `pump_on` strictly reflects the electrical state of the ESP32 relay control output, NOT verified physical water discharge.                                                                                                                                                                                                                                                                                         |
| **A4** | `ESP32-DevKit`, `ESP32-CAM`, and the Backend host machine reside on the **same 2.4 GHz WiFi/LAN** for MQTT traffic and LAN HTTP media uploads. Internet connectivity is used by Backend to call FCM HTTP v1 API, maintain the public HTTPS tunnel for React PWA access, and sync public NTP time.                                                                                                                                                                                        |
| **A5** | **FCM delivers one-way push notifications only** from Backend to React PWA; tapping a push notification deep-links into the incident detail screen where users issue commands via Backend REST API. Because browsers require secure contexts for Service Workers and Web Push, React PWA and user `/api` routes MUST be served over a **persistent HTTPS domain with a valid TLS certificate** (via **Tailscale Funnel** or **Cloudflare Tunnel**), supporting desktop, Android Chrome, and iOS Safari 16.4+ (when installed via _"Add to Home Screen"_). |
| **A6** | User scale is small (≤ 10 user accounts, a few logged-in browsers/devices per user) and edge fleet size is small (1–4 devices); co-locating Backend + PostgreSQL + Mosquitto on a single PC or Raspberry Pi is fully sufficient.                                                                                                                                                                                                                                                         |
| **A7** | **Eclipse Mosquitto (MQTT)** enables instant command push to ESP32 without continuous HTTP polling, provides LWT for connection-drop detection, and supports Retained Messages for device configuration delivery.                                                                                                                                                                                                                                                                        |
| **A8** | Default ADC thresholds in this specification are initial bootstrap values only; hardware calibration on actual physical sensors MUST be performed prior to final demonstration.                                                                                                                                                                                                                                                                                                          |
| **A9** | The frontend stack is fixed as **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + `firebase-messaging-sw.js`); ESP32 firmware uses the Arduino Framework (PlatformIO / Arduino IDE); Backend uses NestJS (Node.js) with **Firebase Admin SDK**.                                                                                                                                                                                                                         |

---

## 3. Technology Stack

| Layer / Component        | Selected Technology                                                                                                                    | Rationale (Avoiding Over-engineering)                                                                                                                             |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Main Microcontroller** | ESP32-DevKit-V1                                                                                                                        | Ubiquitous, built-in WiFi, multi-channel `ADC1`, internal NVS flash, and built-in FreeRTOS                                                                        |
| **Camera Module (P2)**   | ESP32-CAM (AI-Thinker OV2640) + MicroSD card                                                                                           | Low cost, onboard MicroSD slot for offline local photo buffering                                                                                                  |
| **Firmware**             | Arduino Framework (PlatformIO / Arduino IDE)                                                                                           | Mature libraries (`PubSubClient`/`AsyncMqttClient`, `ArduinoJson`, `Preferences` for NVS)                                                                         |
| **Device Protocols**     | **MQTT 3.1.1** (Eclipse Mosquitto) + **HTTP/1.1** (LAN image upload)                                                                   | Mosquitto is an ultra-lightweight single binary (~2 MB RAM); MQTT excels at small packets and commands; binary HTTP POST excels at JPEG file uploads              |
| **Backend**              | NestJS Application (REST API + MQTT Client + Background Timer + Firebase Admin SDK)                                                    | All background jobs (FCM outbox sender, command timeout sweep, offline sweep, data retention) run via in-process timers with zero separate worker processes        |
| **Database**             | PostgreSQL                                                                                                                             | Enforces data integrity via Transactions, Foreign Keys, Partial Unique Indexes, and `CHECK` constraints; doubles as the persistent notification outbox            |
| **Media Storage (P2)**   | Local Filesystem on Backend host                                                                                                       | Simple to serve and back up; PostgreSQL stores relative paths and metadata only                                                                                   |
| **User Application**     | **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + Service Worker `firebase-messaging-sw.js`) + HTTP Polling (3s)     | Single codebase running on desktop and installable on Android/iOS, receiving background Web Push and providing full in-app control without native mobile apps     |
| **Push Notification**    | **Firebase Cloud Messaging (FCM HTTP v1 API)** via Firebase Admin SDK                                                                  | Free industry-standard Web Push transport; authenticated securely via OAuth 2.0 Service Account JSON from Backend                                                 |
| **HTTPS Exposure**       | **Tailscale Funnel** or **Cloudflare Tunnel** (or Nginx HTTPS)                                                                         | Provides a free valid HTTPS domain routing to the internal Backend/React PWA, satisfying browser requirements for Service Worker & Web Push registration          |
| **Time Synchronization** | NTP (`pool.ntp.org` or LAN NTP server)                                                                                                 | Synchronizes ESP32 software RTC to attach accurate UTC timestamps to incidents and photos                                                                         |

---

## 4. System Architecture

```mermaid
flowchart LR
    subgraph EDGE ["Edge Layer (Field - LAN)"]
        direction TB
        SEN["Flame, Smoke (MQ-2), Gas (MQ-6) Sensors"]
        BTN["Physical Silence Button"]
        ACT["Actuators: Pump Relay, Buzzer, Status LEDs"]
        DK["ESP32-DevKit (CONTROLLER) - Sensor Read, Fire FSM, Local Control"]
        CAM["ESP32-CAM (CAMERA - P2) - Incident Photo Capture"]
        SD[("MicroSD Card")]

        SEN --> DK
        BTN --> DK
        DK --> ACT
        DK <-->|"UART 115200 8N1 (START / STOP / ACK)"| CAM
        CAM --> SD
    end

    subgraph SERVER ["Server Layer (Internal LAN)"]
        direction TB
        MQ["Mosquitto MQTT Broker (:1883)"]
        BE["Backend Monolith (:8080) - REST API, MQTT Client, Static PWA, Background Jobs"]
        DB[("PostgreSQL (:5432 localhost)")]
        FS[("Media Storage Directory (Local Disk)")]

        MQ <-->|"Internal MQTT"| BE
        BE <-->|"SQL / TCP"| DB
        BE <-->|"File Read/Write"| FS
    end

    subgraph CLIENT ["Client & Cloud Services Layer"]
        direction TB
        FCM["Firebase Cloud Messaging (FCM HTTP v1)"]
        PWA["React PWA (Browser / Mobile - Service Worker)"]
        FCM -->|"Web Push (one-way notification)"| PWA
    end

    DK <-->|"MQTT: telemetry, event, status, cmd, config"| MQ
    CAM -->|"MQTT: status (heartbeat, LWT)"| MQ
    CAM -->|"HTTP POST JPEG (LAN - Bearer Device Token)"| BE
    PWA <-->|"HTTPS REST JSON (Tunnel - Bearer JWT)"| BE
    BE -->|"HTTPS POST :443 (OAuth 2.0 Service Account)"| FCM
```

### 4.1. Three Isolated Architectural Paths

1. **Local Safety Loop (Zero Network Dependency):**
   `Sensors` → `ESP32-DevKit` → `Buzzer / LEDs / Pump Relay` (plus `UART` → `ESP32-CAM`). Executes deterministically every 1 second on the ESP32, completely immune to WiFi drops, Backend crashes, or Internet outages.
2. **Telemetry & Alerting Path (Disconnection-Tolerant):**
   `ESP32-DevKit` → `Mosquitto` → `Backend` → `PostgreSQL` → `React PWA` / `FCM HTTP v1 API`. During network outages, incidents are buffered in ESP32 NVS (and photos on ESP32-CAM MicroSD) for automatic backfill upon reconnection.
3. **Remote Control & Configuration Path (Edge-Safety Gated):**
   `React PWA` → `Backend REST API` → `Mosquitto MQTT` → `ESP32-DevKit` (validates safety preconditions → executes or rejects) → returns `cmd/ack` and updated `telemetry`. **Never traverses Firebase.**

_(Table 4.2 – Communication Protocol Summary Matrix is located in `docs/01_CONTRACTS_MQTT_AND_FCM.md`.)_

---

## 5. Component Responsibilities

Every domain responsibility in the system has **exactly one authoritative owner** to prevent split-brain decisions or duplicated logic.

| Domain Responsibility / Capability                                                                        | ESP32-DevKit | ESP32-CAM | Mosquitto | Backend   | PostgreSQL | FCM       | React PWA |
| :-------------------------------------------------------------------------------------------------------- | :----------: | :-------: | :-------: | :-------: | :--------: | :-------: | :-------: |
| Sample sensors, normalize ADC, filter noise, detect open/short sensor wiring faults                       |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Evaluate thresholds, count consecutive fire/gas confirmation cycles (`N` cycles)                          |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Run safety FSM, open/close incidents, and generate `event_id`                                             |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Directly actuate buzzer, LEDs, and pump relay; enforce pump runtime limits                                |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Enforce local safety preconditions on all incoming remote commands                                        |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Buffer incidents in NVS flash during network outages                                                      |  **Owner**   |     —     |     —     |     —     |     —      |     —     |     —     |
| Capture incident photo bursts, save to MicroSD, and backfill uploads to Backend (`P2`)                    |      —       | **Owner** |     —     |     —     |     —      |     —     |     —     |
| Route MQTT packets, enforce topic ACLs, and emit LWT on ungraceful disconnect                             |      —       |     —     | **Owner** |     —     |     —      |     —     |     —     |
| Authenticate HTTP requests (JWT, Device Token), validate schemas, and deduplicate ingested data           |      —       |     —     |     —     | **Owner** |     —      |     —     |     —     |
| Track device `ONLINE`/`OFFLINE` status and sweep expired commands (`TIMEOUT`)                             |      —       |     —     |     —     | **Owner** |     —      |     —     |     —     |
| Manage notification outbox, `fcm_tokens` lifecycle, deduplication, and retry backoff                      |      —       |     —     |     —     | **Owner** |     —      |     —     |     —     |
| Persist state durably and enforce foreign keys, partial unique indexes, and `CHECK` constraints           |      —       |     —     |     —     |     —     | **Owner**  |     —     |     —     |
| Deliver Web Push notifications to registered browser/mobile endpoints                                     |      —       |     —     |     —     |     —     |     —      | **Owner** |     —     |
| Render actual device state, handle background Web Push via Service Worker, deep-link, and submit commands |      —       |     —     |     —     |     —     |     —      |     —     | **Owner** |

**Anti-responsibilities (Strict Prohibitions):**

- **Backend MUST NOT** infer fire/gas alarm states from `sensor_readings`, **MUST NOT** autonomously issue pump on/off commands on behalf of ESP32, and **MUST NOT** mutate `pump_on` without an explicit report from ESP32.
- **React PWA MUST NOT** perform optimistic UI updates (e.g., MUST NOT flip the pump indicator to "Pump ON" immediately when the user clicks "Turn Pump On"); the UI MUST display command lifecycle status (`PENDING`/`EXECUTED`/`REJECTED`/`TIMEOUT`) strictly separate from actual `pump_on` hardware telemetry.
- **Firebase / FCM MUST NOT** be used as a transport channel for device control commands (no Firestore or Realtime Database); FCM is strictly a one-way wake-up notification channel prompting the user to open React PWA.

---

## 15.1. Phased Implementation Order (Core MVP to Optional Enhancements)

Implement sequentially across 6 phases; each phase produces a testable, working increment:

|   Phase   | Work Package                                                                                                                                                                                                                                                        | Priority | Deliverable & Acceptance Criteria                                                                                                                               |
| :-------: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1** | **Local Safety Firmware on ESP32-DevKit** (no WiFi/MQTT required yet): ADC read & median filter, sensor fault detection, `mq_warmup` flag, fire/gas FSM, pump FSM, physical silence button, Hardware Watchdog                                                     |  **P0**  | With WiFi completely disconnected, board detects flame/gas, rejects transients `< N` seconds, actuates buzzer/pump per safety rules, and shuts off safely       |
| **Phase 2** | **Backend, Mosquitto & PostgreSQL Infrastructure:** 9-table DB schema + migrations, Mosquitto setup (`password_file`, `acl_file`), MQTT Ingest for `telemetry`, `event` (deduplicated by `rev`), and `status`                                                       |  **P0**  | ESP32 persists live data into PostgreSQL; rebooting ESP32 or replaying duplicate MQTT packets produces zero duplicate/corrupt records                           |
| **Phase 3** | **Offline NVS Queue & NTP Sync on ESP32-DevKit:** 10-slot circular incident buffer in NVS, reconnect backoff, closing stale open incident with `DEVICE_REBOOT` upon reboot                                                                                          |  **P0**  | Unplug WiFi Router power, trigger test fire, restore Router power → full incident lifecycle backfills cleanly into PostgreSQL                                   |
| **Phase 4** | **FCM Outbox, HTTPS Tunnel & Core Monitoring React PWA:** Firebase Admin SDK + background outbox worker; React PWA (`vite-plugin-pwa` + `firebase-messaging-sw.js`), login API, `fcm_tokens` CRUD, `/api/status`, charts, and incident pages over HTTPS Tunnel     |  **P0**  | Full **mandatory MVP** end-to-end flow: fire detected → local suppression → DB persisted → mobile Web Push received → tap opens incident page in React PWA     |
| **Phase 5** | **Remote Control & Administration in React PWA:** `PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM` commands with `cmd/ack` and `TIMEOUT`; remote threshold config (`config/ack`); `OFFLINE` detection; device & user management views                                         |  **P1**  | React PWA accurately reflects hardware pump state; rejects manual `PUMP_ON` during gas leak; triggers offline alert within `<= 90s`                            |
| **Phase 6** | **ESP32-CAM Capture & Incident Photo Sync:** UART `START`/`STOP` protocol, 1-bit MicroSD storage, binary HTTP upload + `/complete`, `INCIDENT_PHOTO` FCM push deep-linking to incident photo gallery in React PWA                                                   |  **P2**  | During alarms, React PWA incident page displays full scene photo sequence and receives push notification once upload completes (including post-outage backfill) |

_(See the detailed tracking checklist in `docs/PROGRESS.md` and the 12 acceptance test cases `TC-01`..`TC-12` in `docs/07_OPS_SECURITY_AND_QA.md`.)_
