# 06. REACT PWA FRONTEND, WEB PUSH & UI SYNCHRONIZATION RULES

_(Streamlined React PWA Specification — see REST API contracts in `docs/05_BACKEND_API_AND_JOBS.md`)_

---

## 1. Tech Stack & Core Anti-Responsibilities

- **Stack:** React + Vite + `vite-plugin-pwa` + Firebase JS SDK (`firebase-messaging-sw.js`) + **3-second HTTP Polling** (`GET /api/status`). No WebSockets, no Firestore/RTDB.
- **HTTPS Requirement:** Served with `/api` behind a single HTTPS domain (`Tailscale Funnel` or `Cloudflare Tunnel`) so desktop and mobile browsers allow Service Worker registration and FCM Web Push.
- **Strict No-Optimistic-UI Rule:** Clicking `"Turn Pump On"` or `"Turn Pump Off"` **MUST NEVER** immediately flip the hardware pump indicator. The UI displays command progress (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) separately from the actual hardware badge (`latest_reading.pump_on`).

---

## 2. Role Permissions & Pump UI Synchronization Matrix

### 2.1. Action Rules

| Action                          | `OPERATOR` | `ADMIN` | UI Guard                                                                                     |
| :------------------------------ | :--------: | :-----: | :------------------------------------------------------------------------------------------- |
| **Pump On (`1–60s`)**           |  Allowed   | Allowed | Disabled when `OFFLINE`, in `ALARM_GAS`, `pump_limit == true`, or while a cmd is `PENDING`   |
| **Pump Off**                    |  Allowed   | Allowed | Enabled whenever `ONLINE`                                                                    |
| **Silence Buzzer**              |  Allowed   | Allowed | Enabled when `ONLINE` and `system_state` is `ALARM_FIRE` or `ALARM_GAS`                      |
| **Edit Thresholds / Pump Timers**|  Hidden    | Allowed | `ADMIN` only (`PUT /api/devices/{id}/config`)                                                |
| **Manage Devices & Users**      |  Hidden    | Allowed | `ADMIN` only                                                                                 |

### 2.2. Hardware State vs. Command Status Display

| Device Condition                           | Hardware Pump Badge                                 | Command Status Feedback                                      |
| :----------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------- |
| `ONLINE` and `stale == false` (`<= 15s`)   | Reflect `latest_reading.pump_on` (**ON** / **OFF**) | Latest command result (`Executed` / `Rejected: <reason>`)    |
| `ONLINE` and `stale == true` (`> 15s`)     | **Unknown (stale data)**                            | Show last seen timestamp                                     |
| `OFFLINE`                                  | **Unknown (Device offline)**                        | Disable actuator buttons                                     |
| Command `PENDING` (`<= 10s`)               | **Keep previous `pump_on` badge unchanged**         | Spinner `"Waiting for ESP32 confirmation..."`                |

_(Also display clear status pills whenever `mq_warmup == true` or `pump_limit == true`.)_

---

## 3. FCM Web Push & Session Lifecycle

1. **Login & Token Registration:** After `POST /api/auth/login`, request Notification permission, obtain the FCM token via Firebase JS SDK (`VITE_FIREBASE_*` + `VITE_FIREBASE_VAPID_KEY`), and call `POST /api/fcm-tokens`.
2. **Deep-Linking (`firebase-messaging-sw.js`):** Tapping a push notification reads `data.url` (e.g., `"/incidents/12"`) and opens/focuses the PWA directly on that incident detail screen. When the app is already open in the foreground (`onMessage`), show an alert toast and refresh `/api/status`.
3. **Logout Cleanup:** **Before** clearing the JWT in localStorage, call `DELETE /api/fcm-tokens` so the logged-out phone/browser immediately stops receiving push alerts.
