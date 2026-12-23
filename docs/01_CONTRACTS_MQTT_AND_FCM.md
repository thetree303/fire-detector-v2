# 01. GIAO THỨC KẾT NỐI, HỢP ĐỒNG MQTT & LUỒNG THÔNG BÁO FCM

_(Đặc tả hợp đồng MQTT & FCM tinh gọn — xem tổng quan hệ thống tại `docs/00_OVERVIEW.md`)_

---

## 1. Ma trận giao thức truyền thông

| Kết nối | Giao thức | Chiều truyền | Cơ chế xác thực |
| :--- | :--- | :--- | :--- |
| `ESP32-DevKit` ↔ `Mosquitto` | MQTTS 3.1.1 / TLS 1.2 + mTLS (TCP `:8883` LAN) | Hai chiều (Pub/Sub) | Chứng thư X.509 Client (`CN` = `device_id`, ví dụ `dk-01`) + `use_identity_as_username` + `acl_file` |
| `Backend` ↔ `Mosquitto` | MQTT 3.1.1 (TCP `127.0.0.1:1883` hoặc mạng Docker nội bộ `mosquitto:1883`) | Hai chiều | Tài khoản `backend` riêng trong `password_file` và `acl_file` của Mosquitto (chỉ mở nội bộ) |
| `React PWA` ↔ `Backend` | HTTP/HTTPS REST JSON (Nginx proxy `/api/*` hoặc Tunnel) | Client → Server | `Authorization: Bearer <jwt>` + Rotating `HttpOnly` Refresh Cookie |
| `Backend` → `FCM HTTP v1 API` | HTTPS (`fcm.googleapis.com:443`) | Backend → Cloud | Firebase Admin SDK (Service Account JSON) |

### Quy tắc phân quyền Mosquitto `acl_file`

Mỗi thiết bị phải có `device_id` trùng khớp tuyệt đối với MQTT `username` (lấy từ trường `CN` của chứng thư X.509). Backend **LUÔN** trích xuất `device_id` từ đường dẫn MQTT topic (`fire/{device_id}/...`), tuyệt đối không tin vào trường định danh nằm trong payload.

```text
user backend
topic read  fire/+/telemetry
topic read  fire/+/event
topic read  fire/+/status
topic read  fire/+/cmd/ack
topic write fire/+/cmd
topic write fire/+/config

pattern write fire/%u/telemetry
pattern write fire/%u/event
pattern write fire/%u/status
pattern write fire/%u/cmd/ack
pattern read  fire/%u/cmd
pattern read  fire/%u/config
```

---

## 2. Danh sách MQTT Topic & Quy tắc phiên làm việc

| Topic | Chiều truyền | QoS | Retained | Mục đích |
| :--- | :--- | :-: | :------: | :--- |
| `fire/{id}/telemetry` | DevKit → Backend | 0 | Không | Dữ liệu cảm biến và trạng thái cơ cấu chấp hành định kỳ / tức thì |
| `fire/{id}/event` | DevKit → Backend | 1 | Không | Thông báo tức thì mỗi khi `system_state` chuyển trạng thái |
| `fire/{id}/status` | DevKit → Backend | 1 | **Có** | Trạng thái kết nối (`online: true` heartbeat & LWT `online: false`) |
| `fire/{id}/cmd` | Backend → DevKit | 1 | Không | Lệnh điều khiển từ xa (`PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM`) |
| `fire/{id}/cmd/ack` | DevKit → Backend | 1 | Không | Kết quả thực thi hoặc từ chối lệnh điều khiển từ xa |
| `fire/{id}/config` | Backend → DevKit | 1 | **Có** | Đồng bộ ngưỡng cảm biến & thời gian bơm xuống ESP32 |

- **Phiên MQTT trên ESP32:** Kết nối với `clean_session = true`, `keepalive = 30s`, và LWT trên `fire/{id}/status` với payload `{"v":1,"online":false}` (`QoS 1`, `retain = true`). Kết nối lại không chặn (non-blocking) mỗi 5 giây khi mất Wi-Fi/MQTT để vòng lặp an toàn 1 giây không bao giờ bị treo.
- **Quy tắc xử lý bản tin `status` Retained trên Backend:** Khi Backend khởi động lại, Mosquitto sẽ phát lại các bản tin `fire/+/status` có cờ `packet.retain == true`. Backend **KHÔNG ĐƯỢC** cập nhật `last_seen_at` khi `retain == true && online == true` (chỉ bản tin trực tiếp mới làm mới `last_seen_at`).

---

## 3. Cấu trúc JSON chuẩn (`v: 1`)

### 3.1. `telemetry` (`fire/{id}/telemetry`)

Gửi mỗi **5 giây** ở trạng thái `NORMAL`, mỗi **1 giây** khi ở `WARNING` / `ALARM_*`, và gửi **ngay lập tức** mỗi khi `system_state`, `pump_on`, hoặc `alarm_on` thay đổi:

```json
{
  "v": 1,
  "flame": 120,
  "gas": 390,
  "temperature": 28.5,
  "humidity": 65.0,
  "system_state": "NORMAL",
  "pump_on": false,
  "alarm_on": false,
  "mq_warmup": false,
  "pump_limit": false,
  "manual_alarm": false
}
```

- `flame`, `gas`: số nguyên `0..4095` (giá trị càng cao = mức độ nguy hiểm càng lớn).
- `temperature` (°C) và `humidity` (%RH): số thực tùy chọn từ `DHT11` (`null` nếu đọc lỗi; chỉ để theo dõi môi trường — không kích hoạt báo động).
- `system_state`: `"NORMAL"` | `"WARNING"` | `"ALARM_GAS"` | `"ALARM_FIRE"`.
- `pump_on`, `alarm_on`, `mq_warmup`, `pump_limit`, `manual_alarm`: giá trị boolean (`pump_limit = true` khi bơm tự động đã chạm ngưỡng bảo vệ `max_pump_duration_sec` trong sự cố hiện tại; `manual_alarm = true` khi đang chốt báo cháy thủ công qua nút cứng `GPIO14`).

### 3.2. `event` (`fire/{id}/event`, QoS 1)

Gửi ngay lập tức mỗi khi `system_state` chuyển đổi (ví dụ `NORMAL` → `ALARM_FIRE`, `WARNING` → `ALARM_GAS`, `ALARM_FIRE` → `NORMAL`):

```json
{
  "v": 1,
  "system_state": "ALARM_FIRE",
  "flame": 3200,
  "gas": 480,
  "pump_on": true,
  "trigger_source": "SENSOR"
}
```

- `trigger_source` (tùy chọn, mặc định `"SENSOR"`): `"SENSOR"` | `"MANUAL_BUTTON"` (khi kích hoạt hoặc hủy chốt bằng nút cứng `GPIO14` giữ 5 giây).

- **Quy tắc quản lý sự cố (`incidents`) trên Backend khi nhận `event`:**
  - Khi `system_state` chuyển vào `WARNING`, `ALARM_GAS`, hoặc `ALARM_FIRE` và thiết bị chưa có sự cố `OPEN`: Backend tạo mới 1 bản ghi `OPEN` trong `incidents` (`started_at = NOW()`, `incident_type = 'GAS_LEAK'` nếu là `ALARM_GAS` hoặc `WARNING`, ngược lại `'FIRE'`; `severity = 'WARNING'` hoặc `'ALARM'`).
  - Khi sự cố đang `OPEN` leo thang (`WARNING` → `ALARM_*` hoặc `ALARM_GAS` → `ALARM_FIRE`): Backend nâng `severity = 'ALARM'` (và nâng `incident_type` thành `'FIRE'` nếu là `ALARM_FIRE`, tuyệt đối không hạ cấp từ `'FIRE'` xuống `'GAS_LEAK'`).
  - Trong thời gian sự cố đang `OPEN`, Backend liên tục cập nhật `peak_flame`, `peak_gas`, và `pump_activated` từ các bản tin `event` và `telemetry` đến.
  - Khi `system_state` trở về `"NORMAL"`: Backend đóng sự cố `OPEN` (`status = 'CLOSED'`, `closed_at = NOW()`).

### 3.3. `status` (`fire/{id}/status`, Retained)

- Bản tin sống (khi vừa kết nối + mỗi 30s): `{"v":1,"online":true,"fw":"1.0.0","rssi":-60}`
- Bản tin LWT do Broker phát khi thiết bị mất kết nối đột ngột: `{"v":1,"online":false}`

### 3.4. `cmd` (`fire/{id}/cmd`) & `cmd/ack` (`fire/{id}/cmd/ack`)

Lệnh do Backend gửi xuống thiết bị:

```json
{
  "v": 1,
  "command_id": 42,
  "command_type": "PUMP_ON",
  "duration_sec": 15
}
```

- `command_type`: `"PUMP_ON"` | `"PUMP_OFF"` | `"SILENCE_ALARM"`. (`duration_sec` nhận giá trị `1..60` khi là `PUMP_ON`, bỏ qua hoặc `0` với các lệnh khác.)

Phản hồi xác nhận do ESP32 gửi ngay lập tức:

```json
{
  "v": 1,
  "command_id": 42,
  "result": "EXECUTED",
  "reject_reason": null,
  "pump_on": true,
  "alarm_on": false
}
```

- `result`: `"EXECUTED"` | `"REJECTED"`.
- `reject_reason`: `null` khi `EXECUTED`; `"GAS_HAZARD"` | `"PUMP_LIMIT"` | `"NOT_IN_ALARM"` | `"INVALID"` khi `REJECTED`.

### 3.5. `config` (`fire/{id}/config`, Retained)

Được Backend phát dạng bản tin retained mỗi khi `ADMIN` cập nhật ngưỡng/thời gian bơm; ESP32 kiểm tra biên an toàn, áp dụng ngay lập tức và lưu vào `Preferences` (NVS):

```json
{
  "v": 1,
  "flame_trigger_level": 2500,
  "gas_threshold": 2200,
  "confirm_cycles_n": 5,
  "max_pump_duration_sec": 60,
  "pump_hold_sec": 5
}
```

---

## 4. Luồng gửi thông báo đẩy FCM HTTP v1 trực tiếp

Thay vì xây dựng hàng đợi outbox phức tạp trong CSDL, Backend gửi thông báo đẩy Web Push **trực tiếp và bất đồng bộ** qua `firebase-admin` (`messaging().sendEachForMulticast()`) đúng tại các điểm chuyển trạng thái quan trọng:

| Loại thông báo (`kind`) | Điều kiện kích hoạt trên Backend | Người nhận | Đường dẫn khi chạm (`data.url`) |
| :--- | :--- | :--- | :--- |
| `INCIDENT_WARNING` | Mở sự cố mới ở mức `severity = 'WARNING'` | Toàn bộ FCM token đang hoạt động | `/incidents/{incident_id}` |
| `INCIDENT_ALARM_FIRE` | Sự cố bước vào `ALARM_FIRE` (chỉ gửi 1 lần cho mỗi sự cố cháy) | Toàn bộ FCM token đang hoạt động | `/incidents/{incident_id}` |
| `INCIDENT_ALARM_GAS` | Sự cố bước vào `ALARM_GAS` (chỉ gửi 1 lần cho mỗi sự cố gas) | Toàn bộ FCM token đang hoạt động | `/incidents/{incident_id}` |
| `INCIDENT_CLOSED` | Sự cố đang mở chuyển sang `CLOSED` | Toàn bộ FCM token đang hoạt động | `/incidents/{incident_id}` |
| `DEVICE_OFFLINE` | Thiết bị chuyển từ `ONLINE` sang `OFFLINE` | Các FCM token của `ADMIN` | `/devices` |

- **Chống gửi lặp (No-Spam):** Thông báo đẩy **chỉ gửi khi chuyển trạng thái** (tuyệt đối không gửi theo chu kỳ `telemetry` 1s/5s), đảm bảo mỗi đợt cháy chỉ phát đúng **1 thông báo báo động**.
- **Tự động dọn token chết:** Nếu FCM trả về lỗi `messaging/registration-token-not-registered` hoặc `messaging/invalid-argument`, Backend lập tức đặt `fcm_tokens.is_active = FALSE` cho token đó. Mọi lỗi mạng/FCM đều được bắt và ghi log mà không làm gián đoạn luồng tiếp nhận MQTT.

### 4.1. Sơ đồ tuần tự: Luồng phát hiện cháy/gas, dập lửa cục bộ & Cảnh báo FCM (End-to-End)

```mermaid
sequenceDiagram
    autonumber
    participant ESP as ESP32-DevKit (Edge)
    participant MQ as Mosquitto (MQTTS :8883)
    participant BE as NestJS Backend
    participant DB as PostgreSQL
    participant FCM as FCM HTTP v1
    participant PWA as React PWA (User)

    Note over ESP: Cảm biến lửa >= ngưỡng đủ 5s liên tiếp
    ESP->>ESP: Chuyển ALARM_FIRE, bật Còi + LED + PUMP_AUTO (cục bộ)

    ESP->>MQ: PUBLISH fire/dk-01/event (QoS 1, ALARM_FIRE)
    ESP->>MQ: PUBLISH fire/dk-01/telemetry (QoS 0, pump_on: true)
    MQ->>BE: Chuyển tiếp event & telemetry

    BE->>DB: INSERT incidents (OPEN, FIRE, ALARM) / UPDATE peak
    BE->>DB: INSERT sensor_readings (recorded_at = NOW())
    BE->>DB: SELECT fcm_tokens WHERE is_active = TRUE
    BE->>FCM: sendEachForMulticast (data.url = /incidents/{id})
    FCM-->>PWA: Web Push Notification (Background / Foreground)

    PWA->>BE: GET /api/status (poll 3s) hoặc mở /incidents/{id}
    BE-->>PWA: Trả open_incidents + latest_reading (pump_on: true)

    Note over ESP: Lửa tắt < 0.9x ngưỡng (5s) + hết pump_hold_sec (5s)
    ESP->>ESP: Tắt bơm/còi/LED, chuyển về NORMAL
    ESP->>MQ: PUBLISH fire/dk-01/event (QoS 1, NORMAL)
    MQ->>BE: Chuyển tiếp event NORMAL
    BE->>DB: UPDATE incidents SET status = CLOSED, closed_at = NOW()
    BE->>FCM: Gửi thông báo INCIDENT_CLOSED
```
