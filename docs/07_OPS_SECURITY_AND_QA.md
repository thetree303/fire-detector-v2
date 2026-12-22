# 07. ERROR HANDLING, SECURITY, DEPLOYMENT & ACCEPTANCE QA

_(Streamlined Course-Project Operations, Security Compliance & QA Guide - aligned with OWASP IoT Top 10 (2018) & IT4735 Chapter 4)_

---

## 1. Key Failure & Safety Safeguards

| Scenario                                     | System Safeguard                                                                                                                                                  |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WiFi / MQTT / Backend down during a fire** | `ESP32-DevKit` reconnects non-blockingly every 5s; its 1-second sensor read, buzzer, LED, and automatic water pump run normally                                   |
| **ESP32 unexpected reset / brown-out**       | First lines of `setup()` force Pump, Buzzer, LED (`GPIO25`), and System LED (`GPIO2`) `OFF`, enter `NORMAL`, and apply 60s `mq_warmup` (flame still active at 0s) |
| **Firmware loop hang**                       | 10-second ESP32 Hardware Task Watchdog resets MCU into safe `OFF` boot state                                                                                      |
| **Water tank empty / fire persists > 60s**   | Auto-pump cuts off at `max_pump_duration_sec` (`pump_limit = true`) to protect pump motor; buzzer stays ON                                                        |
| **Gas leak (`ALARM_GAS`)**                   | Firmware hard-blocks both automatic pumping and remote `PUMP_ON` (`REJECTED: GAS_HAZARD`)                                                                         |
| **Command unacknowledged > 10s**             | Backend marks command `TIMEOUT` without auto-retrying; React PWA never shows false `PUMP ON`                                                                      |
| **FCM / Internet down while LAN is up**      | Incident is already saved in PostgreSQL; React PWA on LAN shows live alerts immediately while FCM error is safely logged                                          |

---

## 2. Security Architecture (IT4735 Chương 4 & OWASP IoT Top 10)

### 2.1. Tổng quan bảo vệ theo 4 yêu cầu CIA mở rộng

| Yêu cầu nền tảng             | Cơ chế đã triển khai trong `fire-detector-v2`                                                                                                                                         | Thành phần áp dụng                    |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------ |
| **Confidentiality (Bí mật)** | Mã hóa kênh truyền **MQTTS (TLS 1.2, cổng `8883`)** giữa ESP32 và Mosquitto; **HTTPS** (Tunnel) giữa React PWA và Backend; băm mật khẩu `bcrypt` và `SHA-256` cho camera token        | ESP32-DevKit, Mosquitto, Backend, PWA |
| **Integrity (Toàn vẹn)**     | Mã xác thực thông điệp của tầng TLS; chữ ký số **JWT (`HS256`)** chống sửa payload/role; kiểm tra chặt định dạng & ngưỡng an toàn ở cả DTO Backend và firmware ESP32                  | Mosquitto, Backend, ESP32-DevKit      |
| **Availability (Sẵn sàng)**  | Kiến trúc **Edge-first** (mất mạng/server vẫn báo cháy & bật bơm cục bộ); Watchdog phần cứng 10s; **Rate Limiting** (`@nestjs/throttler`) chống spam/brute-force API                  | ESP32-DevKit, Backend                 |
| **Authenticity (Xác thực)**  | **Xác thực 2 chiều mTLS (X.509)** bằng CA nội bộ + `use_identity_as_username` + Mosquitto `acl_file`; **JWT** xác minh `iss`/`aud`/`exp`/`jti` + phân quyền RBAC (`ADMIN`/`OPERATOR`) | ESP32-DevKit, Mosquitto, Backend      |

---

### 2.2. Kênh truyền MQTTS (TLS 1.2 + Xác thực hai chiều mTLS)

#### Kiến trúc phân tách cổng trên Mosquitto

- **Cổng `1883` (không mã hóa):** Chỉ bind `127.0.0.1:1883:1883` trong `docker-compose.yml` để phục vụ riêng Backend chạy cùng máy chủ, **đóng hoàn toàn với mạng LAN/Internet**. Dùng `password_file` + `acl_file` cho tài khoản `backend`.
- **Cổng `8883` (MQTTS - TLS 1.2 + mTLS):** Mở trên mạng LAN (`0.0.0.0:8883:8883`) cho các thiết bị `ESP32-DevKit`. Bắt buộc thiết bị xuất trình chứng thư X.509 do CA nội bộ ký (`require_certificate true`), đồng thời ánh xạ trực tiếp trường `CN` của chứng thư thành username (`use_identity_as_username true`) để áp quyền cô lập topic `fire/%u/...` trong `acl_file` mà **không cần truyền mật khẩu tĩnh qua mạng**.

Cấu hình thực tế tại `infra/mosquitto/config/mosquitto.conf`:

```text
per_listener_settings true
persistence true
persistence_location /mosquitto/data/
log_type all
log_timestamp true

# Cong 1883 khong ma hoa: chi bind 127.0.0.1 tren host Docker cho Backend noi bo
listener 1883
allow_anonymous false
password_file /mosquitto/config/password_file
acl_file /mosquitto/config/acl_file

# Cong 8883 ma hoa TLS 1.2+ va xac thuc 2 chieu (mTLS) cho ESP32 trong mang LAN
listener 8883
allow_anonymous false
cafile /mosquitto/certs/ca.crt
certfile /mosquitto/certs/server.crt
keyfile /mosquitto/certs/server.key
tls_version tlsv1.2
require_certificate true
use_identity_as_username true
acl_file /mosquitto/config/acl_file
```

#### CA nội bộ & Chứng thư X.509 (`infra/mosquitto/init-certs.sh`)

- Sinh **CA nội bộ** (`ca.key` 4096-bit RSA, `ca.crt` hạn 10 năm) dùng để ký tập trung cho broker và từng thiết bị.
- Sinh **chứng thư broker** (`server.crt`/`server.key` 2048-bit RSA, hạn 825 ngày, `extendedKeyUsage = serverAuth`) với trường **`subjectAltName` (SAN)** bao gồm cả **`DNS:<IP_LAN>`** và **`IP:<IP_LAN>`**:
  ```text
  subjectAltName   = DNS:localhost, DNS:fire-mosquitto, DNS:<IP_LAN>, IP:127.0.0.1, IP:<IP_LAN>
  extendedKeyUsage = serverAuth
  ```
  > **Lưu ý kỹ thuật cho báo cáo:** `WiFiClientSecure` trên Arduino-ESP32 (`mbedTLS 2.x`) chỉ so khớp chuỗi hostname truyền vào với mục `DNS:` trong SAN (bỏ qua mục `IP:`), trong khi OpenSSL/`mosquitto_pub` kiểm tra mục `IP:`. Việc khai báo song song cả `DNS:<IP_LAN>` và `IP:<IP_LAN>` giúp xác minh chứng thư chuẩn xác trên cả 2 nền tảng mà **không phải tắt kiểm tra chứng thư**.
- Sinh **chứng thư riêng cho từng thiết bị** (`dk-01.crt`/`dk-01.key`, `CN=dk-01`, `extendedKeyUsage = clientAuth`). Tuyệt đối không dùng chung khóa/chứng thư cho nhiều thiết bị.

#### Tích hợp mTLS & NTP Non-Blocking trên `ESP32-DevKit` (`src/main.cpp`)

- Sử dụng **`WiFiClientSecure`** thay cho `WiFiClient`, nạp đủ 3 thành phần:
  - `secureClient.setCACert(CA_CERT)` (xác minh broker thật, chống tấn công MITM / broker giả mạo - **tuyệt đối không gọi `setInsecure()`**).
  - `secureClient.setCertificate(DEVICE_CERT)` và `secureClient.setPrivateKey(DEVICE_KEY)` (chứng minh danh tính thiết bị).
  - `secureClient.setTimeout(5)` (`MQTT_SOCK_TO_SEC = 5s`): đủ thời gian cho phép toán bắt tay mTLS RSA-4096/2048 nhưng vẫn nhỏ hơn Hardware Watchdog (`10s`).
- **Đồng bộ thời gian NTP Non-Blocking:** Sau khi có WiFi, ESP32 gọi `configTime(0, 0, "pool.ntp.org", "time.google.com")` và kiểm tra `time(nullptr) >= 1700000000L` trong `maintainNetwork()` mà không chặn vòng an toàn 1s, đảm bảo kiểm tra chính xác `notBefore`/`notAfter` của chứng thư X.509.

#### Quy trình 5 bước thêm thiết bị mới (ví dụ `dk-02`)

1. Đăng nhập tài khoản `ADMIN` trên React PWA → `/devices` → đăng ký `device_id = dk-02` (`CONTROLLER`).
2. Chạy `./infra/mosquitto/init-certs.sh <IP_LAN> dk-02` (tự giữ nguyên `ca.crt`/`ca.key` cũ, sinh riêng `dk-02.crt`/`dk-02.key` có `CN=dk-02`) → `sudo docker compose restart mosquitto`.
3. Cập nhật `DEVICE_ID`, `DEVICE_CERT`, `DEVICE_KEY` trong `esp32-firmware/esp32-devkit/include/secrets.h` (giữ nguyên `CA_CERT`, không cần sửa `main.cpp` hay `acl_file`) → nạp firmware qua PlatformIO.
4. Kết nối điện thoại vào AP `FireDetector-Setup` (`192.168.4.1`) để cấu hình WiFi (non-blocking `WiFiManager`).
5. Xác nhận LED xanh `GPIO2` sáng liên tục (sau 60s warmup) và thiết bị `dk-02` hiển thị `ONLINE` trên Dashboard.

---

### 2.3. Gia cố Backend REST API & Quản lý bí mật

- **JWT & Refresh Token Rotation (`backend-app/src/auth/` & `frontend-app/src/api/`):**
  - **Access Token (JWT `HS256`):** Thời hạn ngắn mặc định **`900s` (15 phút)** (`JWT_ACCESS_EXPIRATION`), ký qua `@nestjs/jwt`, xác minh đầy đủ chữ ký, `exp`, `iss = fire-detector-api`, `aud = fire-detector-pwa` và `jti` (UUID v4). Trên React PWA, Access Token **chỉ lưu trong RAM** (bỏ hẳn `localStorage` để chống XSS đánh cắp).
  - **Refresh Token (`HttpOnly` Cookie):** Token ngẫu nhiên `48 bytes`, chỉ lưu mã băm **`SHA-256`** trong bảng `refresh_tokens`, gửi qua cookie `fd_refresh_token` (`HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, `Secure` cấu hình theo `COOKIE_SECURE`, hạn mặc định `7 ngày`).
  - **Xoay vòng & Thu hồi (Rotation & Reuse Detection):** Mỗi lần `POST /api/auth/refresh` sẽ thu hồi token cũ và cấp cặp mới; nếu phát hiện tái sử dụng token đã thu hồi thì lập tức thu hồi **toàn bộ phiên đang hoạt động** của tài khoản đó. Tự động thu hồi khi `POST /api/auth/logout`, đổi mật khẩu (cấp lại cookie mới cho phiên hiện tại), hoặc khi ADMIN khóa tài khoản (`is_active = false`).
  - Phân quyền RBAC toàn cục bằng `JwtAuthGuard` và `RolesGuard` (`401 Unauthorized` khi thiếu/sai token; `403 Forbidden` khi sai vai trò `OPERATOR` gọi API `ADMIN`).
- **Đổi mật khẩu mặc định (`POST /api/auth/change-password`):**
  - Cho phép người dùng (đặc biệt tài khoản `admin` khởi tạo ban đầu) đổi mật khẩu an toàn: xác minh `current_password` bằng `bcrypt.compare`, yêu cầu `new_password >= 6` ký tự và khác mật khẩu cũ.
- **Chống Brute-Force & Spam (`@nestjs/throttler`):**
  - Giới hạn toàn cục: **`120 requests / phút`** mỗi IP.
  - Siết riêng **`5 requests / phút`** cho `POST /api/auth/login` và `POST /api/auth/change-password`.
  - Siết riêng **`20 requests / phút`** cho `POST /api/devices/:id/commands`.
  - Lỗi vượt ngưỡng (`429 Too Many Requests`) được chuẩn hóa qua `HttpExceptionFilter` về `{"error":{"code":"TOO_MANY_REQUESTS","message":"..."}}`.
- **HTTP Security Headers (`helmet`):** Bật `app.use(helmet())` trong `backend-app/src/main.ts` và kiểm soát CORS chặt theo biến `CORS_ORIGINS`.
- **Tách biệt & bảo vệ thông tin bí mật (`.gitignore`):**
  - Toàn bộ tệp nhạy cảm không bao giờ lưu trên Git: `.env`, `secrets/` (Firebase Service Account JSON), `infra/mosquitto/config/password_file`, `infra/mosquitto/certs/`, `esp32-firmware/esp32-devkit/include/secrets.h`, cùng `dist/`, `node_modules/`, `build/`.
- **Phân vùng mạng triển khai:** Chỉ đưa duy nhất cổng HTTP của Backend/PWA ra ngoài qua HTTPS Tunnel (`Tailscale Funnel` hoặc `Cloudflare Tunnel`) để phục vụ Web Push trên di động; giữ PostgreSQL (`127.0.0.1:5432`) và Mosquitto `1883` (`127.0.0.1:1883`) nội bộ tuyệt đối, chỉ mở MQTTS `8883` trong LAN.

---

### 2.4. Đối chiếu OWASP IoT Top 10 (2018) & Danh mục kiểm tra bàn giao (IT4735 Mục 4.5.5)

#### A. Bảng đối chiếu OWASP IoT Top 10 – 2018

|   Mã    | Nhóm điểm yếu OWASP                     | Biện pháp đã áp dụng trong hệ thống                                                                                                                                                                                                              |                         Trạng thái                         |
| :-----: | :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------: |
| **I1**  | Mật khẩu yếu, dễ đoán hoặc viết cứng    | Băm `bcrypt`, có API `POST /api/auth/change-password` đổi mật khẩu mặc định; ESP32 dùng chứng thư mTLS riêng (`dk-01`) thay cho mật khẩu chung; tách secrets ra `.env`/`secrets.h` (`.gitignore`); Rate Limit 5 lần/phút chống brute-force login |                        **Đã xử lý**                        |
| **I2**  | Dịch vụ mạng thiếu an toàn              | Đóng hoàn toàn cổng `1883` và `5432` ra ngoài (chỉ bind `127.0.0.1`); ESP32 không mở Telnet/SSH/HTTP thường trực (cổng AP `WiFiManager` tự đóng sau 3 phút và chỉ mở lại khi giữ nút vật lý `GPIO33` 5s ở trạng thái `NORMAL`)                   |                        **Đã xử lý**                        |
| **I3**  | Giao diện hệ sinh thái thiếu an toàn    | JWT xác minh `iss`/`aud`/`exp`/`jti` + RBAC 2 vai trò (`ADMIN`/`OPERATOR`); validate chặt đầu vào bằng `class-validator` DTO + `ValidationPipe({ whitelist: true })`; `helmet()` + Rate Limiting                                                 |                        **Đã xử lý**                        |
| **I4**  | Thiếu cơ chế cập nhật an toàn           | Hiện nạp firmware cục bộ qua USB (PlatformIO), chưa mở OTA không xác thực ra mạng                                                                                                                                                                | **Rủi ro còn lại** _(định hướng OTA ký số + chống hạ cấp)_ |
| **I5**  | Dùng thành phần lỗi thời                | Sử dụng phiên bản mới nhất được hỗ trợ: PostgreSQL 17, Mosquitto 2, Node.js 24, NestJS 12, React 19, Vite 8                                                                                                                                      |                        **Đã xử lý**                        |
| **I6**  | Bảo vệ quyền riêng tư không đầy đủ      | Không thu thập dữ liệu định danh thừa; tự động xóa `sensor_readings` cũ hơn 30 ngày (`@Cron` 3h sáng mỗi ngày); vô hiệu hóa `fcm_tokens` khi đăng xuất                                                                                           |                        **Đã xử lý**                        |
| **I7**  | Truyền và lưu trữ dữ liệu thiếu an toàn | Bật **MQTTS TLS 1.2 + mTLS (`8883`)** giữa ESP32 ↔ Mosquitto (không `setInsecure()`); **HTTPS** (Tunnel) cho PWA ↔ Backend; không lưu mật khẩu dạng rõ                                                                                           |                        **Đã xử lý**                        |
| **I8**  | Thiếu quản lý thiết bị                  | Có bảng `devices` + màn hình quản trị `/devices` (thêm/xóa thiết bị); giám sát `ONLINE`/`OFFLINE` qua LWT + quét timeout 90s; mỗi thiết bị có chứng thư riêng để thu hồi độc lập                                                                 |                    **Đã xử lý cơ bản**                     |
| **I9**  | Cấu hình mặc định thiếu an toàn         | Fail-safe boot (bơm/còi/LED luôn `OFF`), `allow_anonymous false`, `require_certificate true`, `CORS` giới hạn origin, `helmet()` bật mặc định                                                                                                    |                        **Đã xử lý**                        |
| **I10** | Thiếu gia cố vật lý                     | Không bật Secure Boot / Flash Encryption (ghi eFuse không đảo ngược - theo khuyến cáo học phần không ghi eFuse trên bo mạch học tập)                                                                                                             |    **Rủi ro còn lại** _(trình bày trong hồ sơ rủi ro)_     |

#### B. Danh mục kiểm tra 12 mục trước khi bàn giao (IT4735 Mục 4.5.5)

|  #  | Hạng mục kiểm tra                                            |         Trạng thái          | Bằng chứng / Lý do                                                                                                                                         |
| :-: | :----------------------------------------------------------- | :-------------------------: | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
|  1  | Đổi toàn bộ mật khẩu mặc định                                |         **Đã làm**          | Hỗ trợ đổi qua `init-passwords.sh`, `.env`, và `POST /api/auth/change-password`                                                                            |
|  2  | Mỗi thiết bị có danh tính riêng, không dùng chung khóa/token |         **Đã làm**          | Mỗi ESP32 có cặp `*.crt`/`*.key` riêng (`CN = device_id`) khớp `acl_file` `fire/%u/...`                                                                    |
|  3  | Toàn bộ kênh truyền dữ liệu đã bật mã hóa                    |         **Đã làm**          | ESP32 ↔ Mosquitto qua **MQTTS `:8883`**, PWA ↔ Backend qua **HTTPS Tunnel**; `:1883` chỉ bind `127.0.0.1`                                                  |
|  4  | Thiết bị xác minh chứng thư máy chủ (không `setInsecure()`)  |         **Đã làm**          | `secureClient.setCACert(CA_CERT)` + đồng bộ NTP non-blocking trong `src/main.cpp`                                                                          |
|  5  | Không còn thông tin bí mật trong mã nguồn / Git              |         **Đã làm**          | `.gitignore` chặn `.env`, `secrets/`, `password_file`, `infra/mosquitto/certs/`, `include/secrets.h`                                                       |
|  6  | API có xác thực và phân quyền rõ ràng                        |         **Đã làm**          | `JwtAuthGuard` (`iss`/`aud`/`exp`/`jti`) + `RolesGuard` (`ADMIN`/`OPERATOR`) + unit tests                                                                  |
|  7  | Đóng mọi cổng và dịch vụ mạng không cần thiết                |         **Đã làm**          | `docker-compose.yml` chỉ expose `127.0.0.1:5432`, `127.0.0.1:1883`, `0.0.0.0:8883`                                                                         |
|  8  | Cơ chế cập nhật firmware từ xa có ký số & quay lui           |        **Chưa làm**         | Ngoài phạm vi đồ án môn học (nạp trực tiếp qua USB; ghi nhận trong hướng phát triển)                                                                       |
|  9  | Danh sách tài sản thiết bị (vị trí, firmware, chứng thư)     |      **Làm một phần**       | Có bảng `devices` (`device_id`, `zone_code`, `status`) + `fw` trong bản tin `status`; chưa lưu lịch hết hạn cert trong DB                                  |
| 10  | Ghi nhật ký truy cập và thao tác quản trị                    |      **Làm một phần**       | Có log Mosquitto (`log_type all`), bảng `device_commands` lưu `issued_by_user_id`, log NestJS; chưa tách bảng `audit_logs` riêng                           |
| 11  | Xác định thời hạn lưu trữ và cơ chế xóa dữ liệu              |         **Đã làm**          | Cron job `@Cron(EVERY_DAY_AT_3AM)` tự động xóa `sensor_readings` cũ hơn 30 ngày                                                                            |
| 12  | Căn cứ pháp lý & quyền xóa dữ liệu cá nhân                   | **Không áp dụng trực tiếp** | Hệ thống chỉ thu thập số liệu cảm biến môi trường (lửa/khói/gas) trong phòng lab; tài khoản người dùng có quyền quản trị & thu hồi FCM token khi đăng xuất |

#### C. Bảng rủi ro còn lại & hướng nâng cấp sản xuất (Production)

- **Bảo vệ khóa riêng trên ESP32 (Mục 4.4.4.5 - Slide 59):** Hiện tại khóa `DEVICE_KEY` nằm trong `include/secrets.h` (Mức 1 - phù hợp đồ án). Khi sản xuất thương mại cần chuyển sang **Mức 2** (lưu chứng thư trên phân vùng LittleFS/NVS có bật **Flash Encryption** + **Secure Boot v2**) hoặc **Mức 3** (dùng chip phần tử bảo mật rời như `ATECC608A`).
- **Xác thực 2 lớp (2FA TOTP) & Audit Log bền vững:** Có thể bổ sung TOTP (RFC 6238) cho tài khoản `ADMIN` và bảng `audit_logs` append-only khi triển khai thực tế quy mô lớn.

---

## 3. Course Project Acceptance & Security Test Cases

### 3.1. Functional & Edge-Safety Tests (`TC-01`..`TC-08`)

|    ID     | Test Scenario                                                              | Expected Result                                                                                              |
| :-------: | :------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| **TC-01** | Trigger flame sensor for `5s` while **WiFi is disconnected**               | Enters `ALARM_FIRE`: Buzzer ON, solid LED ON, Water Pump ON autonomously                                     |
| **TC-02** | Flick lighter briefly for `1–2s` (`< confirm_cycles_n`)                    | Counter resets to `0`; stays `NORMAL` with zero false alarm                                                  |
| **TC-03** | Remove flame during `ALARM_FIRE`                                           | After `5s` clear + `pump_hold_sec` (`5s`), pump/buzzer/LED turn OFF and state returns to `NORMAL`            |
| **TC-04** | Apply unlit gas to MQ-6 for `5s` (after 60s `mq_warmup`)                   | Enters `ALARM_GAS`: Buzzer & fast LED ON, **Water Pump stays strictly OFF**                                  |
| **TC-05** | Sustain flame past `max_pump_duration_sec` (`60s`) or press physical `RST` | At `60s`: pump cuts off (`pump_limit = true`), buzzer stays ON. On `RST`: pump & buzzer immediately boot OFF |
| **TC-06** | Trigger fire with WiFi & Internet active; tap mobile push; then log out    | `incidents` row created, **1 FCM push** received, tap opens `/incidents/{id}`; logout stops pushes           |
| **TC-07** | Click `"Pump On (15s)"` on React PWA in `NORMAL`                           | Shows `PENDING` → `EXECUTED` → badge turns `PUMP ON` from telemetry → auto-off after `15s` on ESP32          |
| **TC-08** | Click `"Pump On"` during `ALARM_GAS` or while ESP32 is unplugged           | In `ALARM_GAS`: `REJECTED (GAS_HAZARD)`. Unplugged: `409` or `TIMEOUT (10s)`; UI never shows false `PUMP ON` |

### 3.2. Security Verification Tests (`SEC-01`..`SEC-03` - Bài tập `4.1` & `4.3`)

|     ID     | Security Test Scenario                                                                                                      | Expected Result                                                                                                               |
| :--------: | :-------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **SEC-01** | Kết nối `mosquitto_pub` cổng `8883`: (a) đủ `--cafile`, `--cert`, `--key`; (b) thiếu `--cert`/`--key`                       | (a) Gửi thành công và Backend nhận bản tin; (b) Broker từ chối bắt tay TLS (`certificate required`)                           |
| **SEC-02** | Bắt gói tin bằng **Wireshark** trên cổng `8883` khi ESP32 gửi `telemetry`/`cmd`                                             | Chỉ thấy TLSv1.2 Handshake & `Application Data` đã mã hóa; không đọc được topic, payload JSON hay thông tin xác thực          |
| **SEC-03** | Gọi sai `POST /api/auth/login` quá 5 lần/phút; gọi `POST /api/auth/change-password`; gọi `/api/users` bằng token `OPERATOR` | Lần thứ 6 trả `429 TOO_MANY_REQUESTS`; đổi mật khẩu thành công (mật khẩu cũ hết hiệu lực); `OPERATOR` bị chặn `403 FORBIDDEN` |
