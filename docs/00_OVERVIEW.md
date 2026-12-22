# 00. SYSTEM OVERVIEW, SCOPE & CONTEXT NAVIGATION

_(Streamlined IoT Course Project Specification - Edge-first Local Fire/Gas Safety, MQTT, Monolithic NestJS + PostgreSQL, Direct FCM Web Push & React PWA)_

---

## Context Navigation Guide

The system design specification is organized into **9 focused files**. Always read `docs/00_OVERVIEW.md` and `docs/PROGRESS.md` first, then load only the files relevant to your active task:

| Specification File                         | Core Contents                                                                                                                                             | When to Read                                                                                 |
| :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| **`docs/00_OVERVIEW.md`** _(Current file)_ | System goals, 4 core principles, Actors, FRs (`P0`–`P2`), Tech Stack, Overall Architecture, Component Responsibilities & Anti-responsibilities, Roadmap   | Starting a session; verifying scope, Edge-first principles, or component boundaries          |
| **`docs/01_CONTRACTS_MQTT_AND_FCM.md`**    | Protocol matrix, Mosquitto ACL, MQTT Topics/QoS/Retain/LWT, canonical JSON Payloads (`v: 1`), Intervals, and Direct FCM HTTP v1 notification workflow     | Implementing MQTT on ESP32 or Backend; configuring Mosquitto; integrating Firebase Admin SDK |
| **`docs/02_FIRMWARE_ESP32_DEVKIT.md`**     | Anti-false-alarm rules, 4-State Fire FSM (`NORMAL`/`WARNING`/`ALARM_GAS`/`ALARM_FIRE`), 3-Mode Pump Control (`OFF`/`AUTO`/`MANUAL`), Safety & GPIO Pinout | Writing `ESP32-DevKit` firmware (`src/main.cpp`), wiring sensors, pump relay, buzzer, button |
| **`docs/03_FIRMWARE_ESP32_CAM_P2.md`**     | Simple UART `115200 8N1` trigger (`START`/`STOP`), JPEG capture, and LAN HTTP POST upload (`P2` optional enhancement)                                     | Implementing optional **P2** camera features (Phase 5)                                       |
| **`docs/04_DATABASE_SCHEMA.md`**           | ER Diagram and schema for **6 core PostgreSQL tables** (+ 1 optional `P2` media table) with `PK`/`FK`/`UQ`/`CHECK` constraints                            | Writing SQL migrations, defining Backend entities/queries                                    |
| **`docs/05_BACKEND_API_AND_JOBS.md`**      | Remote command lifecycle (`PENDING`/`EXECUTED`/`REJECTED`/`TIMEOUT`), REST API endpoints (`/api/*` & `/device-api/*`), and lightweight in-process timers  | Implementing Backend REST APIs, MQTT handlers, RBAC, and timers                              |
| **`docs/06_FRONTEND_REACT_PWA.md`**        | React PWA views, No-Optimistic-UI pump synchronization matrix, `firebase-messaging-sw.js` deep-linking to `/incidents/{id}`, and `fcm_tokens` lifecycle   | Building React PWA dashboard, charts, incident detail, pump/silence controls, and Web Push   |
| **`docs/07_OPS_SECURITY_AND_QA.md`**       | Core failure handling, LAN vs. HTTPS Tunnel security, `docker-compose` / `mosquitto.conf` deployment, and 8 acceptance test cases (`TC-01`..`TC-08`)      | Setting up Mosquitto/Docker, HTTPS tunnel, security checks, and acceptance testing           |
| **`docs/PROGRESS.md`**                     | Implementation checklist across the 4 Core Phases (`Phase 1` → `Phase 4`) + Optional `Phase 5` (`P2`)                                                     | Before and after completing each task to check deliverables and mark `[x]`                   |

_(Note: Do **NOT** read or modify files in `docs/original`.)_

---

## 1. Project Overview

### 1.1. System Objectives

Build an IoT course project prototype for automated fire/gas detection, local alerting, and water-pump suppression:

- Detect anomalies in **flame and combustible gas (MQ-6)** directly on an `ESP32-DevKit` microcontroller, and monitor ambient **temperature & humidity (DHT11)** (informational only, never triggers alarms).
- Autonomously drive **local buzzer and status LED** upon confirmed hazard; **automatically activate the water pump on confirmed fire (`ALARM_FIRE`)** and **strictly lock out the water pump on gas leaks (`ALARM_GAS`)** even when WiFi/Backend is completely offline.
- Stream live telemetry and state transitions over MQTT to a **NestJS + PostgreSQL** backend and dispatch **FCM HTTP v1 Web Push notifications**.
- Provide an installable **React PWA** (desktop & mobile) to receive push alerts, view live status/charts/incident history, and issue safety-validated remote pump/silence commands without Optimistic UI.
- Optionally capture incident photos via `ESP32-CAM` (`P2`, decoupled from safety control).

### 1.2. Core Design Principles

1. **Edge-first & Local Fail-safe:** `ESP32-DevKit` autonomously reads sensors, confirms hazards, and controls buzzer, LED, and pump relay every 1 second. WiFi, Backend, Database, FCM, and React PWA **MUST NOT lie on the critical safety path**.
2. **Strict Separation of Concerns:** Edge firmware owns physical detection and safety actuation; Backend owns authentication, persistence, incident record tracking, and direct FCM push dispatch. **FCM is strictly one-way (Backend → React PWA)**; never use Firebase Realtime Database or Firestore.
3. **Never Equate "Command Sent" with "Command Executed":** Remote commands traverse `React PWA` → `Backend REST API` → `Mosquitto MQTT` → `ESP32-DevKit` → `cmd/ack` + `telemetry`. The UI reflects `pump_on` strictly from actual device telemetry.
4. **Course-Appropriate Simplicity (Zero Over-engineering):** Single-file procedural Arduino firmware on `ESP32-DevKit`, single monolithic NestJS Backend (using Server `NOW()` timestamps and direct Firebase Admin SDK push calls), single PostgreSQL database, single Mosquitto broker, and React PWA with 3-second HTTP polling.

---

## 2. System Scope and Requirements

### 2.1. Actors

| Actor                           | Role Summary                                                                                                                            |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- |
| **Operator (`OPERATOR`)**       | Logs into React PWA, receives FCM Web Push, views live dashboard, sensor charts, and incidents; sends manual pump on/off & silence cmds |
| **Administrator (`ADMIN`)**     | All `OPERATOR` permissions + configures sensor thresholds/pump timers and manages IoT devices & user accounts                           |
| **ESP32-DevKit (`CONTROLLER`)** | Samples sensors (1s cycle), runs 4-state Fire FSM & 3-mode Pump control locally, publishes MQTT telemetry/events, validates remote cmds |
| **ESP32-CAM (`CAMERA`, `P2`)**  | Optional camera triggered via UART (`START`/`STOP`) during alarms, uploading JPEG frames to Backend over LAN HTTP                       |
| **FCM (`FCM HTTP v1`)**         | Delivers one-way Web Push notifications from Backend to React PWA Service Worker                                                        |

### 2.2. Functional Requirements

| ID        | Requirement Description                                                                                                                | Components                  | Priority |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :------: |
| **FR-01** | Read flame and gas sensors every 1s with 5-sample averaging and 60s `mq_warmup` after boot; sample DHT11 every 2s for ambient monitoring | ESP32-DevKit                |  **P0**  |
| **FR-02** | Confirm fire/gas hazards over consecutive cycles (`N` seconds); drive local buzzer and status LED                                      | ESP32-DevKit                |  **P0**  |
| **FR-03** | Automatically control water pump on `ALARM_FIRE` (post-fire hold + max runtime cutoff); strictly inhibit pump on `ALARM_GAS`           | ESP32-DevKit                |  **P0**  |
| **FR-04** | Publish live `telemetry`, state-transition `event`, and retained `status` (with LWT) over MQTT                                         | ESP32-DevKit + Mosquitto    |  **P0**  |
| **FR-05** | Ingest MQTT data into PostgreSQL using server timestamps (`NOW()`); automatically open, escalate, and close `incidents` records        | Backend + PostgreSQL        |  **P0**  |
| **FR-06** | Manage `fcm_tokens` on login/logout and send direct FCM HTTP v1 Web Push notifications on incident state transitions                   | React PWA + Backend + FCM   |  **P0**  |
| **FR-07** | React PWA: login, Service Worker Web Push deep-linking to `/incidents/{id}`, live dashboard (3s poll), sensor charts, incident history | React PWA + Backend         |  **P0**  |
| **FR-08** | Track device `ONLINE`/`OFFLINE` via MQTT LWT + 90s heartbeat timeout                                                                   | Backend + Mosquitto         |  **P1**  |
| **FR-09** | Remote manual `PUMP_ON` (`duration_sec` 1–60s) and `PUMP_OFF` with ESP32 safety checks, `cmd/ack`, 10s `TIMEOUT`, and No-Optimistic-UI | React PWA + Backend + ESP32 |  **P1**  |
| **FR-10** | Silence buzzer via onboard physical button (`GPIO33`) or remote `SILENCE_ALARM` command without stopping pump or LED                   | ESP32 + React PWA + Backend |  **P1**  |
| **FR-11** | Remotely update sensor thresholds & pump timers via retained MQTT `fire/{id}/config` and persist in ESP32 `Preferences` (NVS)          | React PWA + Backend + ESP32 |  **P1**  |
| **FR-12** | Basic `ADMIN` CRUD for IoT devices and user accounts                                                                                   | React PWA + Backend         |  **P1**  |
| **FR-13** | (`P2` Optional) Trigger `ESP32-CAM` via UART during alarms and upload JPEGs over LAN HTTP to view in incident details                  | ESP32-CAM + Backend + PWA   |  **P2**  |

### 2.3. Key Technical Conventions

- **Universal ADC Convention (`0–4095`):** All reported sensor values are 12-bit integers where **higher value = higher hazard** (active-low IR flame sensors invert `4095 - raw` immediately upon reading).
- **Server-Assigned Timestamps:** ESP32 does NOT require NTP synchronization; Backend assigns `NOW()` upon receiving MQTT packets.
- **Relay State Semantics:** There is no water-flow sensor; `pump_on` represents the electrical state of the ESP32 pump relay output.
- **HTTPS for Web Push:** React PWA and `/api` are served via a single HTTPS tunnel (`Tailscale Funnel` or `Cloudflare Tunnel`) so mobile browsers permit Service Worker Web Push, while Mosquitto `:1883` stays strictly on internal LAN.

---

## 3. System Architecture & Responsibilities

```mermaid
flowchart LR
    subgraph EDGE ["Edge Layer (2.4 GHz LAN)"]
        SEN["Flame, MQ-6 Gas, DHT11 + Silence Button"] --> DK["ESP32-DevKit (1-file Local Safety Controller)"]
        DK --> ACT["Pump Relay, Buzzer, Status LED"]
        DK -.->|"UART START/STOP (P2)"| CAM["ESP32-CAM (Optional P2)"]
    end

    subgraph SERVER ["Single Host Server (LAN)"]
        MQ["Mosquitto MQTT (:1883)"] <--> BE["NestJS Monolith (:8080) + Static PWA"]
        BE <--> DB[("PostgreSQL (:5432)")]
    end

    subgraph CLIENT ["User & Cloud Push"]
        FCM["FCM HTTP v1 API"] -->|"Web Push"| PWA["React PWA (Desktop / Mobile)"]
    end

    DK <-->|"MQTT: telemetry, event, status, cmd, config"| MQ
    CAM -.->|"LAN HTTP POST JPEG"| BE
    PWA <-->|"HTTPS REST (/api)"| BE
    BE -->|"Firebase Admin SDK"| FCM
```

### Strict Component Anti-Responsibilities

- **Backend MUST NOT** evaluate raw ADC thresholds to decide if there is a fire/gas leak (it relies strictly on `ESP32-DevKit`'s reported state transitions), **MUST NOT** autonomously turn the pump on/off, and **MUST NOT** mark `pump_on = true` without ESP32 telemetry.
- **React PWA MUST NOT** perform Optimistic UI on actuator controls (the hardware pump badge updates ONLY from `latest_reading.pump_on`, never immediately on button click).
- **Firebase / FCM MUST NOT** be used for two-way device control (no Firestore/RTDB).

---

## 4. Streamlined Implementation Roadmap

|    Phase    | Work Package                                                                                              | Priority |
| :---------: | :-------------------------------------------------------------------------------------------------------- | :------: |
| **Phase 1** | Single-file Local Safety Firmware on `ESP32-DevKit` (autonomous sensors, 4-state Fire FSM, 3-mode Pump)   |  **P0**  |
| **Phase 2** | Mosquitto, PostgreSQL (6 core tables), NestJS MQTT Ingest & `ESP32-DevKit` WiFi/MQTT connection           |  **P0**  |
| **Phase 3** | Direct FCM Web Push, HTTPS Tunnel & Core Monitoring React PWA (Login, Dashboard, Charts, Incidents - MVP) |  **P0**  |
| **Phase 4** | Remote Control (`PUMP_ON`/`PUMP_OFF`/`SILENCE_ALARM` + `cmd/ack`), Remote Threshold Config & Admin Views  |  **P1**  |
| **Phase 5** | _(Optional)_ `ESP32-CAM` UART trigger & LAN HTTP incident photo upload                                    |  **P2**  |
