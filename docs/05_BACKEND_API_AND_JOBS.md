# 05. BACKEND REST API, ĐIỀU KHIỂN TỪ XA & TÁC VỤ ĐỊNH KỲ

_(Đặc tả NestJS Monolith tinh gọn — xem hợp đồng MQTT/FCM tại `docs/01_CONTRACTS_MQTT_AND_FCM.md` và lược đồ CSDL tại `docs/04_DATABASE_SCHEMA.md`)_

---

## 1. Vòng đời lệnh điều khiển từ xa (`No Optimistic UI`)

Mọi thao tác điều khiển cơ cấu chấp hành từ React PWA đều được theo dõi chặt chẽ trong bảng `device_commands`:

1. `POST /api/devices/{id}/commands` kiểm tra thiết bị đang `ONLINE` và không có lệnh `PENDING` nào khác (nếu vi phạm trả về `409 Conflict`).
2. Lưu một bản ghi mới với trạng thái `PENDING`, phát bản tin `fire/{id}/cmd` (QoS 1) qua Mosquitto, và trả về `202 Accepted {command_id, status: "PENDING"}`.
3. Khi ESP32 phản hồi trên `fire/{id}/cmd/ack`, Backend cập nhật bản ghi sang `EXECUTED` hoặc `REJECTED` (kèm `reject_reason`: `GAS_HAZARD`, `PUMP_LIMIT`, `NOT_IN_ALARM`, `INVALID`) và ghi `acked_at = NOW()`.
4. Nếu quá **10 giây** không nhận được `cmd/ack`, bộ đếm định kỳ trên Backend đánh dấu bản ghi là `TIMEOUT` (tuyệt đối không tự gửi lại lệnh).

---

## 2. Danh sách điểm cuối REST API

Tất cả route `/api/*` đều trả JSON (khi lỗi luôn chuẩn hóa về dạng `{"error": {"code": "...", "message": "..."}}`) và yêu cầu `Authorization: Bearer <jwt>` trừ `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, và `/api/health`.  
Bộ sưu tập kiểm thử Postman đầy đủ nằm tại `docs/postman/fire-detector-v2.postman_collection.json`.

### 2.1. Xác thực, FCM Token & Quản lý Người dùng

| Phương thức | Đường dẫn | Quyền truy cập | Mục đích & Hợp đồng |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Công khai | Body `{"username", "password"}` → `200 {"token", "user": {...}}` (access token 15 phút lưu RAM) + cookie `HttpOnly; SameSite=Lax` `fd_refresh_token` (7 ngày) (giới hạn `5 req/phút`) |
| `POST` | `/api/auth/refresh` | Công khai (Cookie) | Đọc cookie `fd_refresh_token`, xoay vòng token trong DB (có phát hiện tái sử dụng), trả access token 15 phút mới + cookie mới (giới hạn `20 req/phút`) |
| `POST` | `/api/auth/logout` | Công khai (Cookie) | Thu hồi `fd_refresh_token` hiện tại trong DB và xóa cookie (`204 No Content`) |
| `GET` | `/api/auth/me` | Đã đăng nhập | Trả thông tin hồ sơ người dùng hiện tại |
| `PATCH` | `/api/auth/me` | Đã đăng nhập | Body `{"username", "full_name"}` → Cập nhật tên đăng nhập và/hoặc tên hiển thị của chính người dùng |
| `POST` | `/api/auth/change-password` | Đã đăng nhập | Body `{"current_password", "new_password"}` → `200 {"ok": true}`; thu hồi toàn bộ refresh token khác và xoay vòng cookie hiện tại (giới hạn `5 req/phút`) |
| `POST` | `/api/fcm-tokens` | Đã đăng nhập | Body `{"token", "device_label"}` → Thêm mới hoặc cập nhật token cho `user_id` hiện tại, đặt `is_active = true` |
| `DELETE` | `/api/fcm-tokens` | Đã đăng nhập | Body `{"token"}` → Đặt `is_active = false` khi đăng xuất để trình duyệt/điện thoại ngừng nhận push (`204 No Content`) |
| `GET` | `/api/users` | `ADMIN` | Danh sách người dùng có phân trang (`search`, `role`, `is_active`, `page`, `page_size`) |
| `POST` | `/api/users` | `ADMIN` | Tạo tài khoản người dùng `{"username", "password", "full_name", "role"}` (`201 Created`) |
| `PATCH` | `/api/users/{user_id}` | `ADMIN` | Chỉ cập nhật `role` hoặc `is_active` (không sửa tên/mật khẩu người khác; chặn khóa `ADMIN` đang hoạt động cuối cùng) |

### 2.2. Trạng thái trực tiếp, Biểu đồ Telemetry & Sự cố

| Phương thức | Đường dẫn | Quyền truy cập | Mục đích & Hợp đồng |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/status` | Đã đăng nhập | PWA poll mỗi 3s: trả `devices` (kèm `latest_reading` + cờ `stale: status=='OFFLINE' \|\| age>15s`) và `open_incidents` |
| `GET` | `/api/devices/{id}/readings` | Đã đăng nhập | Query `limit` (mặc định `120`, tối đa `500`) hoặc `from`/`to` → chuỗi điểm dữ liệu vẽ biểu đồ cảm biến |
| `GET` | `/api/incidents` | Đã đăng nhập | Danh sách sự cố có lọc & phân trang (`device_id`, `status`, `incident_type`, `page`, `page_size`) |
| `GET` | `/api/incidents/{incident_id}` | Đã đăng nhập | Chi tiết sự cố + danh sách `commands` liên quan |
| `GET` | `/api/health` | Công khai | Trả `200 {"db": "ok", "mqtt": "ok"}` (hoặc `503` nếu mất kết nối DB/MQTT) |

### 2.3. Lệnh điều khiển, Cấu hình ngưỡng & Quản lý Thiết bị

| Phương thức | Đường dẫn | Quyền truy cập | Mục đích & Hợp đồng |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/devices/{id}/commands` | Đã đăng nhập | Body `{"command_type": "PUMP_ON", "duration_sec": 15}` (hoặc `PUMP_OFF` / `SILENCE_ALARM`) → `202` hoặc `409` (giới hạn `20 req/phút`) |
| `GET` | `/api/commands` | Đã đăng nhập | Nhật ký lệnh điều khiển có lọc & phân trang (`device_id`, `command_type`, `status`, `from`, `to`, `page`, `page_size`) kèm thông tin người gửi |
| `GET` | `/api/commands/{command_id}` | Đã đăng nhập | Tra cứu trạng thái lệnh (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) kèm thông tin người gửi |
| `GET` | `/api/devices/{id}/config` | Đã đăng nhập | Đọc ngưỡng cảm biến & thời gian bơm trong `device_configs` |
| `PUT` | `/api/devices/{id}/config` | `ADMIN` | Kiểm tra biên an toàn, lưu vào `device_configs` và phát bản tin retained MQTT `fire/{id}/config` |
| `GET` | `/api/devices` | `ADMIN` | Danh sách thiết bị IoT có lọc & phân trang (`search`, `device_type`, `status`, `page`, `page_size`) |
| `POST` | `/api/devices` | `ADMIN` | Đăng ký thiết bị `CONTROLLER` mới và tự động tạo `device_configs` mặc định (`201 Created`) |
| `PATCH` | `/api/devices/{id}` | `ADMIN` | Chỉ cập nhật `device_name` và/hoặc `zone_code` (`device_type` bất biến) |
| `DELETE` | `/api/devices/{id}` | `ADMIN` | Xóa thiết bị (`204 No Content`) |

---

## 3. Các tác vụ định kỳ nhẹ trong tiến trình (Không cần Worker ngoài)

1. **Quét lệnh quá hạn (mỗi `2s`):** Đánh dấu `device_commands` có `status = 'PENDING'` và `NOW() - issued_at > INTERVAL '10 seconds'` thành `'TIMEOUT'`.
2. **Quét thiết bị mất kết nối (mỗi `30s`):** Đánh dấu `devices` có `status = 'ONLINE'` và `NOW() - last_seen_at > INTERVAL '90 seconds'` thành `'OFFLINE'` và gửi thông báo đẩy `DEVICE_OFFLINE` tới các `ADMIN` (bổ sung cho cơ chế LWT tức thì).
3. **Dọn dẹp dữ liệu lưu trữ (khi khởi động & hằng ngày lúc `3:00 AM`):** Xóa các bản ghi `sensor_readings` cũ hơn `READINGS_RETENTION_DAYS` (mặc định `30` ngày) và các `refresh_tokens` đã hết hạn/thu hồi (bỏ qua khi khởi động nếu `DISABLE_TIMERS=true`).

---

## 4. Sơ đồ Tuần tự (Sequence Diagrams) cho các nghiệp vụ chính

### 4.1. Luồng điều khiển máy bơm / tắt còi từ xa (No-Optimistic-UI)

```mermaid
sequenceDiagram
    autonumber
    participant PWA as React PWA (User)
    participant BE as NestJS Backend
    participant DB as PostgreSQL
    participant MQ as Mosquitto
    participant ESP as ESP32-DevKit

    PWA->>BE: POST /api/devices/dk-01/commands (PUMP_ON, 15s)
    BE->>DB: Kiểm tra ONLINE & không có lệnh PENDING
    alt Thiết bị OFFLINE hoặc đang có lệnh PENDING
        BE-->>PWA: 409 Conflict
    else Hợp lệ
        BE->>DB: INSERT device_commands (status = PENDING)
        BE->>MQ: PUBLISH fire/dk-01/cmd (QoS 1)
        BE-->>PWA: 202 Accepted {command_id, status: PENDING}
        Note over PWA: Giữ nguyên nhãn pump_on cũ, hiện spinner PENDING

        alt ESP32 phản hồi trong <= 10s
            MQ->>ESP: Chuyển tiếp fire/dk-01/cmd
            ESP->>ESP: Kiểm tra an toàn (ALARM_GAS / pump_limit)
            ESP->>MQ: PUBLISH fire/dk-01/cmd/ack (EXECUTED hoặc REJECTED)
            ESP->>MQ: PUBLISH fire/dk-01/telemetry (pump_on mới nhất)
            MQ->>BE: Nhận cmd/ack & telemetry
            BE->>DB: UPDATE device_commands (EXECUTED / REJECTED)
            BE->>DB: INSERT sensor_readings (pump_on mới nhất)
        else Quá 10s không có phản hồi
            BE->>DB: Timer 2s UPDATE device_commands SET status = TIMEOUT
        end

        PWA->>BE: GET /api/commands/{id} & GET /api/status (poll 3s)
        BE-->>PWA: Trả kết quả lệnh & latest_reading.pump_on thực tế
    end
```

### 4.2. Luồng đồng bộ cấu hình ngưỡng từ xa (Retained MQTT + NVS)

```mermaid
sequenceDiagram
    autonumber
    participant AD as ADMIN (React PWA)
    participant BE as NestJS Backend
    participant DB as PostgreSQL
    participant MQ as Mosquitto
    participant ESP as ESP32-DevKit

    AD->>BE: PUT /api/devices/dk-01/config (5 ngưỡng an toàn)
    BE->>BE: Kiểm tra biên an toàn bằng DTO (ValidationPipe)
    BE->>DB: UPDATE device_configs SET ..., updated_at = NOW()
    BE->>MQ: PUBLISH fire/dk-01/config (QoS 1, retain = true)
    BE-->>AD: 200 OK {..., mqtt_published: true}
    MQ->>ESP: Chuyển tiếp config (ngay lập tức hoặc khi ESP32 kết nối lại)
    ESP->>ESP: Kiểm tra biên an toàn, áp dụng ngay & lưu vào Preferences (NVS)
```

### 4.3. Luồng Xác thực JWT, Xoay vòng Refresh Cookie & FCM Token

```mermaid
sequenceDiagram
    autonumber
    participant PWA as React PWA
    participant BE as NestJS Backend
    participant DB as PostgreSQL

    PWA->>BE: POST /api/auth/login {username, password}
    BE->>DB: Xác minh bcrypt & lưu SHA-256 refresh token
    BE-->>PWA: 200 {token (15m lưu RAM), user} + Cookie fd_refresh_token (HttpOnly, 7d)
    PWA->>BE: POST /api/fcm-tokens {token, device_label}
    BE->>DB: UPSERT fcm_tokens (is_active = TRUE)

    Note over PWA,BE: Sau 15 phút Access Token hết hạn (401)
    PWA->>BE: POST /api/auth/refresh (tự động gửi kèm HttpOnly Cookie)
    BE->>DB: Kiểm tra token chưa bị thu hồi -> thu hồi cũ & tạo mới (Rotation)
    BE-->>PWA: 200 {token mới} + Cookie mới

    Note over PWA,BE: Khi người dùng bấm Đăng xuất
    PWA->>BE: DELETE /api/fcm-tokens {token}
    BE->>DB: UPDATE fcm_tokens SET is_active = FALSE
    PWA->>BE: POST /api/auth/logout (gửi kèm Cookie)
    BE->>DB: Thu hồi refresh token hiện tại
    BE-->>PWA: 204 No Content (xóa Cookie)
```

---

## 5. Sơ đồ Máy trạng thái (State Machines) cho các nghiệp vụ Backend

### 5.1. Vòng đời Sự cố (`incidents`)

```mermaid
stateDiagram-v2
    [*] --> OPEN_WARNING: Nhận event WARNING (chưa có sự cố OPEN)
    [*] --> OPEN_ALARM_GAS: Nhận event ALARM_GAS
    [*] --> OPEN_ALARM_FIRE: Nhận event ALARM_FIRE (SENSOR / MANUAL_BUTTON)

    OPEN_WARNING --> OPEN_ALARM_GAS: Leo thang ALARM_GAS (severity = ALARM)
    OPEN_WARNING --> OPEN_ALARM_FIRE: Leo thang ALARM_FIRE (type = FIRE, severity = ALARM)
    OPEN_WARNING --> CLOSED: Nhận event NORMAL

    OPEN_ALARM_GAS --> OPEN_ALARM_FIRE: Leo thang ALARM_FIRE (nâng type = FIRE, không hạ cấp)
    OPEN_ALARM_GAS --> CLOSED: Nhận event NORMAL

    OPEN_ALARM_FIRE --> CLOSED: Nhận event NORMAL (closed_at = NOW())
    CLOSED --> [*]
```

### 5.2. Vòng đời Lệnh điều khiển từ xa (`device_commands`)

```mermaid
stateDiagram-v2
    [*] --> PENDING: POST /api/devices/{id}/commands (202 Accepted)

    PENDING --> EXECUTED: Nhận MQTT cmd/ack (result = EXECUTED)
    PENDING --> REJECTED: Nhận MQTT cmd/ack (GAS_HAZARD / PUMP_LIMIT / NOT_IN_ALARM / INVALID)
    PENDING --> TIMEOUT: Bộ quét 2s phát hiện quá 10s không có ack

    EXECUTED --> [*]
    REJECTED --> [*]
    TIMEOUT --> [*]
```

### 5.3. Trạng thái Kết nối Thiết bị (`devices.status`)

```mermaid
stateDiagram-v2
    [*] --> OFFLINE: Mới đăng ký thiết bị

    OFFLINE --> ONLINE: Nhận MQTT trực tiếp (telemetry / event / status online=true không phải retain)
    ONLINE --> OFFLINE: Nhận MQTT LWT (status online=false)
    ONLINE --> OFFLINE: Bộ quét 30s phát hiện im lặng > 90s (gửi FCM DEVICE_OFFLINE tới ADMIN)
```
