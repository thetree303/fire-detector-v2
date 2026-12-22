# 05. BACKEND REST API, REMOTE CONTROL & BACKGROUND TIMERS

_(Streamlined NestJS Monolith Specification - see MQTT/FCM contracts in `docs/01_CONTRACTS_MQTT_AND_FCM.md` and DB Schema in `docs/04_DATABASE_SCHEMA.md`)_

---

## 1. Remote Command Lifecycle (`No Optimistic UI`)

Every manual actuator action from React PWA is tracked in `device_commands`:

1. `POST /api/devices/{id}/commands` verifies the device is `ONLINE` and has no other `PENDING` command (otherwise returns `409 Conflict`).
2. Inserts a `PENDING` row, publishes `fire/{id}/cmd` (QoS 1) to Mosquitto, and returns `202 Accepted {command_id, status: "PENDING"}`.
3. When ESP32 replies on `fire/{id}/cmd/ack`, Backend updates the row to `EXECUTED` or `REJECTED` (with `reject_reason`: `GAS_HAZARD`, `PUMP_LIMIT`, `NOT_IN_ALARM`, `INVALID`) and sets `acked_at = NOW()`.
4. If no `cmd/ack` arrives within **10 seconds**, Backend's lightweight timer marks the row `TIMEOUT` (never auto-retries).

---

## 2. REST API Endpoints

All `/api/*` routes return JSON (`{"error": {"code": "...", "message": "..."}}` on error) and require `Authorization: Bearer <jwt>` except `/api/auth/login` and `/api/health`.

### 2.1. Authentication, FCM Tokens & Users

| Method   | Endpoint                    | Role          | Purpose & Contract                                                                                                                                                       |
| :------- | :-------------------------- | :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/auth/login`           | Public          | Body `{"username", "password"}` → `200 {"token", "user": {...}}` (`15m` RAM access token) + `HttpOnly; SameSite=Lax` cookie `fd_refresh_token` (`7d`) (rate-limited `5/min`) |
| `POST`   | `/api/auth/refresh`         | Public (Cookie) | Reads `fd_refresh_token` cookie, rotates token in DB (with reuse detection), returns fresh `15m` access token + rotated cookie (rate-limited `20/min`)                           |
| `POST`   | `/api/auth/logout`          | Public (Cookie) | Revokes current `fd_refresh_token` in DB and clears cookie (`204 No Content`)                                                                                                    |
| `GET`    | `/api/auth/me`              | Authenticated   | Returns current user profile                                                                                                                                                     |
| `PATCH`  | `/api/auth/me`              | Authenticated   | Body `{"username", "full_name"}` → Updates current user's username and/or display name                                                                                           |
| `POST`   | `/api/auth/change-password` | Authenticated   | Body `{"current_password", "new_password"}` → `200 {"ok": true}`; revokes all other refresh tokens and rotates current cookie (rate-limited `5/min`)                             |
| `POST`   | `/api/fcm-tokens`           | Authenticated | Body `{"token", "device_label"}` → Upserts token for current `user_id`, sets `is_active = true`                                                                          |
| `DELETE` | `/api/fcm-tokens`           | Authenticated | Body `{"token"}` → Sets `is_active = false` on logout so device stops receiving pushes                                                                                   |
| `GET`    | `/api/users`                | `ADMIN`       | Paginated user list (`search`, `role`, `is_active`, `page`, `page_size`)                                                                                                 |
| `POST`   | `/api/users`                | `ADMIN`       | Creates user `{"username", "password", "full_name", "role"}`                                                                                                             |
| `PATCH`  | `/api/users/{user_id}`      | `ADMIN`       | Updates `role` or `is_active` only (cannot change other users' name/password; blocks disabling the last active `ADMIN`)                                                  |

### 2.2. Live Status, Telemetry Charts & Incidents

| Method | Endpoint                       | Role          | Purpose & Contract                                                                                                                             |
| :----- | :----------------------------- | :------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/status`                  | Authenticated | Polled every 3s by PWA: returns `devices` (each with `latest_reading` + computed `stale: status=='OFFLINE' \|\| age>15s`) and `open_incidents` |
| `GET`  | `/api/devices/{id}/readings`   | Authenticated | Query `limit` (default `120`, max `500`) or `from`/`to` → time-series points for sensor charts                                                 |
| `GET`  | `/api/incidents`               | Authenticated | Paginated incident list (`device_id`, `status`, `incident_type`, `page`, `page_size`)                                                          |
| `GET`  | `/api/incidents/{incident_id}` | Authenticated | Full incident details + matching `commands` (+ `media` list if `P2` enabled)                                                                   |
| `GET`  | `/api/media/{media_id}`        | Authenticated | (`P2`) Streams incident JPEG image                                                                                                             |
| `GET`  | `/api/health`                  | Public        | Returns `200 {"db": "ok", "mqtt": "ok"}`                                                                                                       |

### 2.3. Actuator Commands, Threshold Config & Device Registry

| Method   | Endpoint                                      | Role          | Purpose & Contract                                                                                                     |
| :------- | :-------------------------------------------- | :------------ | :--------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/devices/{id}/commands`                  | Authenticated | Body `{"command_type": "PUMP_ON", "duration_sec": 15}` (or `PUMP_OFF` / `SILENCE_ALARM`) → `202` or `409`              |
| `GET`    | `/api/commands`                               | Authenticated | Paginated command audit log (`device_id`, `command_type`, `status`, `from`, `to`, `page`, `page_size`) with issuer info |
| `GET`    | `/api/commands/{command_id}`                  | Authenticated | Polls command status (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) with issuer info                                 |
| `GET`    | `/api/devices/{id}/config`                    | Authenticated | Reads `device_configs` thresholds & pump timers                                                                        |
| `PUT`    | `/api/devices/{id}/config`                    | `ADMIN`       | Validates ranges, saves to `device_configs`, and publishes retained MQTT `fire/{id}/config`                            |
| `GET`    | `/api/devices`                                | `ADMIN`       | Paginated IoT device list (`search`, `device_type`, `status`, `page`, `page_size`)                                     |
| `POST`   | `/api/devices`                                | `ADMIN`       | Registers device (auto-creates default `device_configs` for `CONTROLLER`; generates one-time `api_token` for `CAMERA`) |
| `PATCH`  | `/api/devices/{id}`                           | `ADMIN`       | Updates `device_name` and/or `zone_code` only (`device_type` is immutable)                                             |
| `DELETE` | `/api/devices/{id}`                           | `ADMIN`       | Deletes a device                                                                                                       |
| `POST`   | `/device-api/zones/{zone_code}/images` (`P2`) | Device Token  | Internal LAN only: accepts raw JPEG (`<= 200 KB`) from `ESP32-CAM` and attaches to active zone incident                |

---

## 3. Lightweight In-Process Timers (No External Workers)

1. **Command Timeout Sweep (every `2s`):** Marks `device_commands` with `status = 'PENDING'` and `NOW() - issued_at > INTERVAL '10 seconds'` as `'TIMEOUT'`.
2. **Device Offline Sweep (every `30s`):** Marks `devices` with `status = 'ONLINE'` and `NOW() - last_seen_at > INTERVAL '90 seconds'` as `'OFFLINE'` and sends a `DEVICE_OFFLINE` push to `ADMIN`s (in addition to immediate LWT handling).
3. **Telemetry Retention Cleanup (on startup & daily at `3:00 AM`):** Deletes `sensor_readings` older than `READINGS_RETENTION_DAYS` (default `30` days; skipped on startup when `DISABLE_TIMERS=true`).
