# TIẾN ĐỘ TRIỂN KHAI DỰ ÁN

---

## Tổng quan tiến độ

|  Giai đoạn  | Hạng mục công việc chính                                                                    | Ưu tiên |    Trạng thái    |
| :---------: | :------------------------------------------------------------------------------------------ | :-----: | :--------------: |
| **Phase 1** | Firmware an toàn cục bộ một tệp trên `ESP32-DevKit` (chạy độc lập không cần Wi-Fi/MQTT)     | **P0**  | `[x]` Hoàn thành |
| **Phase 2** | Mosquitto (MQTTS mTLS), PostgreSQL, NestJS MQTT Ingest & kết nối Wi-Fi/MQTTS trên ESP32     | **P0**  | `[x]` Hoàn thành |
| **Phase 3** | FCM Web Push trực tiếp, HTTPS Tunnel & React PWA giám sát cốt lõi (Bản MVP)                 | **P0**  | `[x]` Hoàn thành |
| **Phase 4** | Điều khiển bơm/tắt còi từ xa (`cmd/ack`), cấu hình ngưỡng từ xa & màn hình quản trị `ADMIN` | **P1**  | `[x]` Hoàn thành |

---

## Phase 1: Firmware An toàn Cục bộ trên `ESP32-DevKit` (`P0`)

_Đặc tả: `docs/00_OVERVIEW.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`_

- [x] **Khởi động an toàn & Cấu hình GPIO:** Cưỡng bức Relay Bơm (`GPIO26`), Còi (`GPIO27`) và LED trạng thái (`GPIO25`) về `OFF` ngay khi khởi động; cấu hình chân `ADC1` (`GPIO34` lửa, `GPIO32` gas MQ-6), `DHT11` (`GPIO4`, chỉ giám sát môi trường), nút nhấn vật lý (`GPIO14` báo cháy/dừng, `GPIO33` cấu hình Wi-Fi, chống dội 50 ms) và Watchdog phần cứng 10s.
- [x] **Đọc cảm biến chu kỳ 1s & `mq_warmup`:** Lấy trung bình 5 mẫu cho mỗi cảm biến nguy hiểm (đảo ngược `4095 - raw` cho cảm biến lửa active-low); bỏ qua ngưỡng MQ-6 trong `60s` đầu (`mq_warmup = true`) trong khi cảm biến lửa giám sát ngay từ `0s`. Đọc DHT11 mỗi `2s`.
- [x] **Máy trạng thái phát hiện cháy 4 trạng thái:** Triển khai `NORMAL`, `WARNING` (`3s`), `ALARM_GAS` (`5s`), và `ALARM_FIRE` (`5s`) với ngưỡng hồi phục `< 0.9 × ngưỡng` liên tục `5s`.
- [x] **Điều khiển máy bơm 3 chế độ & Còi:** Triển khai `PUMP_OFF`, `PUMP_AUTO` (có giữ bơm `pump_hold_sec = 5s` và ngắt bảo vệ mô-tơ `max_pump_duration_sec = 60s` `pump_limit`), `PUMP_MANUAL` (đếm ngược `millis()`), khóa cứng máy bơm khi `ALARM_GAS`, và nút nhấn vật lý.
- [x] **Log chẩn đoán JSON qua Serial (`v: 1`):** Xuất `[EVENT]` khi chuyển trạng thái và `[TELEMETRY]` (5s ở `NORMAL`, 1s khi có sự cố, gửi ngay khi đổi trạng thái/ngõ ra).

> **Tệp triển khai Phase 1 (`esp32-firmware/esp32-devkit/`):**
>
> - Firmware Arduino: `platformio.ini`, `src/main.cpp`
> - Kiểm thử mô phỏng trên máy chủ: `test/sim_phase1_tests.cpp`

---

## Phase 2: Backend, Mosquitto, PostgreSQL & ESP32 MQTTS (`P0`)

_Đặc tả: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/04_DATABASE_SCHEMA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [x] **Cài đặt PostgreSQL & Các bảng cốt lõi (TypeORM):** Tạo migrations và entities cho `users`, `fcm_tokens`, `refresh_tokens`, `devices`, `device_configs`, `sensor_readings`, `incidents`, `device_commands` (gồm chỉ số duy nhất cục bộ `uq_one_open_incident_per_device` và `uq_one_pending_cmd_per_device`); tự seed tài khoản `ADMIN` và thiết bị `dk-01`.
- [x] **Cấu hình Mosquitto (mTLS) & Docker Compose:** Thiết lập `docker-compose.yml`, `mosquitto.conf` (cổng `1883` nội bộ + cổng `8883` MQTTS TLS 1.2 mTLS), `acl_file`, `init-passwords.sh`, và `init-certs.sh`.
- [x] **Wi-Fi & MQTTS mTLS trên `ESP32-DevKit`:** Bổ sung `WiFiManager` không chặn + `WiFiClientSecure` + `PubSubClient` (`clean_session = true`, đồng bộ NTP không chặn, LWT `{"v":1,"online":false}` retained trên `fire/{id}/status`) gửi `telemetry`, `event`, và heartbeat `status` mỗi 30s.
- [x] **NestJS MQTT Ingest & `/api/health`:** Tiếp nhận `telemetry` → `sensor_readings` (`NOW()`), `event` → mở/nâng cấp/đóng `incidents`, `status` → `ONLINE`/`OFFLINE` (bỏ qua `retain == true` cho `last_seen_at`), kèm cron job dọn dữ liệu cũ hơn 30 ngày hằng ngày.

> **Tệp triển khai Phase 2:**
>
> - Hạ tầng: `docker-compose.yml`, `infra/mosquitto/config/{mosquitto.conf,acl_file}`, `infra/mosquitto/{init-passwords.sh,init-certs.sh}`, `.gitignore`
> - Backend: `backend-app/.env.example`, `backend-app/src/{main.ts,app.module.ts}`, `backend-app/src/database/*`, `backend-app/src/{users,devices,sensor-readings,incidents,mqtt,health}/*`
> - Firmware: `esp32-firmware/esp32-devkit/{platformio.ini,include/secrets.h.example,src/main.cpp,test/sim_phase1_tests.cpp}`

---

## Phase 3: FCM Push Trực tiếp, HTTPS Tunnel & React PWA Giám sát (`P0` — MVP)

_Đặc tả: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [x] **API Xác thực & FCM Token:** Triển khai `/api/auth/{login,refresh,logout,me,change-password}`, `/api/fcm-tokens`, `JwtAuthGuard`, `RolesGuard`, Rotating `HttpOnly` Refresh Cookie, `helmet()` và Rate Limiting.
- [x] **API Giám sát & Gửi FCM trực tiếp:** Triển khai `GET /api/status`, `GET /api/devices/{id}/readings`, `GET /api/incidents`, `GET /api/incidents/{id}` và gửi Web Push qua `firebase-admin` (có chế độ dry-run an toàn khi chưa nạp file JSON).
- [x] **React PWA & Service Worker:** Xây dựng Đăng nhập, Dashboard trực tiếp (poll 3s, No-Optimistic-UI), Biểu đồ cảm biến, Danh sách & Chi tiết sự cố `/incidents/{id}`, và `firebase-messaging-sw.js` điều hướng sâu khi chạm thông báo.

---

## Phase 4: Điều khiển Từ xa & Quản trị Hệ thống (`P1`)

_Đặc tả: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [x] **MQTT `cmd` & `config` trên `ESP32-DevKit`:** Xử lý `fire/{id}/cmd` (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`) → trả `fire/{id}/cmd/ack`; xử lý bản tin retained `fire/{id}/config` → kiểm tra biên an toàn & lưu vào `Preferences` (NVS).
- [x] **Backend API Lệnh, Cấu hình & Quản trị:** Triển khai `POST /api/devices/{id}/commands`, `GET /api/commands`, `GET /api/commands/{id}`, tiếp nhận `cmd/ack`, bộ quét `TIMEOUT` (2s/10s), bộ quét `OFFLINE` (30s/90s), `GET`/`PUT /api/devices/{id}/config`, và CRUD `/api/devices` & `/api/users` cho `ADMIN`.
- [x] **Giao diện Điều khiển & Quản trị React PWA:** Hoàn thiện bảng điều khiển bơm/tắt còi (No-Optimistic-UI), biểu mẫu cấu hình ngưỡng, trang lịch sử lệnh, hồ sơ cá nhân và trang quản trị Thiết bị/Người dùng.

---
