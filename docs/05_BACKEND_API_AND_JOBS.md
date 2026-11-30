# 05. BACKEND REST API, ĐIỀU KHIỂN TỪ XA & BACKGROUND JOBS
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Mục 8.3, Toàn bộ Mục 11 và tổng hợp Background Jobs từ Mục 3, 6.3, 8.3, 9.3, 10.2, 12; xem hợp đồng MQTT/FCM tại `docs/01_CONTRACTS_MQTT_AND_FCM.md` và Database Schema tại `docs/04_DATABASE_SCHEMA.md`)*

---

## 8.3. Quy trình thực thi lệnh, Timeout và đồng bộ giao diện

Backend quản lý vòng đời mỗi lệnh trong bảng `device_commands` qua 5 trạng thái:

- `PENDING`: Đã lưu DB và đã publish lên Mosquitto thành công, đang đợi `cmd/ack`. (Chỉ cho phép tối đa **1 lệnh `PENDING` trên mỗi thiết bị** tại một thời điểm để tránh xếp chồng lệnh).
- `EXECUTED`: Nhận được `cmd/ack` báo thực thi thành công từ ESP32.
- `REJECTED`: Nhận được `cmd/ack` báo từ chối kèm `reject_reason` (`GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID`).
- `TIMEOUT`: Quá **10 giây** kể từ `issued_at` mà chưa nhận được `cmd/ack` (do job nền của Backend quét mỗi 2 giây đánh dấu). Nếu `ack` đến muộn sau đó, Backend vẫn cập nhật lại thành `EXECUTED`/`REJECTED` cho đúng lịch sử.
- `FAILED`: Backend không publish được lên Mosquitto (broker mất kết nối).

> [!IMPORTANT]
> **Quy tắc kiểm tra hạn lệnh (`expires_at`) thân thiện với mạng LAN cô lập:** Backend gán `expires_at = issued_at + 10s`. Nếu ESP32 đã đồng bộ NTP hợp lệ (`epoch > 1700000000`), ESP32 từ chối lệnh có `now > expires_at` (`EXPIRED`). Nếu ESP32 chạy trong mạng LAN phòng thí nghiệm không có Internet/NTP, ESP32 bỏ qua bước so sánh `expires_at` (vì `clean_session = true` kết hợp điều kiện thiết bị `ONLINE` đã ngăn chặn lệnh cũ tồn đọng), nhờ đó chức năng điều khiển thủ công vẫn demo được bình thường khi không có Internet.

```mermaid
sequenceDiagram
    autonumber
    participant W as React PWA
    participant B as Backend
    participant DB as PostgreSQL
    participant M as Mosquitto
    participant E as ESP32-DevKit
    participant R as Relay Máy bơm

    W->>B: POST /api/devices/dk-01/commands {command_type: "PUMP_ON", duration_sec: 15}
    B->>DB: Kiểm tra thiết bị ONLINE & chưa có lệnh PENDING nào khác
    alt Thiết bị OFFLINE hoặc đang có lệnh PENDING
        B-->>W: 409 Conflict (DEVICE_OFFLINE / COMMAND_IN_PROGRESS)
    else Hợp lệ
        B->>DB: Lưu device_commands (status = PENDING)
        B->>M: Publish fire/dk-01/cmd (QoS 1)
        B-->>W: 202 Accepted {command_id, status: "PENDING"}
        Note over W: Hiển thị "Đang chờ thiết bị xác nhận...", KHÔNG tự đổi nhãn Bơm sang BẬT
        M->>E: Giao bản tin cmd
        E->>E: Kiểm tra trùng command_id, hạn lệnh, ALARM_GAS, LOCKOUT
        alt Đủ điều kiện an toàn
            E->>R: Đóng relay bơm, đặt hẹn giờ phần cứng 15s
            E->>M: Publish cmd/ack {result: "EXECUTED", pump_on: true}
            E->>M: Publish telemetry {reason: "OUTPUT_CHANGE", pump_on: true}
        else Vi phạm điều kiện (ví dụ đang ALARM_GAS)
            E->>M: Publish cmd/ack {result: "REJECTED", reject_reason: "GAS_HAZARD", pump_on: false}
        end
        M->>B: Nhận cmd/ack và telemetry
        B->>DB: Cập nhật device_commands (EXECUTED/REJECTED) & lưu sensor_readings
        W->>B: Polling GET /api/status & GET /api/commands/{id}
        B-->>W: Trả kết quả lệnh + trạng thái thực tế pump_on từ sensor_readings
    end
```

*(Bảng quy tắc hiển thị đồng bộ trạng thái bơm trên React PWA thuộc Mục 8.3 được đặt chi tiết tại `docs/06_FRONTEND_REACT_PWA.md`).*

---

## 11. API Design (Thiết kế REST API)

**Quy ước chung:**

- Nhóm API cho ứng dụng **React PWA** đặt dưới tiền tố `/api` (dữ liệu JSON, thời gian định dạng ISO-8601 UTC như `"2026-11-30T03:00:00Z"`, phục vụ qua HTTPS, xác thực bằng `Authorization: Bearer <jwt>`).
- Nhóm API riêng cho **ESP32-CAM** đặt dưới `/device-api` (chỉ cho phép gọi từ mạng LAN nội bộ, xác thực bằng `Authorization: Bearer <device_token>`).
- Cấu trúc trả lỗi thống nhất: `{"error": {"code": "MÃ_LỖI", "message": "Mô tả dễ hiểu"}}`.

### 11.1. Xác thực, Quản lý FCM Token và Quản lý người dùng

| Method   | Endpoint               | Quyền        | Mục đích                                                           | Request Body chính                                   | Response chính                                                                                                                                                                               |
| :------- | :--------------------- | :----------- | :----------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/auth/login`      | Công khai    | Đăng nhập lấy JWT (hạn 8 giờ)                                      | `{"username": "op1", "password": "..."}`             | `200 {"token": "...", "user": {"user_id": 1, "username": "op1", "role": "OPERATOR"}}`; `401` sai mật khẩu; `423` đang khóa tạm thời                                                          |
| `GET`    | `/api/auth/me`         | Đã đăng nhập | Lấy thông tin phiên hiện tại                                       | —                                                    | `200 {"user_id": 1, "username": "op1", "full_name": "...", "role": "OPERATOR"}`                                                                                                              |
| `POST`   | `/api/fcm-tokens`      | Đã đăng nhập | Đăng ký hoặc làm mới FCM token cho trình duyệt/điện thoại hiện tại | `{"token": "...", "device_label": "Chrome Android"}` | `200 OK` _(Upsert theo `token`: gán lại `user_id` về người dùng hiện tại để tránh rò rỉ thông báo nếu đổi tài khoản trên cùng máy, đặt `is_active = true`, cập nhật `last_seen_at = NOW()`)_ |
| `DELETE` | `/api/fcm-tokens`      | Đã đăng nhập | Thu hồi FCM token khi người dùng bấm Đăng xuất trên React PWA      | `{"token": "..."}`                                   | `204 No Content` _(Đặt `is_active = false` hoặc xóa dòng ứng với `token` của người dùng hiện tại)_                                                                                           |
| `GET`    | `/api/users`           | `ADMIN`      | Danh sách người dùng                                               | —                                                    | `200 {"items": [{"user_id": 1, "username": "...", "full_name": "...", "role": "...", "is_active": true}]}`                                                                                   |
| `POST`   | `/api/users`           | `ADMIN`      | Tạo tài khoản mới                                                  | `{"username", "password", "full_name", "role"}`      | `201 {"user_id": 2}`; `409` trùng `username`                                                                                                                                                 |
| `PATCH`  | `/api/users/{user_id}` | `ADMIN`      | Sửa quyền, đổi mật khẩu, khóa/mở tài khoản                         | Các trường cần cập nhật                              | `200 OK`; `409` nếu tự khóa hoặc hạ quyền `ADMIN` hoạt động cuối cùng                                                                                                                        |

### 11.2. Giám sát trạng thái, Cảm biến và Sự cố

| Method | Endpoint                        | Quyền        | Mục đích                                                       | Tham số / Request                                                               | Response chính                                                                                                                                                                                                                                                                                                                                                          |
| :----- | :------------------------------ | :----------- | :------------------------------------------------------------- | :------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/status`                   | Đã đăng nhập | Tổng quan toàn hệ thống (React PWA gọi mỗi 3 giây khi đang mở) | —                                                                               | `200 {"devices": [{"device_id": "dk-01", "device_type": "CONTROLLER", "zone_code": "zone-01", "status": "ONLINE", "last_seen_at": "...", "faults": [], "latest_reading": {"recorded_at": "...", "flame": 110, "smoke": 640, "gas": 390, "system_state": "NORMAL", "pump_on": false, "alarm_on": false, "mq_warmup": false, "stale": false}}], "open_incidents": [...]}` |
| `GET`  | `/api/devices/{id}/readings`    | Đã đăng nhập | Lấy chuỗi dữ liệu vẽ biểu đồ                                   | Query: `from`, `to`, `bucket_sec` (tùy chọn gộp trung bình `5`, `60`, `300`)    | `200 {"device_id": "dk-01", "points": [{"recorded_at": "...", "flame": 120, "smoke": 700, "gas": 400, "system_state": "NORMAL", "pump_on": false}]}` (tối đa 1.500 điểm)                                                                                                                                                                                                |
| `GET`  | `/api/incidents`                | Đã đăng nhập | Tra cứu danh sách sự cố                                        | Query: `status`, `incident_type`, `severity`, `from`, `to`, `page`, `page_size` | `200 {"items": [{"event_id": "...", "device_id": "dk-01", "incident_type": "FIRE", "severity": "ALARM", "status": "CLOSED", "pump_activated": true, "started_at": "...", "closed_at": "...", "image_sync_status": "SYNCED"}], "total": 12}`                                                                                                                             |
| `GET`  | `/api/incidents/{event_id}`     | Đã đăng nhập | Xem chi tiết một sự cố                                         | —                                                                               | `200 {"incident": {...}, "media": [{"media_id": 10, "sequence_no": 0, "captured_at": "..."}], "notifications": [{"user_id": 1, "kind": "INCIDENT_ALARM_FIRE", "status": "SENT"}], "commands": [...]}` _(gồm các lệnh của cùng `device_id` trong khoảng `[started_at, COALESCE(closed_at, NOW())]"`)_                                                                    |
| `GET`  | `/api/media/{media_id}`         | Đã đăng nhập | Xem/tải tệp ảnh sự cố (P2)                                     | —                                                                               | `200` (`Content-Type: image/jpeg`)                                                                                                                                                                                                                                                                                                                                      |
| `POST` | `/api/incidents/{event_id}/ack` | Đã đăng nhập | (P3) Đánh dấu đã tiếp nhận sự cố                               | —                                                                               | `200 {"acknowledged_at": "...", "acknowledged_by_user_id": 1}`                                                                                                                                                                                                                                                                                                          |
| `GET`  | `/api/health`                   | Công khai    | Kiểm tra sức khỏe dịch vụ                                      | —                                                                               | `200` hoặc `503` `{"db": "ok", "mqtt": "ok", "server_time": "...", "pending_notifications": 0}`                                                                                                                                                                                                                                                                         |

_(Ghi chú: trong `/api/status`, cờ `latest_reading.stale = true` được Backend tính động khi `devices.status = 'OFFLINE'` hoặc `NOW() - recorded_at > 15 giây`)._

### 11.3. Điều khiển cơ cấu chấp hành và Cấu hình thiết bị

| Method | Endpoint                     | Quyền        | Mục đích                          | Request Body chính                                                                                                                                       | Response chính                                                                                                                                                   |
| :----- | :--------------------------- | :----------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/devices/{id}/commands` | Đã đăng nhập | Gửi lệnh bật/tắt bơm hoặc tắt còi | `{"command_type": "PUMP_ON", "duration_sec": 15}` _(với `PUMP_OFF` và `SILENCE_ALARM` không truyền `duration_sec`)_                                      | `202 {"command_id": 42, "status": "PENDING", "expires_at": "..."}`; `409 DEVICE_OFFLINE` hoặc `COMMAND_IN_PROGRESS`; `422` sai tham số; `503 BROKER_UNAVAILABLE` |
| `GET`  | `/api/commands/{command_id}` | Đã đăng nhập | Kiểm tra kết quả thực thi lệnh    | —                                                                                                                                                        | `200 {"command_id": 42, "command_type": "PUMP_ON", "status": "EXECUTED", "reject_reason": null, "issued_at": "...", "acked_at": "..."}`                          |
| `GET`  | `/api/devices/{id}/commands` | Đã đăng nhập | Lịch sử điều khiển của thiết bị   | Query: `page`, `page_size`                                                                                                                               | `200 {"items": [...], "total": 25}`                                                                                                                              |
| `GET`  | `/api/devices/{id}/config`   | Đã đăng nhập | Xem cấu hình ngưỡng hiện tại      | —                                                                                                                                                        | `200 {"device_id": "dk-01", ..., "version": 5, "applied_version": 5, "is_synced": true}`                                                                         |
| `PUT`  | `/api/devices/{id}/config`   | `ADMIN`      | Cập nhật cấu hình ngưỡng          | `{"flame_trigger_level": 2500, "smoke_threshold": 2000, "gas_threshold": 2200, "confirm_cycles_n": 5, "max_pump_duration_sec": 60, "pump_hold_sec": 10}` | `200 {"version": 6, "applied_version": 5, "is_synced": false}` (Backend publish bản tin retained lên `fire/{id}/config`); `422` ngoài miền an toàn               |

### 11.4. Quản lý thiết bị (`ADMIN`) và API tải ảnh cho ESP32-CAM (`P2`)

| Method   | Endpoint                                        | Xác thực                         | Mục đích                                                                    | Request chính                                                                                                | Response chính                                                                                                                                                                |
| :------- | :---------------------------------------------- | :------------------------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/devices`                                  | JWT (`ADMIN`)                    | Danh sách thiết bị                                                          | —                                                                                                            | `200 {"items": [...]}`                                                                                                                                                        |
| `POST`   | `/api/devices`                                  | JWT (`ADMIN`)                    | Đăng ký thiết bị mới (tự tạo `device_configs` mặc định nếu là `CONTROLLER`) | `{"device_id": "cam-01", "device_type": "CAMERA", "device_name": "...", "zone_code": "zone-01"}`             | `201 {"device_id": "cam-01", "api_token": "..."}` _(trường `api_token` chỉ sinh và hiển thị đúng 1 lần cho `CAMERA`)_; `409` trùng mã hoặc khu vực đã đủ loại thiết bị        |
| `POST`   | `/api/devices/{id}/rotate-token`                | JWT (`ADMIN`)                    | Cấp lại token HTTP cho `CAMERA`                                             | —                                                                                                            | `200 {"api_token": "..."}`                                                                                                                                                    |
| `DELETE` | `/api/devices/{id}`                             | JWT (`ADMIN`)                    | Xóa thiết bị                                                                | —                                                                                                            | `204 No Content`; `409` nếu thiết bị đã có lịch sử sự cố                                                                                                                      |
| `POST`   | `/device-api/events/{event_id}/images`          | Device Token (`CAMERA`, chỉ LAN) | ESP32-CAM tải lên 1 ảnh JPEG thô                                            | Header `Content-Type: image/jpeg`, `X-Seq: 0`, `X-Captured-At: 1764470002`; Body nhị phân JPEG (`<= 200 KB`) | `201 {"stored": true}`; `200 {"duplicate": true}` nếu `(event_id, seq)` đã tồn tại; `403` khác `zone_code` hoặc gọi ngoài LAN; `404 EVENT_NOT_FOUND` (camera giữ lại thử sau) |
| `POST`   | `/device-api/events/{event_id}/images/complete` | Device Token (`CAMERA`, chỉ LAN) | Báo hoàn tất chuỗi ảnh của sự cố                                            | `{"total": 18}`                                                                                              | `200 {"image_sync_status": "SYNCED"}` nếu đủ số lượng; `200 {"image_sync_status": "PENDING", "missing_seq": [4, 5]}` nếu còn thiếu                                            |

---

## Tổng hợp các Background Jobs trong Backend Monolith

Theo kiến trúc đơn giản của hệ thống (Mục 3), **mọi tác vụ nền đều chạy bằng bộ định thời (Background Timer) ngay bên trong cùng tiến trình Backend**, không tách worker hay message queue riêng:

| # | Tên Background Job | Chu kỳ chạy | Điều kiện quét & Xử lý chi tiết | Tham chiếu gốc |
| :-: | :--- | :---: | :--- | :--- |
| **1** | **Quét lệnh điều khiển quá hạn (`Command Timeout Scanner`)** | Mỗi **2 giây** | - Truy vấn bảng `device_commands` tìm các lệnh có `status = 'PENDING'` đã quá **10 giây** kể từ `issued_at` (`NOW() > expires_at`).<br/>- Chuyển `status = 'TIMEOUT'` và **tuyệt đối không tự động gửi lại lệnh** lên MQTT (tránh máy bơm bất ngờ bật lại lúc sau).<br/>- Nếu bản tin `cmd/ack` từ ESP32 đến muộn sau khi đã đánh dấu `TIMEOUT`, MQTT handler vẫn cập nhật lại thành `EXECUTED` hoặc `REJECTED` kèm `acked_at` cho đúng lịch sử. | Mục 6.6, 8.3, 12 (#7) |
| **2** | **Đẩy thông báo Web Push FCM (`FCM Outbox Sender`)** | Mỗi **2 giây** | - Lấy tối đa **10 bản ghi** trong `notifications` có `status = 'PENDING'` và `next_attempt_at <= NOW()`, ưu tiên `INCIDENT_ALARM_*` lên đầu.<br/>- Với mỗi bản ghi, lấy toàn bộ `fcm_tokens` đang `is_active = TRUE` của `user_id` và gọi FCM HTTP v1 API qua Firebase Admin SDK.<br/>- **Ít nhất 1 token `200 OK`:** cập nhật `notifications.status = 'SENT'`, `sent_at = NOW()`.<br/>- **Token lỗi vĩnh viễn (`404 UNREGISTERED`, `registration-token-not-registered`, `400 INVALID_ARGUMENT`):** cập nhật ngay `fcm_tokens.is_active = FALSE`; nếu không còn token hợp lệ nào và chưa gửi thành công cho token nào thì đặt `notifications.status = 'FAILED'`.<br/>- **Lỗi tạm thời (`5xx`, `429 QUOTA_EXCEEDED`, timeout/mất Internet):** tăng `attempts = attempts + 1`; nếu `attempts < 5` thì lùi `next_attempt_at` theo lịch backoff **`5s → 15s → 60s → 5 phút → 15 phút`**, hết 5 lần chuyển `status = 'FAILED'` kèm `last_error`.<br/>- **Lỗi xác thực máy chủ (`401`/`403`):** đặt `status = 'FAILED'` ngay lập tức kèm `last_error` và ghi log mức `ERROR`. | Mục 9.3, 12 (#4) |
| **3** | **Giám sát thiết bị mất kết nối (`Device Offline Watchdog`)** | Định kỳ (phát hiện tối đa **≤ 90 giây**) | - Kết hợp hai cơ chế: (a) xử lý tức thời khi nhận bản tin LWT `{"v": 1, "online": false}` trên `fire/+/status` (~45 giây sau khi rớt mạng với `keepalive = 30s`), và (b) job định kỳ kiểm tra các thiết bị đang `status = 'ONLINE'` nhưng `NOW() - last_seen_at > 90 giây` (lưu ý: bản tin MQTT có cờ `retain = true` không được làm mới `last_seen_at`).<br/>- Khi phát hiện mất kết nối: chuyển `devices.status = 'OFFLINE'`, gán `offline_since = NOW()`.<br/>- **Giữ nguyên các sự cố đang `OPEN`** (không tự đóng sự cố). Nếu thiết bị đó đang có sự cố `OPEN` ở mức `ALARM`, xếp hàng thông báo khẩn `DEVICE_OFFLINE_ALARM` tới **tất cả người dùng active**; nếu đang bình thường thì xếp hàng `DEVICE_OFFLINE` tới các tài khoản **`ADMIN` active**. | Mục 2.3, 6.3, 9.2, 10.2, 12 (#8) |
| **4** | **Dọn dẹp dữ liệu cảm biến cũ (`Sensor Readings Retention Cleanup`)** | **1 lần / ngày** | - Thực thi câu lệnh `DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days'`.<br/>- Với chu kỳ chuẩn 5 giây/mẫu, 30 ngày của 1 thiết bị chỉ chiếm ~518.000 dòng (~45 MB), giữ CSDL gọn nhẹ mà không xóa lịch sử sự cố (`incidents`), lịch sử lệnh (`device_commands`) hay thông báo (`notifications`). | Mục 3, 10.2 (Bảng 5) |
