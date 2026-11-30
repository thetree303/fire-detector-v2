# 04. THIẾT KẾ CƠ SỞ DỮ LIỆU POSTGRESQL (9 BẢNG & RÀNG BUỘC)
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Toàn bộ Mục 10; xem tổng quan tại `docs/00_OVERVIEW.md`)*

---

## 10. Database Design (Thiết kế cơ sở dữ liệu)

Hệ thống sử dụng PostgreSQL gồm **9 bảng** chuẩn hóa, không lưu dữ liệu dư thừa. Quy ước: `PK` = Khóa chính, `FK` = Khóa ngoại, `UQ` = Ràng buộc duy nhất, `NN` = `NOT NULL`. Mọi mốc thời gian dùng kiểu `TIMESTAMPTZ` (lưu theo UTC).

### 10.1. Sơ đồ quan hệ thực thể (ER Diagram)

```mermaid
erDiagram
    USERS ||--o{ FCM_TOKENS : "dang ky thiet bi push"
    USERS ||--o{ DEVICE_CONFIGS : "cap nhat"
    USERS ||--o{ DEVICE_COMMANDS : "phat lenh"
    USERS ||--o{ INCIDENTS : "xac nhan xem"
    USERS ||--o{ NOTIFICATIONS : "nhan thong bao"

    DEVICES ||--o| DEVICE_CONFIGS : "cau hinh boi"
    DEVICES ||--o{ SENSOR_READINGS : "gui so lieu"
    DEVICES ||--o{ DEVICE_COMMANDS : "nhan lenh"
    DEVICES ||--o{ INCIDENTS : "phat hien"
    DEVICES ||--o{ INCIDENT_MEDIA : "chup anh"
    DEVICES |o--o{ NOTIFICATIONS : "canh bao thiet bi"

    INCIDENTS ||--o{ INCIDENT_MEDIA : "co bang chung anh"
    INCIDENTS |o--o{ NOTIFICATIONS : "sinh thong bao"
    INCIDENT_MEDIA |o--o{ NOTIFICATIONS : "tham chieu anh"

    USERS {
        bigint user_id PK
        varchar username UK
        varchar role
        boolean is_active
    }
    FCM_TOKENS {
        bigint token_id PK
        bigint user_id FK
        varchar token UK
        varchar device_label
        boolean is_active
    }
    DEVICES {
        varchar device_id PK
        varchar device_type
        varchar zone_code
        varchar status
        timestamptz last_seen_at
        jsonb faults
    }
    DEVICE_CONFIGS {
        varchar device_id PK
        int version
        int applied_version
        bigint updated_by_user_id FK
    }
    SENSOR_READINGS {
        bigint reading_id PK
        varchar device_id FK
        timestamptz recorded_at
        varchar system_state
        boolean pump_on
    }
    DEVICE_COMMANDS {
        bigint command_id PK
        varchar device_id FK
        bigint issued_by_user_id FK
        varchar command_type
        varchar status
    }
    INCIDENTS {
        uuid event_id PK
        varchar device_id FK
        varchar incident_type
        varchar severity
        varchar status
        int rev
    }
    INCIDENT_MEDIA {
        bigint media_id PK
        uuid event_id FK
        varchar camera_device_id FK
        int sequence_no
    }
    NOTIFICATIONS {
        bigint notification_id PK
        bigint user_id FK
        uuid event_id FK
        varchar dedupe_key
        varchar status
    }
```

### 10.2. Chi tiết các bảng dữ liệu

#### 1) Bảng `users` (Tài khoản người dùng)

| Cột                     | Kiểu dữ liệu                          | Ràng buộc                                  | Mô tả                                                |
| :---------------------- | :------------------------------------ | :----------------------------------------- | :--------------------------------------------------- |
| `user_id`               | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                       | Mã định danh người dùng                              |
| `username`              | `VARCHAR(50)`                         | `UQ, NN`                                   | Tên đăng nhập                                        |
| `password_hash`         | `VARCHAR(255)`                        | `NN`                                       | Mật khẩu băm (`bcrypt` hoặc `argon2`)                |
| `full_name`             | `VARCHAR(100)`                        | `NN`                                       | Họ và tên hiển thị                                   |
| `role`                  | `VARCHAR(20)`                         | `NN, CHECK (role IN ('ADMIN','OPERATOR'))` | Vai trò phân quyền                                   |
| `is_active`             | `BOOLEAN`                             | `NN, DEFAULT TRUE`                         | Cho phép đăng nhập và nhận thông báo đẩy             |
| `failed_login_attempts` | `INT`                                 | `NN, DEFAULT 0, CHECK (>= 0)`              | Số lần nhập sai mật khẩu liên tiếp                   |
| `locked_until`          | `TIMESTAMPTZ`                         | `NULL`                                     | Thời điểm hết hạn khóa tạm thời (sau 5 lần nhập sai) |
| `created_at`            | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                        | Thời điểm tạo tài khoản                              |

#### 2) Bảng `fcm_tokens` (Danh sách token nhận Web Push trên các thiết bị của người dùng)

| Cột            | Kiểu dữ liệu                          | Ràng buộc                                   | Mô tả                                                                       |
| :------------- | :------------------------------------ | :------------------------------------------ | :-------------------------------------------------------------------------- |
| `token_id`     | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                        | Mã định danh bản ghi token                                                  |
| `user_id`      | `BIGINT`                              | `NN, FK → users(user_id) ON DELETE CASCADE` | Chủ sở hữu hiện tại của phiên trình duyệt/PWA                               |
| `token`        | `VARCHAR(512)`                        | `UQ, NN`                                    | Chuỗi FCM Registration Token do Firebase JS SDK cấp                         |
| `device_label` | `VARCHAR(100)`                        | `NULL`                                      | Nhãn gợi nhớ thiết bị (vd `"Chrome Android"`, `"Edge Laptop"`, `"iOS PWA"`) |
| `is_active`    | `BOOLEAN`                             | `NN, DEFAULT TRUE`                          | `FALSE` khi người dùng đăng xuất hoặc FCM báo `UNREGISTERED`                |
| `created_at`   | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                         | Thời điểm đăng ký lần đầu                                                   |
| `last_seen_at` | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                         | Lần gần nhất React PWA làm mới/xác nhận token                               |

- **Chỉ mục:** `INDEX idx_fcm_tokens_user_active ON fcm_tokens (user_id, is_active)` để truy vấn nhanh danh sách token còn hiệu lực khi đẩy thông báo.

#### 3) Bảng `devices` (Danh mục thiết bị biên IoT)

| Cột              | Kiểu dữ liệu   | Ràng buộc                                                       | Mô tả                                                                |
| :--------------- | :------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------- |
| `device_id`      | `VARCHAR(50)`  | `PK`                                                            | Mã thiết bị (vd `dk-01`, `cam-01`), **trùng với MQTT username**      |
| `device_type`    | `VARCHAR(20)`  | `NN, CHECK (device_type IN ('CONTROLLER','CAMERA'))`            | `CONTROLLER` = ESP32-DevKit; `CAMERA` = ESP32-CAM                    |
| `device_name`    | `VARCHAR(100)` | `NN`                                                            | Tên gợi nhớ (vd `"Bộ điều khiển Phòng Lab"`)                         |
| `zone_code`      | `VARCHAR(50)`  | `NN`                                                            | Mã khu vực lắp đặt (dùng ghép cặp DevKit và Camera cùng khu vực)     |
| `status`         | `VARCHAR(10)`  | `NN, DEFAULT 'OFFLINE', CHECK (status IN ('ONLINE','OFFLINE'))` | Trạng thái kết nối mạng hiện tại                                     |
| `last_seen_at`   | `TIMESTAMPTZ`  | `NULL`                                                          | Thời điểm nhận bản tin trực tiếp gần nhất                            |
| `offline_since`  | `TIMESTAMPTZ`  | `NULL`                                                          | Mốc bắt đầu chuyển sang `OFFLINE` (`NULL` khi đang `ONLINE`)         |
| `faults`         | `JSONB`        | `NN, DEFAULT '[]'::jsonb`                                       | Danh sách mã lỗi phần cứng hiện tại (tách biệt với `status` kết nối) |
| `api_token_hash` | `CHAR(64)`     | `NULL`                                                          | Mã băm SHA-256 của Device Token HTTP (chỉ dùng cho `CAMERA`)         |
| `created_at`     | `TIMESTAMPTZ`  | `NN, DEFAULT NOW()`                                             | Thời điểm đăng ký thiết bị                                           |

- **Ràng buộc bảng & Chỉ mục:** `UNIQUE (zone_code, device_type)` (mỗi khu vực tối đa 1 bộ điều khiển và 1 camera); Index `(status)`.

#### 4) Bảng `device_configs` (Cấu hình ngưỡng của thiết bị điều khiển)

Quan hệ `1 – 0..1` với `devices` (chỉ tạo cho thiết bị `device_type = 'CONTROLLER'`).

| Cột                     | Kiểu dữ liệu  | Ràng buộc                                       | Mô tả                                                  |
| :---------------------- | :------------ | :---------------------------------------------- | :----------------------------------------------------- |
| `device_id`             | `VARCHAR(50)` | `PK, FK → devices(device_id) ON DELETE CASCADE` | Thiết bị nhận cấu hình                                 |
| `flame_trigger_level`   | `INT`         | `NN, CHECK (BETWEEN 500 AND 4000)`              | Ngưỡng lửa                                             |
| `smoke_threshold`       | `INT`         | `NN, CHECK (BETWEEN 300 AND 4000)`              | Ngưỡng khói                                            |
| `gas_threshold`         | `INT`         | `NN, CHECK (BETWEEN 300 AND 4000)`              | Ngưỡng gas                                             |
| `confirm_cycles_n`      | `INT`         | `NN, CHECK (BETWEEN 3 AND 20)`                  | Số chu kỳ xác nhận liên tiếp                           |
| `max_pump_duration_sec` | `INT`         | `NN, CHECK (BETWEEN 5 AND 300)`                 | Thời gian chạy tối đa mỗi lượt bơm tự động             |
| `pump_hold_sec`         | `INT`         | `NN, CHECK (BETWEEN 0 AND 60)`                  | Thời gian giữ bơm thêm sau khi hết lửa                 |
| `version`               | `INT`         | `NN, DEFAULT 1, CHECK (version >= 1)`           | Phiên bản cấu hình do Backend tăng dần mỗi lần sửa     |
| `applied_version`       | `INT`         | `NN, DEFAULT 0, CHECK (applied_version >= 0)`   | Phiên bản mới nhất ESP32 đã xác nhận qua `config/ack`  |
| `updated_by_user_id`    | `BIGINT`      | `FK → users(user_id) ON DELETE SET NULL, NULL`  | Quản trị viên cập nhật gần nhất                        |
| `updated_at`            | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                             | Thời điểm sửa cấu hình                                 |

#### 5) Bảng `sensor_readings` (Chuỗi thời gian dữ liệu cảm biến)

| Cột            | Kiểu dữ liệu                          | Ràng buộc                                                                              | Mô tả                                       |
| :------------- | :------------------------------------ | :------------------------------------------------------------------------------------- | :------------------------------------------ |
| `reading_id`   | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                                   | Khóa tự tăng                                |
| `device_id`    | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE CASCADE`                                        | Thiết bị `CONTROLLER` gửi dữ liệu           |
| `recorded_at`  | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                                    | Thời điểm máy chủ nhận bản tin              |
| `flame`        | `SMALLINT`                            | `NULL, CHECK (flame BETWEEN 0 AND 4095)`                                               | Giá trị lửa (`NULL` khi cảm biến lửa lỗi)   |
| `smoke`        | `SMALLINT`                            | `NULL, CHECK (smoke BETWEEN 0 AND 4095)`                                               | Giá trị khói (`NULL` khi MQ-2 lỗi)          |
| `gas`          | `SMALLINT`                            | `NULL, CHECK (gas BETWEEN 0 AND 4095)`                                                 | Giá trị gas (`NULL` khi MQ-6 lỗi)           |
| `system_state` | `VARCHAR(12)`                         | `NN, CHECK (system_state IN ('NORMAL','WARNING','ALARM_GAS','ALARM_FIRE','COOLDOWN'))` | Trạng thái máy trạng thái tại thời điểm gửi |
| `pump_on`      | `BOOLEAN`                             | `NN`                                                                                   | Trạng thái relay máy bơm thực tế            |
| `alarm_on`     | `BOOLEAN`                             | `NN`                                                                                   | Trạng thái còi báo động thực tế             |
| `mq_warmup`    | `BOOLEAN`                             | `NN, DEFAULT FALSE`                                                                    | Đang trong 60 giây làm nóng cảm biến MQ     |

- **Chỉ mục & Chiến lược lưu trữ phù hợp đồ án:** Đánh chỉ mục `INDEX idx_readings_device_time ON sensor_readings (device_id, recorded_at DESC)` để lấy bản ghi mới nhất tức thời (`LIMIT 1`) và truy vấn theo khoảng thời gian. Một tác vụ nền chạy mỗi ngày 1 lần thực hiện `DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '30 days'`. Với chu kỳ 5 giây/mẫu, 30 ngày của 1 thiết bị chỉ chiếm ~518.000 dòng (~45 MB), PostgreSQL xử lý rất nhẹ mà không cần phân vùng bảng hay TimescaleDB.

#### 6) Bảng `device_commands` (Lịch sử lệnh điều khiển máy bơm và còi)

| Cột                 | Kiểu dữ liệu                          | Ràng buộc                                                                                       | Mô tả                                                                                       |
| :------------------ | :------------------------------------ | :---------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| `command_id`        | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                                            | Mã lệnh (truyền xuống MQTT `cmd`)                                                           |
| `device_id`         | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE CASCADE`                                                 | Thiết bị `CONTROLLER` nhận lệnh                                                             |
| `issued_by_user_id` | `BIGINT`                              | `NULL, FK → users(user_id) ON DELETE SET NULL`                                                  | Người dùng phát lệnh                                                                        |
| `command_type`      | `VARCHAR(20)`                         | `NN, CHECK (command_type IN ('PUMP_ON','PUMP_OFF','SILENCE_ALARM'))`                            | Loại lệnh điều khiển                                                                        |
| `duration_sec`      | `INT`                                 | `NULL, CHECK (duration_sec BETWEEN 1 AND 60)`                                                   | Bắt buộc có giá trị khi `command_type = 'PUMP_ON'`                                          |
| `status`            | `VARCHAR(10)`                         | `NN, DEFAULT 'PENDING', CHECK (status IN ('PENDING','EXECUTED','REJECTED','TIMEOUT','FAILED'))` | Trạng thái thực thi lệnh                                                                    |
| `reject_reason`     | `VARCHAR(50)`                         | `NULL`                                                                                          | Lý do thiết bị từ chối (`GAS_HAZARD`, `PUMP_LOCKOUT`, `NOT_IN_ALARM`, `EXPIRED`, `INVALID`) |
| `issued_at`         | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                                             | Thời điểm phát lệnh                                                                         |
| `expires_at`        | `TIMESTAMPTZ`                         | `NN`                                                                                            | Hạn hiệu lực của lệnh (`issued_at + 10s`)                                                   |
| `acked_at`          | `TIMESTAMPTZ`                         | `NULL`                                                                                          | Thời điểm nhận phản hồi `cmd/ack`                                                           |

- **Ràng buộc bảng & Chỉ mục:**
  - `CHECK ((command_type = 'PUMP_ON' AND duration_sec IS NOT NULL) OR (command_type <> 'PUMP_ON' AND duration_sec IS NULL))`
  - Chỉ mục duy nhất một phần `CREATE UNIQUE INDEX uq_one_pending_cmd_per_device ON device_commands (device_id) WHERE status = 'PENDING'` (đảm bảo không gửi chồng chéo nhiều lệnh chưa phản hồi vào cùng một thiết bị).
  - Index `(device_id, issued_at DESC)`.

#### 7) Bảng `incidents` (Hồ sơ và vòng đời sự kiện cháy / rò rỉ gas)

| Cột                       | Kiểu dữ liệu  | Ràng buộc                                                                      | Mô tả                                                                        |
| :------------------------ | :------------ | :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `event_id`                | `UUID`        | `PK`                                                                           | UUID v4 do ESP32-DevKit sinh khi mở sự cố                                    |
| `device_id`               | `VARCHAR(50)` | `NN, FK → devices(device_id) ON DELETE RESTRICT`                               | Thiết bị `CONTROLLER` phát hiện                                              |
| `incident_type`           | `VARCHAR(10)` | `NN, CHECK (incident_type IN ('FIRE','GAS_LEAK'))`                             | Phân loại nguy cơ (chỉ cho phép nâng `GAS_LEAK` → `FIRE`)                    |
| `severity`                | `VARCHAR(10)` | `NN, CHECK (severity IN ('WARNING','ALARM'))`                                  | Mức độ nghiêm trọng cao nhất đã đạt                                          |
| `status`                  | `VARCHAR(10)` | `NN, DEFAULT 'OPEN', CHECK (status IN ('OPEN','CLOSED'))`                      | Trạng thái vòng đời sự cố                                                    |
| `last_state`              | `VARCHAR(12)` | `NN`                                                                           | Trạng thái máy trạng thái mới nhất của sự cố                                 |
| `alarm_count`             | `INT`         | `NN, DEFAULT 0, CHECK (alarm_count >= 0)`                                      | Giá trị `alarm_seq` cao nhất đã ghi nhận                                     |
| `rev`                     | `INT`         | `NN, CHECK (rev >= 1)`                                                         | Phiên bản bản tin `event` mới nhất đã áp dụng                                |
| `peak_flame`              | `SMALLINT`    | `NULL`                                                                         | Đỉnh giá trị lửa trong suốt sự cố                                            |
| `peak_smoke`              | `SMALLINT`    | `NULL`                                                                         | Đỉnh giá trị khói trong suốt sự cố                                           |
| `peak_gas`                | `SMALLINT`    | `NULL`                                                                         | Đỉnh giá trị gas trong suốt sự cố                                            |
| `pump_activated`          | `BOOLEAN`     | `NN, DEFAULT FALSE`                                                            | Máy bơm tự động đã từng bật trong sự cố hay chưa                             |
| `pump_runtime_sec`        | `INT`         | `NN, DEFAULT 0, CHECK (pump_runtime_sec >= 0)`                                 | Tổng số giây máy bơm tự động đã chạy                                         |
| `started_at`              | `TIMESTAMPTZ` | `NN`                                                                           | Thời điểm bắt đầu sự cố                                                      |
| `closed_at`               | `TIMESTAMPTZ` | `NULL, CHECK (closed_at IS NULL OR closed_at >= started_at)`                   | Thời điểm kết thúc sự cố                                                     |
| `close_reason`            | `VARCHAR(20)` | `NULL, CHECK (close_reason IN ('RECOVERED','DEVICE_REBOOT','MANUAL'))`         | Nguyên nhân đóng sự cố                                                       |
| `is_time_estimated`       | `BOOLEAN`     | `NN, DEFAULT FALSE`                                                            | `TRUE` nếu `started_at` lấy theo giờ máy chủ do ESP32 chưa có NTP            |
| `image_sync_status`       | `VARCHAR(10)` | `NN, DEFAULT 'NONE', CHECK (image_sync_status IN ('NONE','PENDING','SYNCED'))` | `NONE`: không có ảnh chờ; `PENDING`: đang đợi ESP32-CAM; `SYNCED`: đã đủ ảnh |
| `images_total`            | `INT`         | `NULL, CHECK (images_total >= 0)`                                              | Tổng số ảnh camera báo qua endpoint `/complete`                              |
| `acknowledged_by_user_id` | `BIGINT`      | `NULL, FK → users(user_id) ON DELETE SET NULL`                                 | (P3) Người vận hành đánh dấu đã xem                                          |
| `acknowledged_at`         | `TIMESTAMPTZ` | `NULL`                                                                         | (P3) Thời điểm đánh dấu đã xem                                               |
| `created_at`              | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                                                            | Thời điểm tạo bản ghi trên DB                                                |
| `updated_at`              | `TIMESTAMPTZ` | `NN, DEFAULT NOW()`                                                            | Thời điểm cập nhật bản ghi gần nhất                                          |

- **Ràng buộc bảng & Chỉ mục:**
  - `CHECK (NOT pump_activated OR incident_type = 'FIRE')` (khóa cứng quy tắc sự cố chỉ rò gas không bao giờ bật bơm tự động).
  - Chỉ mục duy nhất một phần `CREATE UNIQUE INDEX uq_one_open_incident_per_device ON incidents (device_id) WHERE status = 'OPEN'`. Nếu Backend nhận một `event_id` mới đang mở từ thiết bị mà trong DB vẫn còn một sự cố cũ `OPEN` (do bản tin đóng trước khi reboot bị thất lạc hoặc đến trễ), Backend tự động chuyển sự cố cũ sang `CLOSED` (`close_reason = 'DEVICE_REBOOT'`, `closed_at = NOW()`) trong cùng giao dịch trước khi chèn sự cố mới.
  - Index `(device_id, started_at DESC)` và `(status)`.

#### 8) Bảng `incident_media` (Ảnh hiện trường – P2)

| Cột                 | Kiểu dữ liệu                          | Ràng buộc                                        | Mô tả                                                                |
| :------------------ | :------------------------------------ | :----------------------------------------------- | :------------------------------------------------------------------- |
| `media_id`          | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                             | Mã định danh ảnh                                                     |
| `event_id`          | `UUID`                                | `NN, FK → incidents(event_id) ON DELETE CASCADE` | Sự cố sở hữu ảnh                                                     |
| `camera_device_id`  | `VARCHAR(50)`                         | `NN, FK → devices(device_id) ON DELETE RESTRICT` | Thiết bị `CAMERA` tải ảnh lên                                        |
| `sequence_no`       | `INT`                                 | `NN, CHECK (sequence_no >= 0)`                   | Số thứ tự ảnh trong chuỗi (`0, 1, 2...`)                             |
| `file_path`         | `VARCHAR(500)`                        | `NN`                                             | Đường dẫn tương đối do Backend tự sinh (vd `events/<uuid>/0001.jpg`) |
| `size_bytes`        | `INT`                                 | `NN, CHECK (size_bytes > 0)`                     | Kích thước tệp JPEG                                                  |
| `captured_at`       | `TIMESTAMPTZ`                         | `NN`                                             | Thời điểm chụp                                                       |
| `is_time_estimated` | `BOOLEAN`                             | `NN, DEFAULT FALSE`                              | `TRUE` nếu camera chưa đồng bộ được NTP                              |
| `uploaded_at`       | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                              | Thời điểm máy chủ lưu ảnh                                            |

- **Ràng buộc bảng:** `UNIQUE (event_id, sequence_no)`.

#### 9) Bảng `notifications` (Hộp thư gửi thông báo FCM)

| Cột               | Kiểu dữ liệu                          | Ràng buộc                                                              | Mô tả                                                         |
| :---------------- | :------------------------------------ | :--------------------------------------------------------------------- | :------------------------------------------------------------ |
| `notification_id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `PK`                                                                   | Mã bản ghi thông báo                                          |
| `user_id`         | `BIGINT`                              | `NN, FK → users(user_id) ON DELETE CASCADE`                            | Người nhận (đẩy tới các `fcm_tokens` hoạt động của người này) |
| `kind`            | `VARCHAR(30)`                         | `NN`                                                                   | Phân loại thông báo (xem bảng 9.2)                            |
| `dedupe_key`      | `VARCHAR(120)`                        | `NN`                                                                   | Khóa chống gửi lặp                                            |
| `event_id`        | `UUID`                                | `NULL, FK → incidents(event_id) ON DELETE CASCADE`                     | Gắn với sự cố (`NULL` nếu là cảnh báo thiết bị thuần túy)     |
| `device_id`       | `VARCHAR(50)`                         | `NULL, FK → devices(device_id) ON DELETE CASCADE`                      | Thiết bị liên quan                                            |
| `media_id`        | `BIGINT`                              | `NULL, FK → incident_media(media_id) ON DELETE SET NULL`               | Tham chiếu ảnh đại diện khi `kind = 'INCIDENT_PHOTO'`         |
| `status`          | `VARCHAR(10)`                         | `NN, DEFAULT 'PENDING', CHECK (status IN ('PENDING','SENT','FAILED'))` | Trạng thái đẩy thông báo qua FCM                              |
| `attempts`        | `INT`                                 | `NN, DEFAULT 0`                                                        | Số lần đã thử đẩy lỗi                                         |
| `next_attempt_at` | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                    | Thời điểm đến hạn gửi lần tiếp theo                           |
| `last_error`      | `VARCHAR(255)`                        | `NULL`                                                                 | Mô tả mã lỗi FCM gần nhất                                     |
| `created_at`      | `TIMESTAMPTZ`                         | `NN, DEFAULT NOW()`                                                    | Thời điểm xếp hàng                                            |
| `sent_at`         | `TIMESTAMPTZ`                         | `NULL`                                                                 | Thời điểm đẩy thành công tới ít nhất 1 thiết bị               |

- **Ràng buộc bảng & Chỉ mục:** `UNIQUE (user_id, dedupe_key)`; Index `(status, next_attempt_at)`.
