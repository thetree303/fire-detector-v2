# MANDATORY PROJECT DEVELOPMENT RULES

1. **Automatic Context Loading Before Coding:**
   - Before writing, modifying, or planning any code, ALWAYS read `@docs/00_OVERVIEW.md` and `@docs/PROGRESS.md` first to understand the overall architecture, component boundaries, and current implementation status.
   - Depending on the active task, MUST open and read the corresponding specification files before generating code:
     - **ESP32-DevKit Firmware (C++/Arduino):** Read `@docs/02_FIRMWARE_ESP32_DEVKIT.md` and `@docs/01_CONTRACTS_MQTT_AND_FCM.md`.
     - **ESP32-CAM Firmware:** Read `@docs/03_FIRMWARE_ESP32_CAM_P2.md` and `@docs/01_CONTRACTS_MQTT_AND_FCM.md`.
     - **PostgreSQL Database / Migrations:** Read `@docs/04_DATABASE_SCHEMA.md`.
     - **Backend (REST API, MQTT Client, Background Jobs):** Read `@docs/05_BACKEND_API_AND_JOBS.md`, `@docs/04_DATABASE_SCHEMA.md`, and `@docs/01_CONTRACTS_MQTT_AND_FCM.md`.
     - **Frontend (React PWA):** Read `@docs/06_FRONTEND_REACT_PWA.md` and `@docs/05_BACKEND_API_AND_JOBS.md`.
     - **Mosquitto / Docker / Security / QA Testing:** Read `@docs/07_OPS_SECURITY_AND_QA.md`.

2. **Strict Design Compliance:**
   - NEVER alter JSON field names, database column names, MQTT topic structures, or error codes defined in `docs/`.
   - Strictly enforce all **Anti-responsibilities** stated in `@docs/00_OVERVIEW.md` (e.g., no Optimistic UI for pump controls, never use Firestore/RTDB for device control, keep all safety-critical detection and actuation strictly local on the ESP32-DevKit).

3. **Automatic Progress Tracking:**
   - After completing and verifying a task, automatically mark `[x]` on the corresponding item in `@docs/PROGRESS.md` and add a brief note listing the created or modified file paths.
