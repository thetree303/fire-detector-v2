# 07. XỬ LÝ LỖI, BẢO MẬT, TRIỂN KHAI & KIỂM THỬ NGHIỆM THU (OPS, SECURITY & QA)
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Toàn bộ Mục 12, Mục 13.2, Toàn bộ Mục 14, Mục 15.2 và Phụ lục A; xem an toàn phần cứng Mục 13.1 tại `docs/02_FIRMWARE_ESP32_DEVKIT.md`)*

---

## 12. Error Handling and Recovery (Xử lý lỗi và phục hồi)

Mọi tình huống bất thường đều có thành phần chịu trách nhiệm rõ ràng và tuân thủ nguyên tắc: **sự cố ở tầng mạng/máy chủ không bao giờ vô hiệu hóa khả năng bảo vệ tại chỗ của ESP32-DevKit**.

|   #    | Tình huống lỗi / bất thường                                             | Hành vi mong muốn và cơ chế phục hồi                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Thành phần xử lý                        |
| :----: | :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- |
| **1**  | **ESP32 mất kết nối với Backend / WiFi / Mosquitto**                    | Vòng lặp đọc cảm biến, xác nhận cháy và điều khiển còi/bơm **tiếp tục chạy bình thường**. Bản tin `telemetry` bị bỏ qua. Mọi sự cố mới hoặc cập nhật sự cố được gộp theo `event_id` vào **hàng đợi vòng 10 ô trong NVS**. Tác vụ mạng tự kết nối lại theo backoff `1s → 60s`; khi kết nối lại sẽ đẩy tuần tự hàng đợi NVS lên Broker và xóa từng ô sau khi nhận `PUBACK`.                                                                                                                                          | `ESP32-DevKit`                          |
| **2**  | **Backend dừng hoạt động (Mosquitto vẫn chạy)**                         | ESP32 vẫn hoạt động và publish bình thường tới Mosquitto. Nhờ Backend đăng ký MQTT với `clean_session = false` và Mosquitto bật `persistence true`, các bản tin `event` (QoS 1) được giữ lại tại Broker (tối đa 1.000 bản tin). Khi Backend khởi động lại, Backend nhận bù toàn bộ sự kiện, lưu DB và đẩy cảnh báo qua FCM HTTP v1 API kèm mốc giờ gốc. Trong lúc Backend tắt, React PWA báo mất kết nối máy chủ.                                                                                                  | `Mosquitto`, `Backend`                  |
| **3**  | **Database (PostgreSQL) không khả dụng**                                | Các REST API trả `503 Service Unavailable`. Với bản tin `event` nhận từ MQTT khi DB đang lỗi, Backend thử ghi lại tối đa 3 lần (cách nhau `1s, 3s, 5s`); nếu vẫn lỗi thì giữ bản tin trong hàng đợi bộ nhớ tạm giới hạn (tối đa 100 sự kiện) và tạm ngắt kết nối MQTT client cho đến khi DB sống lại để Mosquitto giữ hộ các bản tin tiếp theo. Còi và bơm trên ESP32 hoàn toàn không bị ảnh hưởng.                                                                                                                | `Backend`                               |
| **4**  | **FCM HTTP v1 API lỗi, mất Internet hoặc Token hết hạn**                | Giao dịch lưu sự cố vào PostgreSQL đã hoàn tất trước đó nên người dùng mở React PWA trong mạng nội bộ vẫn thấy cảnh báo ngay. Job nền gửi tin tự động thử lại theo lịch backoff 5 bước (`5s → 15 phút`) đối với lỗi mạng/`5xx`/`429`. Với các token chết trả về `404 UNREGISTERED` / `400 INVALID_ARGUMENT`, Backend tự động đặt `fcm_tokens.is_active = FALSE` để dọn sạch mà không làm ảnh hưởng các thiết bị hợp lệ khác của người dùng.                                                                        | `Backend`                               |
| **5**  | **Cảm biến bị đứt dây, chập mạch hoặc trả dữ liệu vô lý**               | Khi giá trị ADC kẹt ở `0` hoặc `4095` liên tục 10 chu kỳ (`10 giây`), ESP32 đánh dấu cảm biến đó bị lỗi: đặt bộ đếm xác nhận về `0`, loại khỏi phép xét ngưỡng, gửi giá trị `null` kèm mã lỗi trong mảng `faults`. Nếu lỗi cảm biến lửa (`FLAME_SENSOR`), bơm tự động bị vô hiệu hóa để tránh phun nước nhầm nhưng cảnh báo khói/gas vẫn hoạt động; Backend gửi ngay thông báo `DEVICE_FAULT` tới `ADMIN`. Tự động phục hồi khi đọc được 10 chu kỳ hợp lệ liên tiếp.                                               | `ESP32-DevKit`, `Backend`               |
| **6**  | **ESP32 khởi động lại đột ngột (mất điện, sụt áp brown-out, Watchdog)** | Ngay dòng lệnh đầu tiên của `setup()`, cấu hình GPIO để **ngắt toàn bộ relay bơm, còi và đèn LED**, khởi tạo trạng thái `NORMAL` và bắt đầu 60 giây `mq_warmup`. Không khôi phục trạng thái bật bơm cũ. Nếu trong NVS còn `open_event_id` từ trước khi sập nguồn, ESP32 đẩy một bản tin đóng sự cố cũ (`close_reason = "DEVICE_REBOOT"`) vào hàng đợi NVS. Nếu hiện trường thực sự vẫn còn lửa, hệ thống đếm xác nhận lại đủ `N` chu kỳ mới rồi mới mở sự cố mới và bật bơm.                                       | `ESP32-DevKit`                          |
| **7**  | **Lệnh điều khiển máy bơm không thực thi được**                         | Nếu vi phạm an toàn (đang `ALARM_GAS`, đang `LOCKOUT`, hết hạn), ESP32 trả ngay `cmd/ack` với `result = "REJECTED"` kèm mã lý do. Nếu gói tin thất lạc làm quá 10 giây không có phản hồi, job nền Backend chuyển lệnh sang `TIMEOUT` và **không tự gửi lại** (tránh bơm bật bất ngờ lúc sau). React PWA thông báo lệnh thất bại/quá hạn và giữ nguyên hiển thị trạng thái máy bơm theo `telemetry`.                                                                                                                | `ESP32-DevKit`, `Backend`, `React PWA`  |
| **8**  | **Thiết bị mất kết nối trong khi đang có cảnh báo cháy**                | Tại hiện trường, ESP32 vẫn tiếp tục chu trình bơm, giữ bơm, nghỉ/bơm lại hoặc chuyển về `COOLDOWN`/`NORMAL` độc lập. Trên máy chủ, khi nhận LWT `offline` hoặc quá 90 giây không có bản tin mới, Backend chuyển thiết bị sang `OFFLINE`, **giữ sự cố ở trạng thái `OPEN`**, hiển thị cảnh báo đỏ trên React PWA và đẩy thông báo khẩn `DEVICE_OFFLINE_ALARM` tới **tất cả người dùng**. Khi có mạng lại, bản tin `event` trong NVS sẽ cập nhật/đóng sự cố chính xác.                                               | `ESP32-DevKit`, `Backend`               |
| **9**  | **Backend hoặc ESP32 nhận dữ liệu / lệnh trùng lặp**                    | - Bản tin `event` trùng/cũ: Backend bỏ qua khi `incoming.rev <= db.rev`.<br/>- Lệnh `cmd` phát lại ở tầng MQTT: ESP32 đối chiếu danh sách 8 `command_id` vừa xử lý, chỉ trả lại `cmd/ack` cũ mà không bật lại bơm.<br/>- Người dùng bấm đúp nút trên React PWA: chỉ mục duy nhất `WHERE status = 'PENDING'` chặn ngay với mã `409 COMMAND_IN_PROGRESS`.<br/>- Ảnh gửi trùng: `UNIQUE (event_id, sequence_no)` trả `200 {"duplicate": true}`.<br/>- Thông báo trùng: `UNIQUE (user_id, dedupe_key)` bỏ qua an toàn. | `Backend`, `PostgreSQL`, `ESP32-DevKit` |
| **10** | **Firmware bị treo vòng lặp**                                           | Kích hoạt Hardware Task Watchdog Timer (`10 giây`) trên ESP32; nếu tác vụ điều khiển bị treo không reset watchdog, chip tự động khởi động lại về trạng thái an toàn mặc định (mục #6).                                                                                                                                                                                                                                                                                                                             | `ESP32-DevKit`                          |

---

## 13.2. Bảo mật hệ thống ở mức phù hợp đồ án

- **Xác thực, phân quyền và quản lý phiên thông báo:** Mật khẩu băm bằng `bcrypt`/`argon2`; khóa đăng nhập tạm thời 15 phút nếu sai mật khẩu 5 lần liên tiếp; mọi API cấu hình/quản trị đều kiểm tra vai trò `ADMIN` tại Backend. Khi đăng nhập trên thiết bị dùng chung, API `POST /api/fcm-tokens` tự động chuyển quyền sở hữu token sang tài khoản mới và `DELETE /api/fcm-tokens` thu hồi token ngay khi đăng xuất để tránh rò rỉ cảnh báo giữa các tài khoản.
- **Xác thực và cô lập thiết bị IoT:** Tắt kết nối ẩn danh trên Mosquitto (`allow_anonymous false`); mỗi thiết bị có mật khẩu riêng và bị giới hạn topic bằng `acl_file` theo mẫu `%u`. Token upload ảnh của ESP32-CAM chỉ lưu bản băm `SHA-256`, giới hạn kích thước body `<= 200 KB`, kiểm tra định dạng JPEG và tự sinh tên file lưu trữ trên máy chủ để chống tấn công Path Traversal.
- **Quản lý thông tin nhạy cảm:** Đường dẫn tệp khóa `FIREBASE_SERVICE_ACCOUNT_PATH` (tệp JSON Service Account của Firebase Admin SDK), `JWT_SECRET`, `DATABASE_URL` và mật khẩu MQTT của Backend được truyền qua biến môi trường; cả tệp `.env` lẫn tệp JSON Service Account đều phải đưa vào `.gitignore`, tuyệt đối không commit lên Git. _(Lưu ý: `firebaseConfig` và `vapidKey` phía client trong React PWA là khóa định danh công khai theo thiết kế chuẩn của Firebase Web Push, không có quyền gửi thông báo)._
- **Bảo mật đường truyền và phân tách mạng người dùng – mạng thiết bị:**
  - Giao diện **React PWA** và nhóm endpoint `/api` người dùng được xuất bản qua **HTTPS hợp lệ** (dùng **Tailscale Funnel** hoặc **Cloudflare Tunnel**) nhằm đáp ứng yêu cầu bắt buộc của trình duyệt đối với Service Worker và Web Push API, đồng thời mã hóa JWT/mật khẩu khi truy cập từ điện thoại.
  - Các thiết bị biên (`ESP32-DevKit`, `ESP32-CAM`) chỉ giao tiếp với `Mosquitto (:1883)` và `/device-api (:8080)` **bên trong mạng LAN nội bộ** (phù hợp giới hạn RAM của ESP32-CAM khi gửi ảnh JPEG). Tuyệt đối **không mở cổng `:1883` ra Internet**, và middleware của Backend chặn mọi request tới `/device-api` đi qua đường hầm công cộng (chỉ chấp nhận kết nối trực tiếp từ dải IP nội bộ LAN).

---

## 14. Deployment Architecture (Kiến trúc triển khai)

Toàn bộ phần mềm máy chủ được triển khai gọn trên **một máy tính cá nhân (Laptop/PC) hoặc Raspberry Pi** kết nối cùng bộ phát WiFi 2.4 GHz với mạch ESP32, kèm một tiến trình đường hầm HTTPS nhẹ (`Tailscale Funnel` hoặc `cloudflared`) phục vụ React PWA.

```mermaid
flowchart TB
    subgraph WIFI_LAN ["Mạng WiFi 2.4 GHz / LAN nội bộ (Phòng Lab / Khu vực Demo)"]
        direction TB
        ROUTER["WiFi Router / Access Point (Cấp IP cố định theo MAC cho Máy chủ)"]

        subgraph HOST ["Máy chủ đơn (Laptop / Mini PC / Raspberry Pi)"]
            direction TB
            MOSQ["Eclipse Mosquitto - TCP :1883 (LAN only)"]
            APP["Backend + Static React PWA - HTTP :8080 (LAN)"]
            TUNNEL["HTTPS Tunnel Agent (Tailscale Funnel / Cloudflare Tunnel)"]
            PG[("PostgreSQL - TCP :5432 (127.0.0.1 only)")]
            STORAGE[("Thư mục ảnh cục bộ ./data/images")]

            MOSQ <-->|"127.0.0.1:1883"| APP
            APP <-->|"127.0.0.1:5432"| PG
            APP <--> STORAGE
            TUNNEL <-->|"Proxy / và /api tới 127.0.0.1:8080"| APP
        end

        DEVKIT["ESP32-DevKit (Cảm biến + Còi + Đèn + Relay Bơm)"]
        CAM["ESP32-CAM - P2 (Camera + Thẻ MicroSD)"]

        DEVKIT <-->|"UART 3 dây (TX, RX, GND)"| CAM
        ROUTER --- HOST
        ROUTER --- DEVKIT
        ROUTER --- CAM

        DEVKIT <-->|"MQTT :1883 (LAN)"| MOSQ
        CAM -->|"MQTT :1883 (status - LAN)"| MOSQ
        CAM -->|"HTTP :8080 (/device-api POST ảnh - LAN)"| APP
    end

    INTERNET(("Internet"))
    FCM_CLOUD["Firebase Cloud Messaging (fcm.googleapis.com:443)"]
    NTP_SRV["NTP Server (pool.ntp.org:123)"]
    PWA_CLIENT["React PWA trên Điện thoại / Laptop (Service Worker + Web Push)"]

    ROUTER -.->|"Đường ra Internet"| INTERNET
    TUNNEL <-->|"Outbound HTTPS Tunnel (:443)"| INTERNET
    INTERNET <-->|"HTTPS hợp lệ (PWA + /api)"| PWA_CLIENT
    APP -->|"HTTPS Outbound (OAuth 2.0)"| FCM_CLOUD
    FCM_CLOUD -->|"Web Push Notification"| PWA_CLIENT
    DEVKIT -.->|"UDP :123"| NTP_SRV
    CAM -.->|"UDP :123"| NTP_SRV
    INTERNET --- FCM_CLOUD
    INTERNET --- NTP_SRV
```

**Cấu hình vận hành thực tế:**

- **Đóng gói máy chủ:** Chạy trực tiếp hoặc dùng `docker-compose.yml` gồm `postgres`, `mosquitto`, `backend` (phục vụ luôn bản build tĩnh `dist/` của React PWA kèm `manifest.webmanifest` và `firebase-messaging-sw.js` ở gốc `/`) và `tunnel` (`cloudflared` hoặc `tailscale funnel`). PostgreSQL chỉ bind `127.0.0.1:5432`, Mosquitto chỉ lắng nghe trong mạng LAN `:1883`.
- **Cấu hình `mosquitto.conf` tối thiểu:**
  ```text
  listener 1883 0.0.0.0
  allow_anonymous false
  password_file /mosquitto/config/password_file
  acl_file /mosquitto/config/acl_file
  persistence true
  persistence_location /mosquitto/data/
  max_queued_messages 1000
  ```
- **Biến môi trường của Backend:** `PORT=8080`, `DATABASE_URL`, `MQTT_BROKER_URL=mqtt://localhost:1883`, `MQTT_USERNAME=backend`, `MQTT_PASSWORD`, `JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT_PATH=./secrets/firebase-service-account.json`, `IMAGE_STORAGE_DIR=./data/images`, `PUBLIC_PWA_URL=https://<ten-mien-tunnel>`, `INIT_ADMIN_USER`, `INIT_ADMIN_PASSWORD`.
- **Biến môi trường lúc build React PWA (`Vite`):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_VAPID_KEY`.

---

## 15.2. Danh sách kịch bản kiểm thử nghiệm thu (Acceptance Test Cases)

|    Mã     | Kịch bản kiểm thử                                                                                                        | Kết quả mong đợi                                                                                                                                                                                              |
| :-------: | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **TC-01** | Đưa ngọn lửa thử nghiệm vào cảm biến lửa trong khi **đã tắt WiFi Router**                                                | Sau đúng `confirm_cycles_n` giây: chuyển `ALARM_FIRE`, còi kêu, đèn sáng liên tục, máy bơm bật                                                                                                                |
| **TC-02** | Quét nhanh tia lửa / đèn chiếu qua cảm biến lửa trong `1–2 giây` rồi rút ra                                              | Bộ đếm tăng rồi tự về `0`; hệ thống giữ nguyên `NORMAL`, **không** báo động giả                                                                                                                               |
| **TC-03** | Dập tắt ngọn lửa đang cháy                                                                                               | Sau `CLEAR_CYCLES` (5s), bơm chạy thêm `pump_hold_sec` (10s) rồi tắt, chuyển sang `COOLDOWN` (60s) rồi về `NORMAL`                                                                                            |
| **TC-04** | Xả khí gas bật lửa (không châm lửa) vào cảm biến MQ-6 đủ `N` giây                                                        | Chuyển `ALARM_GAS`, còi và đèn bật, gửi cảnh báo gas; **máy bơm tuyệt đối không bật**                                                                                                                         |
| **TC-05** | Giữ ngọn lửa kéo dài vượt quá 3 lượt `max_pump_duration_sec`                                                             | Bơm chạy và nghỉ xen kẽ đúng 3 lượt rồi ngắt sang `LOCKOUT`, gửi mã lỗi `PUMP_LIMIT`, còi vẫn kêu                                                                                                             |
| **TC-06** | Gây cháy khi mất WiFi, đợi đám cháy kết thúc, sau đó cấp lại WiFi                                                        | CSDL ghi nhận đúng 1 sự cố đã đóng với `peak_flame`, `started_at`, `closed_at` chính xác; điện thoại cài React PWA nhận đủ thông báo báo cháy và thông báo kết thúc qua FCM, không bị lặp                     |
| **TC-07** | Đang `ALARM_FIRE` và bơm đang chạy thì nhấn nút `RST` trên ESP32-DevKit                                                  | Bơm và còi tắt ngay lập tức lúc khởi động; sự cố cũ được đóng với `DEVICE_REBOOT`; không tự bật lại bơm nếu lửa đã tắt                                                                                        |
| **TC-08** | Cảm biến duy trì vượt ngưỡng liên tục 3 phút (khi có Internet, đóng nền React PWA); chạm vào thông báo rồi thử đăng xuất | Điện thoại chỉ nhận **đúng 1 thông báo đẩy FCM** lúc mới xác nhận; chạm thông báo mở thẳng `/incidents/{event_id}`; sau khi bấm Đăng xuất (`DELETE /api/fcm-tokens`), thiết bị đó không còn nhận cảnh báo nữa |
| **TC-09** | Ngắt Internet của máy chủ (giữ LAN), gây báo động cháy, 2 phút sau cắm lại Internet                                      | Mở React PWA qua IP nội bộ vẫn thấy sự cố ngay lập tức; bản ghi `notifications` tự retry và đẩy Web Push qua FCM thành công ngay khi có Internet lại                                                          |
| **TC-10** | Bấm "Bật bơm 15s" trên React PWA khi hệ thống đang `NORMAL`                                                              | Nút lệnh hiện `PENDING` → nhận `ack` thành `EXECUTED` → nhãn bơm đổi sang `ĐANG BẬT` theo `telemetry` → sau 15s tự tắt                                                                                        |
| **TC-11** | Gửi lệnh `PUMP_ON` khi đang `ALARM_GAS` hoặc khi đã rút nguồn ESP32                                                      | Khi `ALARM_GAS`: ESP32 trả `REJECTED (GAS_HAZARD)`. Khi rút nguồn: API chặn `409` (nếu đã `OFFLINE`) hoặc chuyển `TIMEOUT` sau 10s; UI không bao giờ báo bơm đã bật                                           |
| **TC-12** | Rút dây tín hiệu analog của cảm biến lửa về mức kẹt biên `0` / `4095` quá 10 giây                                        | ESP32 gửi `flame = null`, thêm `"FLAME_SENSOR"` vào `faults`, không kích hoạt bơm giả; `ADMIN` nhận cảnh báo đẩy `DEVICE_FAULT`                                                                               |

---

## Phụ lục A. Các vấn đề kỹ thuật trọng tâm đã được chuẩn hóa trong thiết kế

|  #  | Bài toán kỹ thuật dễ gây lỗi khi làm đồ án                                                                                             | Giải pháp chuẩn hóa trong bản thiết kế này                                                                                                                                                                                                        |
| :-: | :------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|  1  | Trạng thái làm nóng cảm biến khí khóa toàn bộ hệ thống trong 60 giây đầu, làm bỏ lỡ đám cháy thật xảy ra ngay sau khi bật nguồn/reset  | Dùng cờ `mq_warmup` chỉ tạm bỏ qua MQ-2/MQ-6 trong 60 giây đầu, còn cảm biến lửa hồng ngoại vẫn bảo vệ ngay từ giây đầu tiên (Mục 7.2)                                                                                                            |
|  2  | Lệnh bật bơm thủ công và cơ chế bơm tự động xung đột nhau khi vừa thao tác tay trên app thì xảy ra cháy hoặc rò gas                    | Hợp nhất thành **một máy trạng thái máy bơm duy nhất** gồm 7 trạng thái (`IDLE`, `MANUAL_RUNNING`, `AUTO_RUNNING`, `AUTO_HOLD`, `AUTO_REST`, `OVERRIDE_HOLD`, `LOCKOUT`) với luật ưu tiên rõ ràng (Mục 8.2)                                       |
|  3  | Hành vi tắt còi (`SILENCE_ALARM` / nút vật lý) không đồng bộ với giao diện hoặc làm tắt nhầm bơm                                       | Tách cờ `alarm_silenced`: chỉ tắt tiếng còi, giữ nguyên đèn LED và bơm, phát ngay `telemetry` (`OUTPUT_CHANGE`), tự bật lại còi khi leo thang hoặc tái phát báo động; gửi kèm `UART: STOP` khi lùi từ `ALARM_FIRE` về `WARNING` (Mục 7.3, 8.2)    |
|  4  | Mất giá trị cảm biến đỉnh (`peak_*`) và mất thông báo khi sự cố mở rồi đóng hoàn toàn trong lúc đứt WiFi                               | Thiết kế `event` dạng **ảnh chụp tích lũy tự chứa** (`peak_flame/smoke/gas`, `alarm_seq`, `rev`) và gộp theo `event_id` trong 10 ô NVS; Backend so sánh `alarm_seq > db.alarm_count` nên đồng bộ bù vẫn phát đủ thông báo FCM (Mục 6.3, 6.6, 9.2) |
|  5  | Bản tin LWT thiếu phiên bản schema hoặc gói `status` retained cũ làm báo `ONLINE` giả khi khởi động lại máy chủ                        | Chuẩn hóa LWT thành `{"v": 1, "online": false}`; Backend không làm mới `last_seen_at` đối với gói tin có cờ MQTT `retain = true` (Mục 6.3)                                                                                                        |
|  6  | Trình duyệt điện thoại chặn Service Worker / FCM Web Push khi chạy HTTP nội bộ, hoặc lộ cổng thiết bị IoT khi mở đường hầm ra Internet | Dùng HTTPS Tunnel (`Tailscale Funnel` / `Cloudflare Tunnel`) chỉ cho React PWA và `/api`, đồng thời khóa cứng Mosquitto `:1883` và `/device-api` chỉ nhận kết nối nội bộ LAN (Mục 13.2, 14)                                                       |
|  7  | Một người dùng đăng nhập nhiều máy, đổi tài khoản trên cùng trình duyệt hoặc gỡ cài đặt PWA gây rác token FCM                          | Quản lý bảng `fcm_tokens` riêng: upsert chuyển chủ sở hữu khi đăng nhập, thu hồi khi đăng xuất và tự động đánh dấu `is_active = FALSE` ngay khi FCM trả mã `404 UNREGISTERED` (Mục 9.3, 10.2, 11.1)                                               |
|  8  | Từ chối cứng lệnh `PUMP_ON` khi ESP32 chưa có NTP làm hỏng điều khiển thủ công trong mạng LAN không có Internet                        | Chỉ kiểm tra `expires_at` trên ESP32 khi đồng hồ NTP đã hợp lệ; khi chưa có NTP, `clean_session = true` + kiểm tra thiết bị `ONLINE` + bộ đếm `millis()` vẫn đảm bảo an toàn (Mục 8.3)                                                            |
