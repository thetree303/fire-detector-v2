# 06. REACT PWA FRONTEND, WEB PUSH & UI SYNCHRONIZATION RULES

_(Comprehensive React PWA requirements and rules extracted verbatim in logic from `SYSTEM_DESIGN.md` — Sections 2, 3, 5, 8.1, 8.3, 9.1–9.3, 11, 13.2, 14; see complete REST API contracts in `docs/05_BACKEND_API_AND_JOBS.md`)_

---

## 1. Role, Functional Scope & Anti-Responsibilities of React PWA

### 1.1. Human Actors on React PWA (from Section 2.1)

| Actor                        | Category   | Primary Responsibilities on React PWA                                                                                                                          |
| :--------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Operator (`OPERATOR`)**    | Human User | Logs into React PWA, grants FCM Web Push permission; views live status, sensor charts, incident history, and photos; issues manual pump on/off & silence cmds  |
| **Administrator (`ADMIN`)**  | Human User | Inherits all `OPERATOR` capabilities; manages IoT devices, manages user accounts, and configures sensor thresholds and pump timing parameters                  |

### 1.2. Functional Requirements Involving React PWA (from Section 2.2)

| ID        | Requirement Description                                                                                                                                                   | Implementing Components     | Priority |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------- | :------: |
| **FR-06** | Register/revoke user device FCM tokens; dispatch Web Push notifications via FCM HTTP v1 API using a DB outbox with deduplication and automatic retry                      | React PWA + Backend + FCM   |  **P0**  |
| **FR-07** | React PWA: login, receive Web Push via Service Worker (tapping notification opens incident page), view system status, sensor charts, incident list, and incident details  | React PWA + Backend         |  **P0**  |
| **FR-09** | Manually turn water pump on/off from React PWA with edge safety checks on ESP32, `ack` confirmation, and `TIMEOUT` handling                                               | React PWA + Backend + ESP32 |  **P1**  |
| **FR-10** | Silence audible buzzer via physical onboard button or remote command from React PWA                                                                                       | ESP32 + React PWA + Backend |  **P1**  |
| **FR-11** | Remotely configure sensor thresholds and pump timing parameters, persist in ESP32 NVS, and track version synchronization                                                  | React PWA + Backend + ESP32 |  **P1**  |
| **FR-12** | Manage IoT device registry and user accounts (`ADMIN`/`OPERATOR`)                                                                                                         | React PWA + Backend         |  **P1**  |
| **FR-13** | Capture alarm photo bursts via `ESP32-CAM`, buffer on MicroSD, backfill via HTTP, and push `INCIDENT_PHOTO` via FCM deep-linking to the incident gallery on React PWA     | ESP32-CAM + Backend + FCM   |  **P2**  |
| **FR-14** | Mark incidents as acknowledged (`acknowledge`) or manually close stale incidents on React PWA                                                                             | React PWA + Backend         |  **P3**  |

### 1.3. Technology Stack, Operating Assumptions & UX Targets (from Sections 2.3, 2.4, 3)

- **Fixed Frontend Stack (`A9`, Section 3):** **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + Service Worker `firebase-messaging-sw.js`) + **3-second HTTP Polling** (`GET /api/status` while the app is open). Do **NOT** use WebSockets.
- **HTTPS Requirement & Cross-Platform Support (`A5`):** Browsers require a secure context to register Service Workers and receive FCM Web Push on mobile; React PWA and `/api` routes MUST be served over a **persistent HTTPS domain with a valid TLS certificate** (**Tailscale Funnel** or **Cloudflare Tunnel**), supporting desktop browsers, Android Chrome, and **iOS Safari 16.4+** (after the user installs via _"Add to Home Screen"_ — the UI SHOULD display an install guide banner on iOS).
- **Displayed Data Semantics (`A2`, `A3`):**
  - Sensor values are **normalized 12-bit ADC integers (`0–4095`)** under one universal convention: **higher value = higher hazard** (`null` indicates an open/shorted sensor fault).
  - The prototype has no water-level or flow sensor: `pump_on` reflects the ESP32 relay output control state, NOT verified physical water flow.
- **Latency Targets (Section 2.3):** End-to-end FCM Web Push latency **≤ 10 seconds**; remote command round-trip typically **≤ 3 seconds**, marked `TIMEOUT` after **10 seconds**.

### 1.4. Ownership & Anti-Responsibilities (from Section 5)

- **React PWA Authoritative Scope:** Render actual device telemetry/status, receive background Web Push via Service Worker, deep-link to incident views, and submit control commands via Backend REST API.
- **Mandatory Prohibitions (Anti-responsibilities):**
  - **React PWA MUST NOT implement Optimistic UI** (e.g., MUST NOT switch the pump status badge to `"PUMP ON"` immediately upon clicking `"Turn Pump On"`); the UI MUST display command execution status (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) **strictly separate** from the actual hardware pump badge driven by `latest_reading.pump_on`.
  - **React PWA MUST NOT** connect directly to Firebase Realtime Database or Firestore to read device state or dispatch device commands.

---

## 2. Remote Control & Pump State UI Synchronization Rules (Sections 8.1 & 8.3)

### 2.1. Role-Based UI Visibility and Action Guards (from Section 8.1)

| React PWA Action                        | `OPERATOR` | `ADMIN` | UI & Backend Validation Rules                                                                                                                                           |
| :-------------------------------------- | :--------: | :-----: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Manual Pump On (`PUMP_ON`)**          |  Allowed   | Allowed | MUST pass `duration_sec` (`1 <= duration_sec <= 60`); disable button when device is `OFFLINE`, in `ALARM_GAS`, has `"PUMP_LIMIT"` fault, or has a `PENDING` command     |
| **Manual Pump Off (`PUMP_OFF`)**        |  Allowed   | Allowed | Omit `duration_sec`; always enabled when device is `ONLINE` (including while automatic pump is running — triggers 60s `OVERRIDE_HOLD` on ESP32)                         |
| **Silence Buzzer (`SILENCE_ALARM`)**    |  Allowed   | Allowed | Omit `duration_sec`; effective ONLY when device is in `ALARM_FIRE` or `ALARM_GAS` (otherwise rejected with `NOT_IN_ALARM`)                                              |
| **Update Thresholds / Pump Parameters** |  Hidden    | Allowed | `ADMIN` only (`PUT /api/devices/{id}/config`); validate ranges: flame `500–4000`, smoke `300–4000`, gas `300–4000`, `N` `3–20`, max pump `5–300s`, hold `0–60s`         |
| **Manage Devices & User Accounts**      |  Hidden    | Allowed | `ADMIN` only (`/api/devices` and `/api/users` management screens)                                                                                                       |

### 2.2. Command Submission & Polling Flow on React PWA (from Section 8.3)

1. User clicks a control button → React PWA calls `POST /api/devices/{id}/commands`.
   - On `409 Conflict` (`DEVICE_OFFLINE` or `COMMAND_IN_PROGRESS`), immediately display the corresponding error alert.
   - On `202 Accepted {command_id, status: "PENDING", expires_at}`, transition the command status panel to pending (`"Awaiting device confirmation..."`) while **keeping the actual hardware pump status badge unchanged**.
2. React PWA polls `GET /api/commands/{command_id}` and `GET /api/status` to update both command outcome (`EXECUTED` / `REJECTED` with `reject_reason` / `TIMEOUT`) and actual hardware `latest_reading.pump_on` / `latest_reading.alarm_on`.
3. Map `reject_reason` codes to clear user-facing messages:
   - `GAS_HAZARD`: Active gas leak alarm — water pump is locked out for explosion/electrical safety.
   - `PUMP_LOCKOUT`: Pump is in protective lockout after completing the maximum 3 automatic cycles in this incident.
   - `NOT_IN_ALARM`: System is not currently in an alarm state; buzzer silence is unnecessary.
   - `EXPIRED`: Command exceeded its 10-second validity window before reaching the device.
   - `INVALID`: Invalid command parameters.

### 2.3. Pump State Synchronization UI Matrix (Section 8.3)

> _Note: Example UI copy below is written in clean English for specification clarity; runtime UI strings may be localized to Vietnamese later, provided the underlying non-optimistic state separation and API enum handling remain identical._

| Device & Telemetry Condition                                  | Actual Hardware Pump Badge                                        | Command Control Status Area                                                                                                      |
| :------------------------------------------------------------ | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `ONLINE` and latest `recorded_at <= 15s`                      | Reflect `latest_reading.pump_on` verbatim: **"PUMP ON"** or **"PUMP OFF"** | Show most recent command result (`Executed` / `Rejected: <reason>`)                                                       |
| `ONLINE` but `recorded_at > 15s` (`stale = true`)             | **"Unknown (stale data)"** + last seen timestamp                  | Temporarily disable new command buttons while a command is `PENDING`                                                             |
| `OFFLINE`                                                     | **"Unknown (Device offline)"**                                    | Disable Pump On / Pump Off buttons                                                                                               |
| Command currently `PENDING` (within 10s TTL)                  | **Keep previous actual hardware state unchanged**                 | Show spinner **"Sending command to ESP32..."**; on `TIMEOUT`, display _"Device did not respond; verify actual hardware state"_   |

_(Note: Backend precomputes `latest_reading.stale = true` in `GET /api/status` whenever `devices.status = 'OFFLINE'` OR `NOW() - recorded_at > 15 seconds`. Additionally, whenever `mq_warmup = true` or `faults` is non-empty — `FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`, `CAMERA`, `PUMP_LIMIT` — the UI MUST render explicit warning badges.)_

---

## 3. FCM Web Push, Service Worker & Token Lifecycle (Sections 9.1–9.3, 11.1, 13.2)

### 3.1. Service Worker `firebase-messaging-sw.js` and Deep-Link Navigation

- **Role:** `firebase-messaging-sw.js` runs in the background on desktop browsers and installed mobile PWAs to receive one-way push notifications from FCM HTTP v1 API even when the application tab is closed.
- **Notification Click Deep-Linking (`notificationclick`):**
  - Backend FCM payloads ALWAYS attach `data.url = "/incidents/{event_id}"` for incident alerts (`INCIDENT_WARNING`, `INCIDENT_ALARM_FIRE`, `INCIDENT_ALARM_GAS`, `INCIDENT_CLOSED`, `INCIDENT_PHOTO`, `DEVICE_OFFLINE_ALARM`) or `data.url = "/devices"` for device health alerts (`DEVICE_OFFLINE`, `DEVICE_ONLINE`, `DEVICE_FAULT`).
  - On notification tap, the Service Worker reads `data.url`, focuses an existing PWA client window (or opens a new window), and navigates directly to `/incidents/{event_id}` so the operator can inspect live state and issue commands immediately.
  - When the PWA is already open in the foreground (`onMessage`), render a prominent alert banner/toast with a quick-open button to `/incidents/{event_id}` and trigger an immediate `/api/status` refresh.
- **Authenticated Rendering of `INCIDENT_PHOTO` (`P2` — Section 9.3):**
  - Tapping an `INCIDENT_PHOTO` push navigates to `/incidents/{event_id}`.
  - Because `GET /api/media/{media_id}` requires `Authorization: Bearer <jwt>` (and is never exposed raw inside FCM `notification.image`), React PWA MUST fetch each image via `fetch`/axios with the JWT header and create an Object URL (`URL.createObjectURL(blob)`) to render the scene photo gallery securely.

### 3.2. Catalog of Push Notification Types Received on PWA (from Section 9.2)

| Notification `kind`     | Trigger Event                                                                 | Target Roles                  | Tap Destination (`data.url`) |
| :---------------------- | :---------------------------------------------------------------------------- | :---------------------------- | :--------------------------- |
| `INCIDENT_WARNING`      | New incident opened at early `WARNING` level (smoke/gas > threshold for 3s)   | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `INCIDENT_ALARM_FIRE`   | Confirmed fire alarm `ALARM_FIRE` (or flare-up incrementing `alarm_seq`)      | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `INCIDENT_ALARM_GAS`    | Confirmed gas leak alarm `ALARM_GAS` (or flare-up incrementing `alarm_seq`)   | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `INCIDENT_CLOSED`       | Incident safely resolved and `CLOSED`                                         | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `INCIDENT_PHOTO`        | (`P2`) All scene photos for the incident finished syncing (`SYNCED`)          | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `DEVICE_OFFLINE_ALARM`  | Device lost connectivity **while an `OPEN` incident is in `ALARM`**           | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`      |
| `DEVICE_OFFLINE`        | Device transitioned to `OFFLINE` during normal operation                      | `ADMIN` only (active)         | `/devices`                   |
| `DEVICE_ONLINE`         | Device reconnected `ONLINE` after being `OFFLINE`                             | `ADMIN` only (active)         | `/devices`                   |
| `DEVICE_FAULT`          | New hardware fault code appeared in device `faults` array                     | `ADMIN` only (active)         | `/devices`                   |

### 3.3. Auth Session & `fcm_tokens` Login / Logout Lifecycle (Sections 11.1 & 13.2)

1. **On Login (`POST /api/auth/login`):**
   - Receive an **8-hour** JWT along with `user` (`user_id`, `username`, `role`).
   - Explicitly handle `401` (invalid username/password) and `423 Locked` (account temporarily locked for **15 minutes** after 5 consecutive failed password attempts).
2. **Register / Refresh Push Token (`POST /api/fcm-tokens`):**
   - After successful login (and once `Notification.requestPermission() === 'granted'`), React PWA calls Firebase JS SDK `getToken(messaging, { vapidKey, serviceWorkerRegistration })` to obtain the FCM Registration Token.
   - Call `POST /api/fcm-tokens` with `{"token": "...", "device_label": "..."}` (e.g., `"Chrome Android"`, `"Edge Laptop"`, `"iOS PWA"`).
   - Backend upserts by `token` and reassigns `user_id` to the newly logged-in user (`is_active = true`, `last_seen_at = NOW()`), preventing push leakage if users switch accounts on the same browser/phone.
   - Re-invoke `POST /api/fcm-tokens` on app startup whenever a valid JWT session exists to refresh `last_seen_at` and capture silent browser token rotations.
3. **On Logout (`DELETE /api/fcm-tokens` — Mandatory Before Clearing JWT):**
   - **Before** deleting the JWT from client storage, if an FCM `token` exists on the current browser/device, React PWA **MUST call `DELETE /api/fcm-tokens`** with `{"token": "..."}` (authenticated with the current JWT) so Backend sets `is_active = false`, guaranteeing the logged-out device **immediately stops receiving push notifications** (Acceptance Test `TC-08`).

---

## 4. Vite Build Configuration, Environment Variables & PWA Packaging (Sections 13.2 & 14)

### 4.1. Build-Time Environment Variables (`Vite` — Section 14)

Provide all 5 `VITE_`-prefixed environment variables when building the frontend:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_VAPID_KEY=...
```

> **Security Invariant (Section 13.2):** Client-side `firebaseConfig` and `vapidKey` are public Web Push application identifiers used solely by browsers to request an FCM Registration Token; they have zero permission to send notifications. **NEVER** place the Firebase Admin SDK Service Account JSON file inside the Frontend repository or bundle.

### 4.2. Static Bundle Serving & HTTPS Tunnel Exposure (Section 14)

- Serve the compiled React PWA `dist/` directory directly from the Backend process (or a same-origin reverse proxy) so static assets and `/api/*` share a single origin without complex CORS setup.
- Both **`manifest.webmanifest`** (configuring app name, icons, `display: "standalone"` for mobile home-screen installation) and **`firebase-messaging-sw.js`** **MUST be served at the root path `/`** of the HTTPS domain (`PUBLIC_PWA_URL=https://<tunnel-domain>`).
- During Internet outages where the internal LAN remains up (Acceptance Test `TC-09`), operators opening React PWA via the internal LAN address MUST still be able to monitor live telemetry, inspect incidents, and control the water pump via `/api/status` HTTP polling.
