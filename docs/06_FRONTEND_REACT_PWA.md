# 06. REACT PWA FRONTEND, DESIGN SYSTEM & UI SYNCHRONIZATION RULES

_(Streamlined React PWA Specification - see REST API contracts in `docs/05_BACKEND_API_AND_JOBS.md`)_

---

## 1. Tech Stack & Core Anti-Responsibilities

- **Core Stack:** React 19 + Vite 8 + TypeScript + `vite-plugin-pwa` + Firebase JS SDK (`firebase-messaging-sw.js`) + **3-second HTTP Polling** (`GET /api/status`). No WebSockets, no Firestore/RTDB.
- **UI & Utility Libraries (`frontend-app/`):**
  - **Styling & Icons:** `tailwindcss` + `@tailwindcss/vite`, `lucide-react`
  - **Motion & Feedback:** `framer-motion` (subtle page fade & mobile sidebar drawer), `react-hot-toast` (command/FCM foreground toasts)
  - **Routing, HTTP & Charts:** `react-router-dom`, `axios`, `recharts`
  - **PWA & Push:** `vite-plugin-pwa`, `firebase`
- **HTTPS Requirement:** Served with `/api` behind a single HTTPS domain (`Tailscale Funnel` or `Cloudflare Tunnel`) so desktop and mobile browsers allow Service Worker registration and FCM Web Push.
- **Strict No-Optimistic-UI Rule:** Clicking `"Turn Pump On"` or `"Turn Pump Off"` **MUST NEVER** immediately flip the hardware pump indicator. The UI displays command progress (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) separately from the actual hardware badge (`latest_reading.pump_on`).

---

## 2. Role Permissions & Pump UI Synchronization Matrix

### 2.1. Action Rules

| Action                            | `OPERATOR` | `ADMIN` | UI Guard                                                                                   |
| :-------------------------------- | :--------: | :-----: | :----------------------------------------------------------------------------------------- |
| **Pump On (`1–60s`)**             |  Allowed   | Allowed | Disabled when `OFFLINE`, in `ALARM_GAS`, `pump_limit == true`, or while a cmd is `PENDING` |
| **Pump Off**                      |  Allowed   | Allowed | Enabled whenever `ONLINE`                                                                  |
| **Silence Buzzer**                |  Allowed   | Allowed | Enabled when `ONLINE` and `system_state` is `ALARM_FIRE` or `ALARM_GAS`                    |
| **Edit Thresholds / Pump Timers** |   Hidden   | Allowed | `ADMIN` only (`PUT /api/devices/{id}/config`)                                              |
| **Manage Devices & Users**        |   Hidden   | Allowed | `ADMIN` only                                                                               |

### 2.2. Hardware State vs. Command Status Display

| Device Condition                         | Hardware Pump Badge                                 | Command Status Feedback                                   |
| :--------------------------------------- | :-------------------------------------------------- | :-------------------------------------------------------- |
| `ONLINE` and `stale == false` (`<= 15s`) | Reflect `latest_reading.pump_on` (**ON** / **OFF**) | Latest command result (`Executed` / `Rejected: <reason>`) |
| `ONLINE` and `stale == true` (`> 15s`)   | **Unknown (stale data)**                            | Show last seen timestamp                                  |
| `OFFLINE`                                | **Unknown (Device offline)**                        | Disable actuator buttons                                  |
| Command `PENDING` (`<= 10s`)             | **Keep previous `pump_on` badge unchanged**         | Spinner `"Waiting for ESP32 confirmation..."`             |

_(Also display clear status pills whenever `mq_warmup == true` or `pump_limit == true`.)_

---

## 3. FCM Web Push & Session Lifecycle

1. **Login & Token Registration:** After `POST /api/auth/login`, request Notification permission, obtain the FCM token via Firebase JS SDK (`VITE_FIREBASE_*` + `VITE_FIREBASE_VAPID_KEY`), and call `POST /api/fcm-tokens`.
2. **Safe Dry-Run Fallback:** If `VITE_FIREBASE_*` env vars are not yet configured, `src/utils/firebase.ts` MUST gracefully skip Firebase initialization (returning `null` for token) so Login, Dashboard polling, Charts, and Incident pages work 100% offline/without Firebase.
3. **Deep-Linking (`public/firebase-messaging-sw.js`):** Tapping a push notification reads `data.url` (e.g., `"/incidents/12"`) and opens/focuses the PWA directly on that incident detail screen. When the app is already open in the foreground (`onMessage`), show a prominent alert toast (`react-hot-toast`) and trigger an immediate `/api/status` refresh.
4. **Logout Cleanup:** **Before** clearing the JWT in `localStorage`, call `DELETE /api/fcm-tokens` so the logged-out phone/browser immediately stops receiving push alerts.

---

## 4. Visual Design System (Editorial / Brutalist Light Theme)

Follow a high-contrast, crisp technical editorial aesthetic (inspired by `awards-tracker-2026`):

### 4.1. Color Tokens

| Token / Usage                   | Hex Code  | Semantics                                                                  |
| :------------------------------ | :-------: | :------------------------------------------------------------------------- |
| **Background**                  | `#ffffff` | Clean pure-white canvas (`color-scheme: light`)                            |
| **Primary Text / Ink**          | `#000000` | Primary typography, active borders, high-contrast buttons                  |
| **Secondary Text & Grid Lines** | `#a3a3a3` | Labels, subtitles, muted metadata, crisp 1px grid borders (`#e2e2e2` soft) |
| **Fire Alarm Highlight**        | `#F63115` | `ALARM_FIRE` banner, fire sensor danger level, critical alert emphasis     |
| **Accent Red**                  | `#FF204E` | Secondary danger emphasis / active alarm badges                            |
| **Warning / Gas Highlight**     | `#fcad03` | `WARNING` & `ALARM_GAS` alerts, `mq_warmup`, `stale` warnings              |
| **Online / Safe Emerald**       | `#10B981` | `ONLINE` status dot, `NORMAL` state badge, safe reading indicator          |

### 4.2. Typography & Surface Rules

- **Font Family:** **`Lexend`** (loaded via Google Fonts in `index.html`, weights `400..700`, fallback `ui-sans-serif, system-ui, sans-serif`).
- **Headings:** Uppercase (`text-transform: uppercase`), medium weight (`500`), tight tracking (`tracking-tight` / `tracking-tighter`). Page titles inside `PageContainer` use `text-3xl md:text-5xl uppercase text-black` with an uppercase `text-secondary` subtitle.
- **Surfaces & Borders:** Prefer flat white surfaces divided by sharp 1px lines (`border border-secondary` or `grid-border` cells with `border-r border-b border-secondary`), crisp corners (`rounded-none` for data grid cells/cards, subtle `rounded` only where appropriate), and avoid heavy drop shadows or glossy gradients.
- **Motion:** Subtle opacity fade-ins (`framer-motion` `0.15s`) and smooth mobile drawer slide-in/out; keep updates snappy and legible during live 3-second polling.

---

## 5. App Shell, Navigation & Screen Blueprint

### 5.1. Responsive 2-Column AppShell (IoT Layout)

- **Desktop (`>= lg`):** Fixed left `Sidebar` (`w-64`, white background, `border-r border-secondary`) + flexible scrollable main content area (`px-6 md:px-10 py-8`).
- **Mobile (`< lg`):** Sticky topbar with hamburger menu button + `FIRE DETECTOR` brand label; tapping hamburger opens a `framer-motion` slide-over `Sidebar` drawer with backdrop overlay.
- **Sidebar Sections (top to bottom):**
  1. **Brand Header:** `FIRE DETECTOR` (`v2`) uppercase logo.
  2. **Always-Visible Live Device Selector:** Lists all controller devices from `/api/status` (e.g., `dk-01 - zone-01`) with a live status dot (`emerald` = `ONLINE/NORMAL`, `amber` = `WARNING/ALARM_GAS`, `red pulsing` = `ALARM_FIRE`, `gray` = `OFFLINE`). Clicking a device selects it across Dashboard & Charts.
  3. **Primary Navigation:**
     - `TỔNG QUAN` (`/`) - Live Dashboard
     - `BIỂU ĐỒ` (`/charts`) - Sensor History Charts
     - `SỰ CỐ` (`/incidents`) - Incident History & Detail (`/incidents/:id`)
     - _(Phase 4 - `ADMIN` only)_ `THIẾT BỊ & NGƯỠNG` (`/devices`), `NGƯỜI DÙNG` (`/users`)
  4. **Footer / Session Box:** Current user's `full_name` & `role` badge, Web Push status indicator, and **Đăng xuất** button.

### 5.2. Screen Specifications

1. **`LoginPage` (`/login`):**
   - Centered high-contrast black-and-white card (`border border-black`), `username` + `password` inputs, clear inline error on `401`, redirects to `/` (or saved return URL) upon login.
2. **`DashboardPage` (`/` - polls `GET /api/status` every 3 seconds):**
   - **Urgent Open-Incident Banner:** Full-width high-contrast banner at the top whenever `open_incidents.length > 0` (`#F63115` for `FIRE`, `#fcad03` for `GAS_LEAK`), showing device name, peak readings, and a button jumping directly to `/incidents/{incident_id}`.
   - **Device Overview Grid (`grid-border` cells):**
     - **Status Strip:** `ONLINE` / `OFFLINE` pill, `system_state` badge (`NORMAL` / `WARNING` / `ALARM_GAS` / `ALARM_FIRE`), `last_seen_at`, and explicit warning badges for `stale` (`Dữ liệu cũ > 15s`), `mq_warmup` (`Đang làm nóng cảm biến khí`), and `pump_limit` (`Đã ngắt bảo vệ bơm 60s`).
     - **4 Sensor Metric Cells:** **LỬA (Flame)** and **GAS (MQ-6)** showing normalized `0–4095` values with a horizontal progress bar colored by level, plus **NHIỆT ĐỘ (°C)** and **ĐỘ ẨM (%)** from DHT11 (informational only).
     - **2 Hardware Actuator Cells (Strict No-Optimistic-UI):** **MÁY BƠM (`ON`/`OFF`/`UNKNOWN`)** and **CÒI BÁO ĐỘNG (`ON`/`OFF`)** driven strictly by `latest_reading`. _(Phase 4 adds the timed `PUMP_ON` 1–60s, `PUMP_OFF`, and `SILENCE_ALARM` controls directly below in a separate Command Status panel.)_
   - **Mini Live Chart:** Compact Recharts multi-line preview of the selected device's last 60 readings.
3. **`ChartsPage` (`/charts`):**
   - Device selector + range/limit selector (`60`, `120`, `300`, `500` points or `from`/`to` timestamps) calling `GET /api/devices/:id/readings`.
   - Recharts `ResponsiveContainer` + `LineChart` plotting Flame (`#F63115`) and Gas (`#fcad03`) over `recorded_at`, plus a separate ambient `AmbientChart` for DHT11 temperature & humidity.
4. **`IncidentsPage` (`/incidents`) & `IncidentDetailPage` (`/incidents/:id`):**
   - Filter bar (`status`: All / `OPEN` / `CLOSED`; `incident_type`: All / `FIRE` / `GAS_LEAK`), crisp bordered table, pagination (`page`, `page_size`).
   - Detail page `/incidents/:id` (FCM deep-link destination): incident summary cards (`incident_type`, `severity`, `status`, `peak_flame`, `peak_gas`, `pump_activated`, `started_at`, `closed_at`) + table of related `commands`.

---

## 6. Recommended Folder Structure & Environment Variables (`frontend-app/`)

```text
frontend-app/
├── .env.example
├── index.html                        # Loads Google Font "Lexend"
├── public/
│   └── firebase-messaging-sw.js      # Background FCM Web Push + notificationclick deep-link
└── src/
    ├── api/
    │   ├── axiosClient.ts            # Base URL (VITE_API_BASE_URL), Bearer JWT interceptor, 401 handler
    │   └── fireApi.ts                # Typed API wrappers (/api/auth/*, /api/status, /readings, /incidents)
    ├── context/
    │   └── AuthContext.tsx           # User session, JWT storage, login/logout + FCM token sync
    ├── components/
    │   ├── AppShell.tsx              # 2-column responsive layout + mobile topbar + FCM toast listener
    │   ├── Sidebar.tsx               # Brand, live device list, nav links, user footer
    │   ├── PageContainer.tsx         # Editorial uppercase title/subtitle + loading/error states
    │   ├── StatusBadge.tsx           # State & warning pills (NORMAL/WARNING/ALARM_GAS/ALARM_FIRE/STALE)
    │   └── SensorChart.tsx           # Reusable Recharts Flame/Gas & DHT11 ambient line charts
    ├── pages/
    │   ├── LoginPage.tsx
    │   ├── DashboardPage.tsx
    │   ├── ChartsPage.tsx
    │   ├── IncidentsPage.tsx
    │   └── IncidentDetailPage.tsx
    └── utils/
        └── firebase.ts               # Safe lazy Firebase init (no-op if VITE_FIREBASE_* unset)
```

`frontend-app/.env.example`:

```env
VITE_API_BASE_URL=http://127.0.0.1:8080

# Optional: fill when enabling Firebase Web Push (FCM)
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_VAPID_KEY=
```
