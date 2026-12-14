# 07. ERROR HANDLING, SECURITY, DEPLOYMENT & ACCEPTANCE QA

_(Streamlined Course-Project Operations & QA Guide — see hardware safety in `docs/02_FIRMWARE_ESP32_DEVKIT.md`)_

---

## 1. Key Failure & Safety Safeguards

| Scenario                                      | System Safeguard                                                                                                                |
| :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **WiFi / MQTT / Backend down during a fire**  | `ESP32-DevKit` reconnects non-blockingly every 5s; its 1-second sensor read, buzzer, LED, and automatic water pump run normally |
| **ESP32 unexpected reset / brown-out**        | First lines of `setup()` force Pump, Buzzer, and LED `OFF`, enter `NORMAL`, and apply 60s `mq_warmup` (flame still active at 0s)|
| **Firmware loop hang**                        | 10-second ESP32 Hardware Task Watchdog resets MCU into safe `OFF` boot state                                                    |
| **Water tank empty / fire persists > 60s**    | Auto-pump cuts off at `max_pump_duration_sec` (`pump_limit = true`) to protect pump motor; buzzer stays ON                      |
| **Gas leak (`ALARM_GAS`)**                    | Firmware hard-blocks both automatic pumping and remote `PUMP_ON` (`REJECTED: GAS_HAZARD`)                                       |
| **Command unacknowledged > 10s**              | Backend marks command `TIMEOUT` without auto-retrying; React PWA never shows false `PUMP ON`                                    |
| **FCM / Internet down while LAN is up**       | Incident is already saved in PostgreSQL; React PWA on LAN shows live alerts immediately while FCM error is safely logged        |

---

## 2. Security & Single-Host Deployment

- **Passwords & Secrets:** Hash user passwords with `bcrypt`/`argon2`. Keep `.env` (`JWT_SECRET`, `DATABASE_URL`, `MQTT_PASSWORD`, `FIREBASE_SERVICE_ACCOUNT_PATH`) out of Git.
- **Mosquitto ACL:** Set `allow_anonymous false`, assign per-device credentials in `password_file`, and lock each device to `fire/%u/...` in `acl_file`.
- **Network Segmentation:** Expose **only** the NestJS HTTP port (`:8080`, serving static React PWA `dist/` + `/api`) via `Tailscale Funnel` or `Cloudflare Tunnel` for mobile HTTPS Web Push. Keep PostgreSQL (`127.0.0.1:5432`), Mosquitto (`:1883` LAN), and `/device-api/*` strictly local.

Minimal `mosquitto.conf`:
```text
listener 1883 0.0.0.0
allow_anonymous false
password_file /mosquitto/config/password_file
acl_file /mosquitto/config/acl_file
persistence true
persistence_location /mosquitto/data/
```

---

## 3. Course Project Acceptance Test Cases (`TC-01`..`TC-08`)

|    ID     | Test Scenario                                                                       | Expected Result                                                                                              |
| :-------: | :---------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| **TC-01** | Trigger flame sensor for `5s` while **WiFi is disconnected**                        | Enters `ALARM_FIRE`: Buzzer ON, solid LED ON, Water Pump ON autonomously                                     |
| **TC-02** | Flick lighter briefly for `1–2s` (`< confirm_cycles_n`)                             | Counter resets to `0`; stays `NORMAL` with zero false alarm                                                  |
| **TC-03** | Remove flame during `ALARM_FIRE`                                                    | After `5s` clear + `pump_hold_sec` (`5s`), pump/buzzer/LED turn OFF and state returns to `NORMAL`            |
| **TC-04** | Apply unlit gas to MQ-6 for `5s` (after 60s `mq_warmup`)                            | Enters `ALARM_GAS`: Buzzer & fast LED ON, **Water Pump stays strictly OFF**                                  |
| **TC-05** | Sustain flame past `max_pump_duration_sec` (`60s`) or press physical `RST`          | At `60s`: pump cuts off (`pump_limit = true`), buzzer stays ON. On `RST`: pump & buzzer immediately boot OFF |
| **TC-06** | Trigger fire with WiFi & Internet active; tap mobile push; then log out             | `incidents` row created, **1 FCM push** received, tap opens `/incidents/{id}`; logout stops pushes           |
| **TC-07** | Click `"Pump On (15s)"` on React PWA in `NORMAL`                                    | Shows `PENDING` → `EXECUTED` → badge turns `PUMP ON` from telemetry → auto-off after `15s` on ESP32          |
| **TC-08** | Click `"Pump On"` during `ALARM_GAS` or while ESP32 is unplugged                    | In `ALARM_GAS`: `REJECTED (GAS_HAZARD)`. Unplugged: `409` or `TIMEOUT (10s)`; UI never shows false `PUMP ON` |
