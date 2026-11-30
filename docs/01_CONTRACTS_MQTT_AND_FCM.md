# 01. GIAO THỨC KẾT NỐI, HỢP ĐỒNG MQTT & QUY TRÌNH THÔNG BÁO FCM
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Mục 4.2, Mục 6.1–6.6, Mục 9; xem tổng quan tại `docs/00_OVERVIEW.md`)*

---

## 4.2. Bảng tổng hợp giao thức giao tiếp

| Kết nối                       | Giao thức                                                                 | Chiều khởi tạo                  | Cơ chế xác thực                                                                        |
| :---------------------------- | :------------------------------------------------------------------------ | :------------------------------ | :------------------------------------------------------------------------------------- |
| `ESP32-DevKit` ↔ `Mosquitto`  | MQTT 3.1.1 (TCP `:1883` trong LAN)                                        | Hai chiều (Publish/Subscribe)   | MQTT `username` (= `device_id`) + mật khẩu (`password_file`) + phân quyền `acl_file`   |
| `ESP32-CAM` → `Mosquitto`     | MQTT 3.1.1 (TCP `:1883` trong LAN)                                        | Thiết bị Publish `status`       | MQTT `username` (= `device_id`) + mật khẩu (`password_file`) + phân quyền `acl_file`   |
| `Backend` ↔ `Mosquitto`       | MQTT 3.1.1 (TCP `:1883` nội bộ)                                           | Hai chiều (Persistent Session)  | Tài khoản `backend` riêng trong `password_file` và `acl_file`                          |
| `ESP32-DevKit` ↔ `ESP32-CAM`  | UART 3.3V (`115200 8N1`)                                                  | Hai chiều (ASCII kết thúc `\n`) | Kết nối dây vật lý trực tiếp giữa hai mạch                                             |
| `ESP32-CAM` → `Backend`       | HTTP/1.1 POST (`:8080` chỉ nội bộ LAN)                                    | Camera gọi lên Backend          | Header `Authorization: Bearer <device_token>` (Backend đối chiếu SHA-256)              |
| `React PWA` ↔ `Backend`       | **HTTPS** REST JSON (qua Tailscale Funnel / Cloudflare Tunnel hoặc Nginx) | Trình duyệt / PWA gọi API       | Header `Authorization: Bearer <jwt>` cấp sau khi đăng nhập                             |
| `Backend` → `FCM HTTP v1 API` | HTTPS POST (`:443` tới `fcm.googleapis.com`)                              | Backend gọi ra Internet         | OAuth 2.0 Access Token tự động sinh bởi Firebase Admin SDK từ tệp Service Account JSON |

---

## 6. Data Flow and Communication (Luồng dữ liệu và giao tiếp — Mục 6.1 đến 6.6)

*(Lưu ý: Mục 6.7 về giao tiếp UART và đồng bộ ảnh ESP32-CAM được tách riêng tại `docs/03_FIRMWARE_ESP32_CAM_P2.md`).*

### 6.1. Định danh và xác thực thiết bị

- **Quy ước định danh:** Mỗi thiết bị có mã duy nhất `device_id` (ví dụ `dk-01` cho ESP32-DevKit, `cam-01` cho ESP32-CAM). Giá trị `device_id` **đồng thời là `username` đăng nhập MQTT** của thiết bị đó.
- **Chống giả mạo qua MQTT ACL:** Cấu hình `acl_file` của Mosquitto dùng biến `%u` (tên tài khoản đăng nhập) để khóa cứng quyền đọc/ghi vào đúng nhánh topic `fire/%u/...`. Khi nhận bản tin, Backend **trích xuất `device_id` trực tiếp từ đường dẫn topic**, không tin tưởng bất kỳ trường định danh nào bên trong JSON payload.
- **Xác thực HTTP cho ESP32-CAM (P2):** Khi quản trị viên tạo thiết bị loại `CAMERA`, Backend sinh ngẫu nhiên một `api_token` dài 32 byte (mã hóa hex 64 ký tự), chỉ trả về **một lần duy nhất** để nạp vào firmware và chỉ lưu bản băm `SHA-256` vào cột `devices.api_token_hash`.

Mẫu cấu hình `acl_file` trên Mosquitto:

```text
# Tài khoản dành riêng cho Backend
user backend
topic read  fire/+/telemetry
topic read  fire/+/event
topic read  fire/+/status
topic read  fire/+/cmd/ack
topic read  fire/+/config/ack
topic write fire/+/cmd
topic write fire/+/config

# Quy tắc chung cho mọi thiết bị (%u = MQTT username = device_id)
pattern write fire/%u/telemetry
pattern write fire/%u/event
pattern write fire/%u/status
pattern write fire/%u/cmd/ack
pattern write fire/%u/config/ack
pattern read  fire/%u/cmd
pattern read  fire/%u/config
```

### 6.2. Danh mục MQTT Topics và cấu hình phiên

| Topic                  | Chiều truyền          | QoS | Retained | Mục đích sử dụng                                                 |
| :--------------------- | :-------------------- | :-: | :------: | :--------------------------------------------------------------- |
| `fire/{id}/telemetry`  | DevKit → Backend      |  0  |  Không   | Gửi giá trị cảm biến và trạng thái ngõ ra hiện tại               |
| `fire/{id}/event`      | DevKit → Backend      |  1  |  Không   | Gửi thông tin sự cố khi mở mới, leo thang, cập nhật hoặc đóng    |
| `fire/{id}/status`     | DevKit, CAM → Backend |  1  |  **Có**  | Bản tin trạng thái kết nối (LWT `offline` và heartbeat định kỳ)  |
| `fire/{id}/cmd`        | Backend → DevKit      |  1  |  Không   | Gửi lệnh điều khiển (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`)     |
| `fire/{id}/cmd/ack`    | DevKit → Backend      |  1  |  Không   | Thiết bị phản hồi kết quả thực thi lệnh điều khiển               |
| `fire/{id}/config`     | Backend → DevKit      |  1  |  **Có**  | Đồng bộ cấu hình ngưỡng và thời gian bơm mới nhất xuống thiết bị |
| `fire/{id}/config/ack` | DevKit → Backend      |  1  |  Không   | Thiết bị xác nhận đã lưu và áp dụng phiên bản cấu hình           |

**Thiết lập kết nối MQTT:**

- **Trên ESP32-DevKit và ESP32-CAM:** Đặt `clean_session = true`, `keepalive = 30s`. Khai báo Last Will and Testament (LWT) trên topic `fire/{id}/status` với payload `{"v": 1, "online": false}` (QoS 1, `retain = true`). Nhờ `clean_session = true`, broker không bao giờ giữ lại lệnh `PUMP_ON` cũ từ lúc thiết bị mất mạng để phát bù ngoài ý muốn khi thiết bị kết nối lại.
- **Trên Backend:** Đặt `clean_session = false` với `client_id = "fire-backend-main"` cố định, kết hợp `persistence true` trên Mosquitto để không mất các bản tin `event` (QoS 1) nếu tiến trình Backend khởi động lại ngắn hạn.
- **Cơ chế kết nối lại (Reconnect Backoff):** Khi đứt mạng WiFi hoặc MQTT, ESP32 thử kết nối lại không chặn (non-blocking) theo chu kỳ tăng dần `1s → 2s → 4s → 8s → ... → tối đa 60s` (cộng nhiễu ngẫu nhiên `0–500 ms`), không bao giờ làm dừng tác vụ đọc cảm biến.

### 6.3. Quy chuẩn Payload JSON thống nhất

Tất cả bản tin MQTT đều dùng định dạng JSON mã hóa UTF-8, luôn có trường phiên bản `"v": 1`. Tên trường được chuẩn hóa thống nhất với CSDL và REST API. Backend kiểm tra kiểu dữ liệu và từ chối bản tin thiếu trường bắt buộc (ghi cảnh báo ra log, không làm sập tiến trình).

#### 1) Bản tin `telemetry` (`fire/{id}/telemetry`)

```json
{
  "v": 1,
  "uptime_ms": 1234567,
  "flame": 120,
  "smoke": 850,
  "gas": 410,
  "system_state": "NORMAL",
  "pump_on": false,
  "alarm_on": false,
  "mq_warmup": false,
  "faults": [],
  "reason": "PERIODIC"
}
```

- **Bắt buộc:** `v` (`1`), `flame` (`0–4095` hoặc `null` nếu cảm biến lỗi), `smoke` (`0–4095` hoặc `null`), `gas` (`0–4095` hoặc `null`), `system_state` (`NORMAL` | `WARNING` | `ALARM_GAS` | `ALARM_FIRE` | `COOLDOWN`), `pump_on` (`boolean`), `alarm_on` (`boolean`), `mq_warmup` (`boolean`), `faults` (mảng chuỗi rỗng hoặc gồm các mã `FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`, `CAMERA`, `PUMP_LIMIT`), `reason` (`PERIODIC` | `STATE_CHANGE` | `OUTPUT_CHANGE`).
- **Không bắt buộc:** `uptime_ms` (số nguyên không âm, phục vụ chẩn đoán).

#### 2) Bản tin `event` (`fire/{id}/event`)

Mỗi bản tin `event` là **ảnh chụp trạng thái tích lũy đầy đủ (self-contained snapshot)** của sự cố tính đến thời điểm phát, giúp Backend xử lý đồng nhất dù nhận trực tiếp từng bước hay nhận bản gộp sau khi mất mạng:

```json
{
  "v": 1,
  "event_id": "7b1f6c9e-3d2a-4c1b-9d8e-5a4f2b1c0e77",
  "rev": 3,
  "incident_type": "FIRE",
  "severity": "ALARM",
  "last_state": "ALARM_FIRE",
  "alarm_seq": 1,
  "peak_flame": 3200,
  "peak_smoke": 2400,
  "peak_gas": 500,
  "pump_activated": true,
  "pump_runtime_sec": 12,
  "started_at": 1764470000,
  "closed_at": null,
  "closed": false,
  "close_reason": null,
  "uptime_ms": 1234567
}
```

- **Bắt buộc:**
  - `v` (`1`), `event_id` (UUID v4 chữ thường do ESP32 sinh khi mở sự cố), `rev` (số nguyên dương tăng tuần tự `1, 2, 3...` mỗi lần sự cố cập nhật).
  - `incident_type` (`FIRE` hoặc `GAS_LEAK`), `severity` (`WARNING` hoặc `ALARM` — mức cao nhất sự cố đã đạt), `last_state` (trạng thái hệ thống tại lúc phát sự kiện).
  - `alarm_seq` (số nguyên `>= 0`: tăng thêm 1 mỗi lần sự cố bước vào trạng thái báo động `ALARM_*` hoặc leo thang từ `ALARM_GAS` lên `ALARM_FIRE`).
  - `peak_flame`, `peak_smoke`, `peak_gas` (giá trị ADC cực đại ghi nhận được trong suốt sự cố; `null` nếu cảm biến đó hỏng hoàn toàn suốt sự cố).
  - `pump_activated` (`boolean`), `pump_runtime_sec` (tổng số giây bơm tự động đã chạy trong sự cố), `closed` (`boolean`).
- **Có thể `null` / Không bắt buộc:**
  - `started_at` (epoch giây UTC; gửi `null` nếu thiết bị chưa đồng bộ được NTP).
  - `closed_at` (epoch giây UTC khi `closed = true`, `null` khi đang mở hoặc khi chưa có NTP).
  - `close_reason` (`null` khi `closed = false`; `RECOVERED` hoặc `DEVICE_REBOOT` khi `closed = true`).
  - `uptime_ms` (không bắt buộc).

#### 3) Bản tin `status` (`fire/{id}/status`, Retained)

- Khi đang hoạt động (gửi ngay lúc kết nối và lặp lại mỗi 30 giây):
  ```json
  { "v": 1, "online": true, "uptime_ms": 987654, "fw": "1.0.0", "rssi": -62 }
  ```
  _(Với ESP32-CAM có thể gửi kèm trường tùy chọn `"sd_ok": true, "pending_images": 0`)._
- Khi mất kết nối đột ngột (do Mosquitto tự phát theo LWT):
  ```json
  { "v": 1, "online": false }
  ```
- **Bắt buộc:** `v` (`1`), `online` (`boolean`). Các trường còn lại là tùy chọn.
- **Lưu ý xử lý cờ `retain` tại Backend:** Khi Backend khởi động lại và subscribe `fire/+/status`, Mosquitto sẽ phát lại bản tin retained cũ. Nếu bản tin có cờ MQTT `retain = true` và `online = true`, Backend **không** cập nhật `last_seen_at = NOW()` (tránh báo `ONLINE` giả cho thiết bị đã tắt nguồn từ trước); chỉ các bản tin trực tiếp (`retain = false`) mới làm mới `last_seen_at` và chuyển thiết bị sang `ONLINE`.

#### 4) Bản tin lệnh `cmd` (`fire/{id}/cmd`) và phản hồi `cmd/ack` (`fire/{id}/cmd/ack`)

```json
{
  "v": 1,
  "command_id": 42,
  "command_type": "PUMP_ON",
  "duration_sec": 20,
  "expires_at": 1764470010
}
```

```json
{
  "v": 1,
  "command_id": 42,
  "result": "EXECUTED",
  "reject_reason": null,
  "pump_on": true,
  "alarm_on": true
}
```

- Trong `cmd`: bắt buộc `v`, `command_id`, `command_type` (`PUMP_ON` | `PUMP_OFF` | `SILENCE_ALARM`), `expires_at` (epoch giây UTC); `duration_sec` bắt buộc khi `command_type = "PUMP_ON"` (`1–60`), các lệnh khác để `null`.
- Trong `cmd/ack`: bắt buộc `v`, `command_id`, `result` (`EXECUTED` | `REJECTED`), `pump_on`, `alarm_on`; `reject_reason` là `null` nếu thành công, hoặc một trong các mã `GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID`.

#### 5) Bản tin cấu hình `config` (`fire/{id}/config`, Retained) và `config/ack`

```json
{
  "v": 1,
  "version": 5,
  "flame_trigger_level": 2500,
  "smoke_threshold": 2000,
  "gas_threshold": 2200,
  "confirm_cycles_n": 5,
  "max_pump_duration_sec": 60,
  "pump_hold_sec": 10
}
```

```json
{ "v": 1, "version": 5, "result": "APPLIED", "reject_reason": null }
```

- Trong `config`: tất cả 8 trường đều bắt buộc. Trong `config/ack`: bắt buộc `v`, `version`, `result` (`APPLIED` | `REJECTED`); `reject_reason` là `null` hoặc `OUT_OF_RANGE`.

### 6.4. Chu kỳ gửi định kỳ và điều kiện gửi khẩn cấp

| Loại dữ liệu           | Điều kiện áp dụng                                                  | Tần suất / Thời điểm gửi                                              |
| :--------------------- | :----------------------------------------------------------------- | :-------------------------------------------------------------------- |
| Đọc và lọc cảm biến    | Luôn chạy nội bộ trên ESP32-DevKit                                 | Chu kỳ cứng **1 giây/lần**                                            |
| `telemetry` định kỳ    | Khi `system_state = NORMAL`                                        | Mỗi **5 giây/lần** (~17.280 bản ghi/ngày)                             |
| `telemetry` tăng cường | Khi đang có sự cố (`WARNING`, `ALARM_*`, `COOLDOWN`)               | Mỗi **1 giây/lần** để React PWA bám sát diễn biến                     |
| `telemetry` tức thời   | Ngay khi `system_state`, `pump_on` hoặc `alarm_on` vừa đổi giá trị | **Gửi ngay lập tức** (`reason` = `STATE_CHANGE` hoặc `OUTPUT_CHANGE`) |
| `event` khẩn cấp       | Mở sự cố, leo thang mức độ, tái phát báo động, hoặc đóng sự cố     | **Gửi ngay lập tức** (QoS 1)                                          |
| `status` heartbeat     | Mọi thiết bị khi đang kết nối MQTT                                 | Ngay lúc kết nối và định kỳ mỗi **30 giây/lần**                       |

### 6.5. Cơ chế xác định thời gian (Timestamp)

- **Với `telemetry`:** Không gửi timestamp từ ESP32. Backend lấy **thời điểm máy chủ nhận bản tin** làm `recorded_at` (do `telemetry` chỉ gửi trực tiếp khi có mạng, độ lệch chỉ vài chục mili-giây, tránh hoàn toàn lỗi lệch giờ trên biểu đồ).
- **Với `event` và ảnh sự cố:** Cần thời điểm xảy ra thực tế vì có thể gửi bù sau khi mất mạng:
  - Khi có mạng, ESP32 đồng bộ giờ UTC qua NTP. Sau khi đã đồng bộ một lần, bộ đếm thời gian nội bộ (RTC phần mềm của ESP32) vẫn duy trì giờ chính xác kể cả khi rớt WiFi.
  - Thiết bị coi đồng hồ là hợp lệ nếu `epoch > 1700000000`. Nếu thiết bị vừa khởi động lại trong mạng cô lập chưa có NTP, thiết bị gửi `started_at = null` (hoặc `X-Captured-At` rỗng); Backend tự gán thời điểm máy chủ nhận được và bật cờ `is_time_estimated = TRUE`. Nếu thiết bị gửi timestamp lệch về tương lai quá 5 phút so với giờ máy chủ, Backend cũng thay bằng giờ máy chủ và bật `is_time_estimated = TRUE`.

### 6.6. Xử lý mất kết nối, gửi lại và chống trùng lặp (Idempotency)

| Luồng dữ liệu       | Cơ chế gửi lại khi lỗi/mất mạng                                                                                                                                                                                                                                       | Cơ chế chống ghi nhận trùng lặp                                                                                                                                                                          |
| :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`telemetry`**     | QoS 0, **không lưu đệm, không gửi lại** để tiết kiệm RAM/Flash cho ESP32                                                                                                                                                                                              | Không yêu cầu (mất vài mẫu khi rớt mạng chỉ tạo khoảng trống nhỏ trên đồ thị)                                                                                                                            |
| **`event`**         | QoS 1 + **Hàng đợi vòng 10 ô trong NVS**. Nếu cùng một `event_id` có cập nhật mới khi đang offline, ESP32 **ghi đè bản chụp mới nhất vào đúng ô của `event_id` đó** (coalescing), nên 10 ô lưu được trọn vẹn 10 sự cố độc lập. Chỉ xóa khỏi NVS sau khi nhận `PUBACK` | Backend kiểm tra khóa chính `event_id` và số thứ tự `rev`: **chỉ cập nhật khi `incoming.rev > db.rev`** (nếu bản tin mới mở thì tạo dòng mới; nếu `rev <= db.rev` thì bỏ qua an toàn)                    |
| **`cmd`**           | Backend chỉ cho phép gửi khi thiết bị `ONLINE`, tối đa 1 lệnh `PENDING`/thiết bị, **không tự động gửi lại** khi `TIMEOUT`                                                                                                                                             | ESP32 lưu vòng **8 `command_id` vừa xử lý gần nhất** trong RAM; nếu nhận lại đúng `command_id` đã chạy (do MQTT QoS 1 phát lại), ESP32 chỉ gửi lại bản tin `cmd/ack` cũ, **không kích hoạt lại máy bơm** |
| **`config`**        | Broker lưu bản tin `retain = true` nên thiết bị tự nhận khi kết nối lại                                                                                                                                                                                               | ESP32 so sánh `version`: nếu `version == applied_version` thì chỉ gửi lại `config/ack` (`APPLIED`) mà không ghi lại Flash NVS; nếu `version < applied_version` thì bỏ qua                                |
| **Upload ảnh (P2)** | Lưu file JPEG và danh sách trạng thái trong thẻ SD; thử lại HTTP POST theo backoff `2s → 5s → 15s → 60s`                                                                                                                                                              | Ràng buộc `UNIQUE (event_id, sequence_no)` trong CSDL; nếu gửi trùng ảnh đã lưu, Backend trả `200 OK {"duplicate": true}` để camera đánh dấu đã gửi                                                      |

---

## 9. FCM Notification Workflow (Quy trình thông báo Firebase Cloud Messaging)

### 9.1. Vai trò và nguyên tắc cô lập lỗi

- **Firebase Cloud Messaging (FCM HTTP v1 API)** đóng vai trò **kênh đẩy thông báo một chiều** từ Backend tới Service Worker (`firebase-messaging-sw.js`) của ứng dụng **React PWA** trên trình duyệt và điện thoại.
- Khi người dùng chạm vào thông báo đẩy trên điện thoại/máy tính, Service Worker điều hướng mở thẳng trang chi tiết sự cố (`/incidents/{event_id}`) bên trong React PWA để người dùng xem diễn biến và gửi lệnh điều khiển trực tiếp qua REST API của Backend.
- **Không dùng Firebase Realtime Database hay Firestore** làm kênh truyền lệnh điều khiển; nguồn dữ liệu chuẩn duy nhất là PostgreSQL.
- Tiến trình đẩy FCM tách rời hoàn toàn khỏi luồng xử lý MQTT nhờ mô hình bảng hộp thư đi (`notifications` outbox). Dù FCM API gặp sự cố, mất kết nối Internet hay cấu hình Service Account lỗi, luồng phát hiện/chữa cháy trên ESP32 và luồng ghi nhận sự cố/hiển thị trực tiếp trên React PWA (qua mạng nội bộ) **không bị gián đoạn hay chậm trễ**.

### 9.2. Thời điểm phát sinh thông báo và khóa chống gửi lặp (`dedupe_key`)

Thông báo **chỉ được tạo khi có sự kiện chuyển trạng thái ý nghĩa**, **không bao giờ tạo theo bản tin `telemetry` định kỳ**. Do đó, khi cảm biến duy trì giá trị vượt ngưỡng kéo dài trong cùng một đợt báo động (`alarm_seq` không đổi), hệ thống **chỉ đẩy đúng một thông báo duy nhất**.

| Loại thông báo (`kind`) | Điều kiện kích hoạt tại Backend                                              | Đối tượng nhận                                                   | Khóa chống lặp (`dedupe_key`)                  |
| :---------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------- | :--------------------------------------------- |
| `INCIDENT_WARNING`      | Sự cố mới mở ở mức `severity = WARNING` (chưa lên `ALARM`)                   | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:WARNING`                           |
| `INCIDENT_ALARM_FIRE`   | Sự cố có `incident_type = FIRE` và `incoming.alarm_seq > db.alarm_count`     | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:ALARM_FIRE:{alarm_seq}`            |
| `INCIDENT_ALARM_GAS`    | Sự cố có `incident_type = GAS_LEAK` và `incoming.alarm_seq > db.alarm_count` | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:ALARM_GAS:{alarm_seq}`             |
| `INCIDENT_CLOSED`       | Sự cố chuyển từ `OPEN` sang `CLOSED`                                         | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:CLOSED`                            |
| `INCIDENT_PHOTO`        | (P2) Sự cố đạt `image_sync_status = SYNCED` và có ít nhất 1 ảnh              | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:PHOTO`                             |
| `DEVICE_OFFLINE_ALARM`  | Thiết bị chuyển sang `OFFLINE` trong lúc đang có sự cố `OPEN` ở mức `ALARM`  | Tất cả tài khoản `is_active` có ít nhất 1 `fcm_tokens` hoạt động | `{event_id}:OFFLINE:{offline_epoch}`           |
| `DEVICE_OFFLINE`        | Thiết bị chuyển sang `OFFLINE` khi đang bình thường                          | Tài khoản `ADMIN` đang `is_active` có `fcm_tokens` hoạt động     | `{device_id}:OFFLINE:{offline_epoch}`          |
| `DEVICE_ONLINE`         | Thiết bị kết nối `ONLINE` trở lại sau khi đã từng `OFFLINE`                  | Tài khoản `ADMIN` đang `is_active` có `fcm_tokens` hoạt động     | `{device_id}:ONLINE:{offline_epoch}`           |
| `DEVICE_FAULT`          | Mảng `faults` của thiết bị xuất hiện mã lỗi mới chưa có trước đó             | Tài khoản `ADMIN` đang `is_active` có `fcm_tokens` hoạt động     | `{device_id}:FAULT:{fault_code}:{fault_epoch}` |

> **Xử lý trường hợp đồng bộ bù sau khi mất mạng:** Nếu một đám cháy xảy ra và kết thúc hoàn toàn trong lúc đứt WiFi, khi có mạng lại ESP32 gửi bản chụp sự cố có `alarm_seq = 1, closed = true`. Backend thấy `alarm_seq (1) > db.alarm_count (0)` và `closed = true` nên tự động xếp hàng lần lượt cả thông báo báo cháy (ghi rõ thời điểm gốc `started_at`) lẫn thông báo kết thúc (`closed_at`), đảm bảo người dùng vẫn nhận đủ lịch sử sự cố vừa diễn ra.

### 9.3. Cơ chế hộp thư đi (DB Outbox), gửi đa thiết bị và xử lý lỗi FCM

1. **Ghi nhận nguyên tử (Atomic Insert):** Trong cùng giao dịch SQL cập nhật bảng `incidents` (hoặc `devices`), Backend thực hiện `INSERT INTO notifications ... ON CONFLICT (user_id, dedupe_key) DO NOTHING` cho từng người nhận thỏa điều kiện. Nhờ ràng buộc duy nhất `(user_id, dedupe_key)`, mọi bản tin MQTT gửi lặp đều không thể sinh thêm thông báo trùng.
2. **Cấu trúc bản tin đẩy FCM HTTP v1 và xử lý `INCIDENT_PHOTO` (P2):**
   - Nội dung thông báo luôn kèm **khu vực (`zone_code`)**, **thời điểm gốc (`started_at`)**, giá trị đỉnh cảm biến, trạng thái máy bơm và trường điều hướng `data.url = "/incidents/{event_id}"` (hoặc `"/devices"` với cảnh báo thiết bị).
   - **Lưu ý riêng cho `INCIDENT_PHOTO` (P2):** Backend gửi thông báo kèm `data.url = "/incidents/{event_id}"` để khi người dùng chạm vào thông báo, React PWA mở thẳng trang chi tiết sự cố và tải chuỗi ảnh qua phiên đăng nhập sẵn có. _(Vì endpoint `/api/media/{media_id}` yêu cầu JWT trong header nên không gắn trực tiếp đường dẫn cần JWT vào trường `notification.image` của FCM, trừ khi mở rộng cơ chế signed URL ngắn hạn ở mức P3)._
3. **Quy tắc gửi tới nhiều thiết bị của cùng một người dùng (`Multi-device Fan-out`):**
   Một tài khoản `user_id` có thể đăng nhập trên nhiều trình duyệt/điện thoại khác nhau (lưu tại bảng `fcm_tokens`). Định kỳ mỗi **2 giây**, job nền lấy tối đa 10 bản ghi `notifications` có `status = 'PENDING'` và `next_attempt_at <= NOW()` (ưu tiên `INCIDENT_ALARM_*` lên đầu). Với mỗi bản ghi của `user_id`, Backend truy vấn tất cả `fcm_tokens` đang có `is_active = TRUE` của người dùng đó và gọi FCM HTTP v1 API qua Firebase Admin SDK:

| Kết quả gọi FCM HTTP v1 API                                                                                                                                           | Cách xử lý trên `fcm_tokens` và `notifications`                                                                                                                                                                                                                                  |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Có ít nhất 1 token nhận thành công (`200 OK`)**                                                                                                                     | Đánh dấu bản ghi `notifications.status = 'SENT'`, `sent_at = NOW()` (người dùng đã nhận được cảnh báo trên ít nhất một thiết bị)                                                                                                                                                 |
| **Token trả về lỗi đăng ký vĩnh viễn** (`404 UNREGISTERED`, `registration-token-not-registered`, hoặc `400 INVALID_ARGUMENT`)                                         | Tự động cập nhật ngay `fcm_tokens.is_active = FALSE` cho token đó để dọn dẹp token chết, không bao giờ gửi lại vào token này nữa. Nếu sau khi lọc mà người dùng **không còn token hợp lệ nào** (và chưa có token nào gửi thành công), đánh dấu `notifications.status = 'FAILED'` |
| **Lỗi tạm thời trên các token còn lại** (mất Internet, DNS, timeout, HTTP `5xx` `UNAVAILABLE`/`INTERNAL`, hoặc `429 QUOTA_EXCEEDED`) khi chưa có token nào thành công | Tăng `attempts = attempts + 1`. Nếu `attempts < 5`, giữ `status = 'PENDING'` và lùi `next_attempt_at` theo lịch backoff **5s → 15s → 60s → 5 phút → 15 phút**. Nếu hết 5 lần vẫn thất bại, chuyển sang `status = 'FAILED'` kèm `last_error`                                      |
| **Lỗi xác thực máy chủ** (`401 UNAUTHENTICATED` / `403 PERMISSION_DENIED` do sai tệp Service Account JSON hoặc chưa bật FCM API)                                      | Đánh dấu `notifications.status = 'FAILED'` ngay lập tức kèm `last_error` và ghi cảnh báo mức `ERROR` ra log hệ thống để `ADMIN` kiểm tra cấu hình                                                                                                                                |

```mermaid
sequenceDiagram
    autonumber
    participant M as Mosquitto
    participant B as Backend (MQTT Handler)
    participant DB as PostgreSQL
    participant J as Background Sender (2s)
    participant FCM as FCM HTTP v1 API
    participant SW as React PWA (Service Worker)

    M->>B: Nhận event (event_id, rev, alarm_seq)
    B->>DB: BEGIN: Upsert incidents + INSERT notifications (ON CONFLICT DO NOTHING) + COMMIT
    Note over B: Luồng MQTT hoàn tất ngay (< 20ms), tách rời hoàn toàn khỏi mạng Internet
    loop Định kỳ mỗi 2 giây
        J->>DB: Lấy notifications PENDING đến hạn + danh sách fcm_tokens (is_active=TRUE)
        J->>FCM: Gọi FCM HTTP v1 (OAuth 2.0 Service Account) cho các token của user_id
        alt Có ít nhất 1 token thành công (200 OK)
            FCM->>SW: Đẩy Web Push (title, body, data.url="/incidents/{event_id}")
            Note over SW: Hiển thị thông báo hệ thống, chạm vào mở thẳng trang sự cố trên PWA
            opt Có token phụ bị 404 UNREGISTERED
                J->>DB: UPDATE fcm_tokens SET is_active=FALSE cho token hết hạn
            end
            J->>DB: UPDATE notifications SET status='SENT', sent_at=NOW()
        else Tất cả token đều lỗi vĩnh viễn (404 UNREGISTERED / 400)
            J->>DB: UPDATE fcm_tokens SET is_active=FALSE & notifications SET status='FAILED'
        else Lỗi tạm thời (Mất Internet / Timeout / 5xx / 429)
            J->>DB: UPDATE notifications SET attempts=attempts+1, next_attempt_at=NOW()+backoff
        else Lỗi cấu hình Service Account (401 / 403)
            J->>DB: UPDATE notifications SET status='FAILED', last_error='FCM_AUTH_ERROR'
        end
    end
```
