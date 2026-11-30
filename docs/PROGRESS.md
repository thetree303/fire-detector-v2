# THEO DÕI TIẾN ĐỘ TRIỂN KHAI DỰ ÁN (IMPLEMENTATION PROGRESS)

_(Bám sát Lộ trình 6 giai đoạn tại Mục 15.1 và 12 kịch bản nghiệm thu tại Mục 15.2 của `SYSTEM_DESIGN.md`)_

> **Hướng dẫn sử dụng:** Cập nhật trạng thái `[ ]` thành `[x]` ngay sau khi hoàn thành và kiểm chứng thực tế từng hạng mục. Tài liệu tham chiếu cần nạp cho từng giai đoạn được ghi rõ ở đầu mỗi mục để tối ưu hóa ngữ cảnh.

---

## Tổng quan 6 Giai đoạn triển khai (Mục 15.1)

| Giai đoạn | Hạng mục công việc chính                                                        | Ưu tiên |     Trạng thái     |
| :-------: | :------------------------------------------------------------------------------ | :-----: | :----------------: |
| **GĐ 1**  | Firmware an toàn cục bộ trên ESP32-DevKit (chưa cần WiFi/MQTT)                  | **P0**  | `[ ]` Chưa bắt đầu |
| **GĐ 2**  | Hạ tầng Backend, Mosquitto & PostgreSQL (9 bảng + MQTT Ingest)                  | **P0**  | `[ ]` Chưa bắt đầu |
| **GĐ 3**  | Hàng đợi NVS Offline & Đồng bộ NTP trên ESP32-DevKit                            | **P0**  | `[ ]` Chưa bắt đầu |
| **GĐ 4**  | FCM Outbox, HTTPS Tunnel & React PWA giám sát cơ bản (Hoàn chỉnh MVP)           | **P0**  | `[ ]` Chưa bắt đầu |
| **GĐ 5**  | Điều khiển từ xa & Quản trị trên React PWA (`cmd/ack`, `config/ack`, `OFFLINE`) | **P1**  | `[ ]` Chưa bắt đầu |
| **GĐ 6**  | Tích hợp ESP32-CAM chụp và đồng bộ ảnh sự cố qua UART & HTTP                    | **P2**  | `[ ]` Chưa bắt đầu |

---

## Giai đoạn 1: Firmware an toàn cục bộ trên ESP32-DevKit (`P0`)

_Tài liệu cần đọc: `docs/00_OVERVIEW.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`_

- [ ] **An toàn khởi động & GPIO (`setup()`):** Cấu hình ngay dòng lệnh đầu tiên ngắt toàn bộ Relay bơm (`GPIO26`), Còi (`GPIO27`), Đèn LED (`GPIO25`); khởi tạo cảm biến trên cụm ADC1 (`GPIO34` lửa, `GPIO35` khói MQ-2, `GPIO32` gas MQ-6) và nút nhấn vật lý tắt còi (`GPIO33`, `INPUT_PULLUP`, chống dội phím 50 ms).
- [ ] **Đọc & lọc nhiễu ADC (chu kỳ cứng 1s):** Đọc 5 mẫu cách nhau 10 ms/cảm biến, tính trimmed mean (bỏ max/min, lấy trung bình 3 mẫu giữa), chuẩn hóa ADC `0–4095` (đảo `4095 - raw` nếu cảm biến lửa xuất áp thấp khi gặp lửa).
- [ ] **Phát hiện cảm biến lỗi (`Sensor Fault`):** Đánh dấu lỗi (`FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`) khi kẹt biên `0` hoặc `4095` liên tục đủ `FAULT_CYCLES = 10s` (gửi `null`, xóa bộ đếm vượt ngưỡng, khóa bơm tự động nếu lỗi cảm biến lửa); tự phục hồi sau 10 chu kỳ hợp lệ liên tiếp.
- [ ] **Cờ làm nóng cảm biến khí (`mq_warmup`):** Trong `MQ_WARMUP_SEC = 60s` đầu sau cấp nguồn, tạm bỏ qua so ngưỡng MQ-2/MQ-6 nhưng **vẫn giám sát cảm biến lửa hồng ngoại ngay từ giây đầu tiên**.
- [ ] **Máy trạng thái phát hiện cháy (5 trạng thái):** Triển khai đầy đủ chuyển đổi `NORMAL` ↔ `WARNING` (`WARN_CYCLES = 3s`) ↔ `ALARM_GAS` / `ALARM_FIRE` (`confirm_cycles_n = 5s` mặc định) → `COOLDOWN` (`COOLDOWN_SEC = 60s`) → `NORMAL` với hysteresis phục hồi `< 0.9 × ngưỡng` đủ `CLEAR_CYCLES = 5s`; sinh `event_id` (UUID v4), `rev`, `alarm_seq`, `peak_*`.
- [ ] **Máy trạng thái máy bơm hợp nhất (7 trạng thái):** Triển khai `IDLE`, `MANUAL_RUNNING`, `AUTO_RUNNING`, `AUTO_HOLD` (`pump_hold_sec = 10s`), `AUTO_REST` (`PUMP_REST_SEC = 10s`), `OVERRIDE_HOLD` (`60s`), `LOCKOUT` (sau `PUMP_MAX_CYCLES = 3` lượt báo `PUMP_LIMIT`); **khóa cứng bơm khi ở `ALARM_GAS`**.
- [ ] **Nút nhấn vật lý tắt còi & Hardware Watchdog:** Tách cờ `alarm_silenced` (chỉ tắt còi, giữ nguyên đèn LED và bơm; tự kêu lại khi leo thang/tái phát); kích hoạt Hardware Task Watchdog Timer `10 giây`.
- [ ] **Tiêu chí nghiệm thu GĐ 1:** Rút hoàn toàn mạng WiFi, mạch vẫn tự phát hiện lửa/gas, chống báo giả dưới `N` giây (`TC-01`, `TC-02`, `TC-03`, `TC-04`, `TC-05`), bật còi/bơm đúng luật và tự ngắt an toàn.

---

## Giai đoạn 2: Hạ tầng Backend, Mosquitto & PostgreSQL (`P0`)

_Tài liệu cần đọc: `docs/00_OVERVIEW.md`, `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/04_DATABASE_SCHEMA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **Dựng PostgreSQL & Migration 9 bảng:** Tạo đầy đủ 9 bảng (`users`, `fcm_tokens`, `devices`, `device_configs`, `sensor_readings`, `device_commands`, `incidents`, `incident_media`, `notifications`) kèm toàn bộ `PK`, `FK`, `UQ`, `CHECK`, Indexes và 2 Partial Unique Indexes (`uq_one_pending_cmd_per_device`, `uq_one_open_incident_per_device`); seed tài khoản `INIT_ADMIN_USER`.
- [ ] **Cấu hình Eclipse Mosquitto:** Thiết lập `mosquitto.conf` (`allow_anonymous false`, `persistence true`, `max_queued_messages 1000`), tạo `password_file` và `acl_file` phân quyền `backend` và khóa thiết bị theo mẫu `fire/%u/...`.
- [ ] **Kết nối WiFi & MQTT cơ bản trên ESP32-DevKit:** Kết nối MQTT `clean_session = true`, `keepalive = 30s`, khai báo LWT `{"v": 1, "online": false}` (QoS 1, `retain = true`); publish `telemetry` (5s khi `NORMAL`, 1s khi sự cố, tức thời khi đổi trạng thái/ngõ ra), `event` (QoS 1) và `status` heartbeat (30s).
- [ ] **MQTT Ingest trên Backend:** Kết nối persistent session (`clean_session = false`, `client_id = "fire-backend-main"`), trích xuất `device_id` từ đường dẫn topic, kiểm tra schema JSON `v: 1`.
- [ ] **Lưu trữ & Khử trùng lặp dữ liệu:**
  - Xử lý `telemetry` → lưu `sensor_readings` (`recorded_at = NOW()`) và cập nhật `devices.faults`, `last_seen_at`.
  - Xử lý `event` → upsert `incidents` **chỉ khi `incoming.rev > db.rev`**; tự động đóng sự cố `OPEN` cũ bằng `DEVICE_REBOOT` nếu xuất hiện `event_id` mới đang mở; xử lý ước lượng giờ `is_time_estimated`.
  - Xử lý `status` → cập nhật `ONLINE`/`OFFLINE` (bỏ qua làm mới `last_seen_at` nếu gói MQTT có cờ `retain = true` và `online = true`).
- [ ] **Job dọn dẹp `sensor_readings` & `/api/health`:** Cài đặt job xóa mẫu cảm biến cũ hơn 30 ngày (1 lần/ngày) và endpoint kiểm tra sức khỏe DB + MQTT.
- [ ] **Tiêu chí nghiệm thu GĐ 2:** ESP32 gửi dữ liệu thật vào DB; khởi động lại ESP32, khởi động lại Backend hoặc gửi lặp bản tin MQTT không sinh dữ liệu rác/trùng.

---

## Giai đoạn 3: Hàng đợi NVS Offline & Đồng bộ NTP trên ESP32-DevKit (`P0`)

_Tài liệu cần đọc: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **Đồng bộ thời gian NTP:** Cấu hình NTP UTC trên ESP32, kiểm tra mốc hợp lệ `epoch > 1700000000` (nếu chưa có NTP thì gửi `started_at = null` / `closed_at = null` để Backend tự gán kèm `is_time_estimated = TRUE`).
- [ ] **Hàng đợi vòng 10 ô sự cố trong NVS (Coalescing):** Khi mất kết nối MQTT, lưu/ghi đè ảnh chụp tích lũy mới nhất theo `event_id` vào đúng ô NVS của sự cố đó (tối đa 10 sự cố độc lập); chỉ xóa khỏi NVS sau khi nhận `PUBACK` từ Mosquitto.
- [ ] **Xử lý sự cố treo khi Reboot (`DEVICE_REBOOT`):** Lưu `open_event_id` vào NVS khi mở sự cố; nếu khởi động lại thấy còn `open_event_id` chưa đóng, tự đẩy bản tin đóng sự cố cũ (`closed = true`, `close_reason = "DEVICE_REBOOT"`) vào hàng đợi NVS.
- [ ] **Reconnect Backoff không chặn:** Triển khai kết nối lại WiFi/MQTT theo chu kỳ tăng dần `1s → 2s → 4s → 8s → ... → tối đa 60s` (+ jitter `0–500 ms`), hoàn toàn không làm trễ chu kỳ đọc cảm biến 1 giây.
- [ ] **Tiêu chí nghiệm thu GĐ 3:** Rút nguồn WiFi Router, gây cháy thử nghiệm đến khi tự tắt, bật lại Router → sự cố tự đồng bộ đầy đủ lên DB (`TC-06`, `TC-07`).

---

## Giai đoạn 4: FCM Outbox, HTTPS Tunnel & React PWA giám sát cơ bản (`P0` — Hoàn chỉnh MVP)

_Tài liệu cần đọc: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`, `docs/07_OPS_SECURITY_AND_QA.md`_

- [ ] **API Xác thực & FCM Token trên Backend:** Triển khai `POST /api/auth/login` (bcrypt/argon2, JWT 8h, khóa 15 phút sau 5 lần sai mật khẩu `423`), `GET /api/auth/me`, `POST /api/fcm-tokens` (upsert đổi chủ sở hữu `user_id`) và `DELETE /api/fcm-tokens` (thu hồi khi đăng xuất).
- [ ] **API Giám sát trên Backend:** Triển khai `GET /api/status` (tính động cờ `latest_reading.stale`), `GET /api/devices/{id}/readings` (hỗ trợ `bucket_sec`, tối đa 1.500 điểm), `GET /api/incidents` và `GET /api/incidents/{event_id}`.
- [ ] **Cơ chế DB Outbox & Job nền đẩy FCM (mỗi 2s):** Chèn nguyên tử `notifications` (`ON CONFLICT (user_id, dedupe_key) DO NOTHING`) trong cùng transaction cập nhật `incidents`; tích hợp Firebase Admin SDK đẩy FCM HTTP v1 multi-device fan-out, dọn token chết `404 UNREGISTERED` / `400` và retry backoff 5 bước (`5s → 15 phút`).
- [ ] **Khởi tạo React PWA & Service Worker:** Cấu hình React + Vite + `vite-plugin-pwa` + `manifest.webmanifest` + `firebase-messaging-sw.js` (xử lý `notificationclick` mở thẳng `/incidents/{event_id}`); luồng đăng nhập/đăng xuất gắn liền với đăng ký/thu hồi `fcm_tokens`.
- [ ] **Các màn hình giám sát cốt lõi trên React PWA:** Trang Tổng quan Dashboard (polling `/api/status` mỗi 3 giây, hiển thị trạng thái cảm biến, `system_state`, `pump_on`, `alarm_on`, `mq_warmup`, `faults`), Biểu đồ lịch sử cảm biến, Danh sách sự cố và Chi tiết sự cố `/incidents/{event_id}`.
- [ ] **Xuất bản HTTPS Tunnel:** Phục vụ bản build tĩnh `dist/` từ Backend và mở `Tailscale Funnel` hoặc `Cloudflare Tunnel` cho `/` và `/api` (chặn `/device-api` từ ngoài LAN).
- [ ] **Tiêu chí nghiệm thu GĐ 4 (MVP):** Phát hiện cháy → chữa cháy tại chỗ → lưu DB → nhận Web Push trên điện thoại → chạm thông báo mở thẳng trang sự cố trong React PWA; đăng xuất không còn nhận thông báo (`TC-08`, `TC-09`).

---

## Giai đoạn 5: Điều khiển từ xa & Quản trị trên React PWA (`P1`)

_Tài liệu cần đọc: `docs/01_CONTRACTS_MQTT_AND_FCM.md`, `docs/02_FIRMWARE_ESP32_DEVKIT.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [ ] **Xử lý lệnh `cmd` & cấu hình `config` trên ESP32-DevKit:**
  - Nhận `fire/{id}/cmd` (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`), lưu vòng 8 `command_id` gần nhất chống chạy lặp, kiểm tra `expires_at` (chỉ khi đã có NTP hợp lệ), kiểm tra `ALARM_GAS` (`GAS_HAZARD`) và `LOCKOUT` (`PUMP_LOCKOUT`), phản hồi `cmd/ack` và phát ngay `telemetry` (`OUTPUT_CHANGE`).
  - Nhận `fire/{id}/config` (retained), kiểm tra miền hợp lệ (`OUT_OF_RANGE`), so sánh `version > applied_version`, lưu NVS và phản hồi `config/ack` (`APPLIED`).
- [ ] **API Điều khiển, Cấu hình & Job Timeout trên Backend:**
  - Triển khai `POST /api/devices/{id}/commands`, `GET /api/commands/{command_id}`, `GET /api/devices/{id}/commands` và job nền quét `TIMEOUT` mỗi 2 giây (đánh dấu sau 10s, không tự gửi lại).
  - Triển khai `GET` / `PUT /api/devices/{id}/config` (publish retained MQTT `fire/{id}/config` và xử lý `config/ack` cập nhật `applied_version`).
- [ ] **Phát hiện thiết bị `OFFLINE` & Cảnh báo lỗi phần cứng:** Hoàn thiện job quét heartbeat quá 90 giây + xử lý LWT, sinh thông báo `DEVICE_OFFLINE_ALARM`, `DEVICE_OFFLINE`, `DEVICE_ONLINE`, `DEVICE_FAULT`.
- [ ] **API Quản trị (`ADMIN`):** Triển khai `GET`/`POST`/`DELETE /api/devices`, `POST /api/devices/{id}/rotate-token` và `GET`/`POST`/`PATCH /api/users` (chặn tự khóa hoặc hạ quyền `ADMIN` hoạt động cuối cùng).
- [ ] **Giao diện Điều khiển & Quản trị trên React PWA:**
  - Cụm nút Bật bơm (chọn `duration_sec` 1–60s), Tắt bơm, Tắt còi tuân thủ nghiêm ngặt **Bảng quy tắc đồng bộ trạng thái bơm (cấm Optimistic UI)**.
  - Trang Cấu hình ngưỡng cảm biến & thời gian bơm (hiển thị trạng thái đồng bộ `version` / `applied_version`), Trang Quản lý thiết bị và Trang Quản lý người dùng dành cho `ADMIN`.
- [ ] **Tiêu chí nghiệm thu GĐ 5:** Giao diện React PWA hiển thị trung thực trạng thái bơm; chặn lệnh bật bơm khi rò gas (`GAS_HAZARD`); báo mất kết nối sau `<= 90s` (`TC-10`, `TC-11`, `TC-12`).

---

## Giai đoạn 6: Tích hợp ESP32-CAM chụp và đồng bộ ảnh sự cố (`P2`)

_Tài liệu cần đọc: `docs/03_FIRMWARE_ESP32_CAM_P2.md`, `docs/05_BACKEND_API_AND_JOBS.md`, `docs/06_FRONTEND_REACT_PWA.md`_

- [ ] **Giao tiếp UART không chặn trên ESP32-DevKit:** Gửi `START:<event_id>` khi vào `ALARM_*` và `STOP` khi sang `COOLDOWN` hoặc lùi từ `ALARM_FIRE` về `WARNING` qua `UART2` (`GPIO17`/`GPIO16`, `115200 8N1`); retry bất đồng bộ 500 ms × 3 lần, nếu lỗi thêm `"CAMERA"` vào `faults` mà không chặn vòng lặp bảo vệ.
- [ ] **Firmware chụp & lưu thẻ SD trên ESP32-CAM:** Cấu hình MicroSD chế độ **1-bit** (`GPIO14`, `GPIO15`, `GPIO2`), giao tiếp UART (`GPIO13` RX, `GPIO4` TX, tránh `GPIO12`), chụp 1 ảnh VGA JPEG/giây lưu `/events/<event_id>/<seq>.jpg` + `index.txt` (giới hạn 60 ảnh hoặc 120s/sự cố; tự dọn sự cố cũ đã đồng bộ khi SD > 85%) và gửi MQTT `status` heartbeat + LWT.
- [ ] **Đồng bộ ảnh HTTP LAN & Endpoint `/device-api`:**
  - Backend: triển khai `POST /device-api/events/{event_id}/images` (xác thực SHA-256 Device Token, chỉ cho phép IP LAN, kiểm tra JPEG `<= 200 KB`, tự sinh đường dẫn tệp chống Path Traversal, trả `200 {"duplicate": true}` nếu trùng), `POST /device-api/events/{event_id}/images/complete` (cập nhật `image_sync_status = 'SYNCED'` và xếp hàng thông báo `INCIDENT_PHOTO`), và `GET /api/media/{media_id}`.
  - ESP32-CAM: tác vụ nền tải ảnh bù theo backoff `2s → 5s → 15s → 60s` (giữ lại thử sau 5s nếu gặp `404 EVENT_NOT_FOUND`), gọi `/complete` khi hoàn tất.
- [ ] **Hiển thị chuỗi ảnh trên React PWA:** Tải và hiển thị bộ sưu tập ảnh hiện trường kèm mốc `captured_at` ngay trong trang `/incidents/{event_id}` (tải qua JWT header) khi chạm từ thông báo đẩy `INCIDENT_PHOTO`.
- [ ] **Tiêu chí nghiệm thu GĐ 6:** Khi có báo động, trang sự cố trên React PWA hiển thị đầy đủ chuỗi ảnh hiện trường và nhận thông báo `INCIDENT_PHOTO` khi đồng bộ xong (kể cả đồng bộ bù sau khi mất mạng).

---

## Danh sách Kiểm thử Nghiệm thu Tổng thể (Mục 15.2)

- [ ] **TC-01:** Báo cháy và bật bơm tự động khi **đã tắt WiFi Router**.
- [ ] **TC-02:** Chống báo động giả khi quét lửa nhanh `1–2 giây`.
- [ ] **TC-03:** Giữ bơm thêm `pump_hold_sec` (10s) → `COOLDOWN` (60s) → `NORMAL` sau khi dập lửa.
- [ ] **TC-04:** Báo động rò rỉ khí gas `ALARM_GAS` — còi/đèn bật, **máy bơm tuyệt đối không bật**.
- [ ] **TC-05:** Chạy/nghỉ tối đa 3 lượt bơm rồi ngắt sang `LOCKOUT` kèm lỗi `PUMP_LIMIT`.
- [ ] **TC-06:** Cháy và kết thúc khi mất WiFi → cấp lại WiFi tự đồng bộ 1 sự cố đóng kèm đủ thông báo FCM không lặp.
- [ ] **TC-07:** Nhấn `RST` khi đang bơm → tắt bơm/còi ngay lập tức, đóng sự cố cũ bằng `DEVICE_REBOOT`.
- [ ] **TC-08:** Cảm biến cao liên tục 3 phút chỉ gửi **đúng 1 FCM**; chạm mở thẳng `/incidents/{event_id}`; đăng xuất ngừng nhận FCM.
- [ ] **TC-09:** Mất Internet (còn LAN) → xem được sự cố trên LAN ngay; có Internet lại FCM tự retry gửi thành công.
- [ ] **TC-10:** Bật bơm thủ công 15s khi `NORMAL` → `PENDING` → `EXECUTED` → `ĐANG BẬT` theo `telemetry` → tự tắt sau 15s.
- [ ] **TC-11:** Lệnh `PUMP_ON` khi `ALARM_GAS` bị từ chối `GAS_HAZARD`; khi rút nguồn ESP32 báo `409` hoặc `TIMEOUT` sau 10s, UI không báo bật giả.
- [ ] **TC-12:** Rút dây analog cảm biến lửa quá 10s → gửi `flame = null`, lỗi `FLAME_SENSOR`, không bật bơm giả, `ADMIN` nhận `DEVICE_FAULT`.
