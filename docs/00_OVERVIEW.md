# 00. TỔNG QUAN HỆ THỐNG, PHẠM VI & ĐIỀU HƯỚNG TÀI LIỆU

_(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Mục 1, 2, 3, 4.1, 5, 15.1)_

---

## Bảng mục lục điều hướng (Context Navigation Guide)

Để tối ưu hóa ngữ cảnh (context window) trong quá trình lập trình, tài liệu thiết kế hệ thống được tách thành **9 file chuyên biệt**. Luôn đọc file `docs/00_OVERVIEW.md` trước để nắm nguyên tắc cốt lõi, sau đó **chỉ nạp thêm các file liên quan trực tiếp đến tác vụ đang làm** theo bảng hướng dẫn dưới đây:

| File tài liệu                               | Nội dung chính bên trong                                                                                                                                                                                                                                                                                                             | Khi nào cần đọc file này?                                                                                                                                          |
| :------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`docs/00_OVERVIEW.md`** _(File hiện tại)_ | Mục tiêu, 4 nguyên tắc cốt lõi, Actors, FR (`P0`–`P3`), NFR, Giả định `A1`–`A9`, Tech Stack, Kiến trúc tổng thể & 3 luồng tách biệt, Phân định trách nhiệm & Ranh giới cấm, Lộ trình 6 giai đoạn                                                                                                                                     | Bắt đầu phiên làm việc mới; cần kiểm tra phạm vi yêu cầu, nguyên tắc an toàn biên (Edge-first) hoặc ranh giới trách nhiệm giữa các thành phần                      |
| **`docs/01_CONTRACTS_MQTT_AND_FCM.md`**     | Bảng giao thức (Mục 4.2), Xác thực thiết bị & Mosquitto `acl_file`, MQTT Topics/QoS/Retain/LWT, toàn bộ JSON Payloads chuẩn (`v: 1`), Chu kỳ gửi, Timestamp, Idempotency (Mục 6.1–6.6), Quy trình FCM HTTP v1, bảng `dedupe_key`, DB Outbox retry & Multi-device fan-out (Mục 9)                                                     | Code giao tiếp MQTT trên ESP32 hoặc Backend; cấu hình Mosquitto; xử lý đồng bộ/khử trùng lặp sự cố; tích hợp Firebase Admin SDK và job gửi Web Push FCM            |
| **`docs/02_FIRMWARE_ESP32_DEVKIT.md`**      | Phân biệt 6 cấp độ khái niệm, Anti-false-alarm, Máy trạng thái phát hiện cháy (`NORMAL`/`WARNING`/`ALARM_GAS`/`ALARM_FIRE`/`COOLDOWN`), Tham số & Hằng số bảo vệ, Sequence Diagram cháy (Mục 7), Phân quyền & Máy trạng thái bơm 7 trạng thái (Mục 8.1–8.2), An toàn phần cứng (Mục 13.1), BOM & Sơ đồ chân GPIO DevKit (Phụ lục B)  | Lập trình Firmware cho `ESP32-DevKit`, lắp mạch cảm biến/relay/còi/nút nhấn, kiểm tra logic lọc ADC, `mq_warmup`, giữ bơm, khóa `LOCKOUT` hoặc khóa bơm khi rò gas |
| **`docs/03_FIRMWARE_ESP32_CAM_P2.md`**      | Giao tiếp nội bộ UART `115200 8N1` (`START`/`STOP`/`ACK`/`ERR`), Thẻ nhớ MicroSD 1-bit, Quy tắc chụp burst & giới hạn dung lượng, HTTP POST tải ảnh nhị phân + retry backoff (Mục 6.7) và thông số phần cứng `ESP32-CAM` (Phụ lục B)                                                                                                 | Triển khai tính năng tùy chọn mức **P2** (Giai đoạn 6): lập trình Firmware `ESP32-CAM`, nối dây UART với DevKit hoặc viết API nhận ảnh `/device-api/*`             |
| **`docs/04_DATABASE_SCHEMA.md`**            | Sơ đồ ER Diagram Mermaid, thiết kế chi tiết **9 bảng PostgreSQL** (`users`, `fcm_tokens`, `devices`, `device_configs`, `sensor_readings`, `device_commands`, `incidents`, `incident_media`, `notifications`) kèm đầy đủ kiểu dữ liệu, `PK`/`FK`/`UQ`/`NN`/`CHECK`, Partial Unique Indexes và chiến lược dọn dữ liệu 30 ngày (Mục 10) | Viết SQL migration, định nghĩa ORM/Models/Queries trong Backend, kiểm tra ràng buộc toàn vẹn dữ liệu và khóa chống trùng lặp                                       |
| **`docs/05_BACKEND_API_AND_JOBS.md`**       | Vòng đời lệnh `device_commands`, xử lý `TIMEOUT` & `expires_at`, Sequence Diagram điều khiển (Mục 8.3), toàn bộ đặc tả REST API `/api/*` và `/device-api/*` kèm mã lỗi HTTP (Mục 11), tổng hợp chi tiết 4 Background Jobs định kỳ                                                                                                    | Lập trình Backend REST API, phân quyền `ADMIN`/`OPERATOR`, luồng điều khiển bơm/còi từ xa, cấu hình ngưỡng từ xa và các bộ định thời chạy nền                      |
| **`docs/06_FRONTEND_REACT_PWA.md`**         | Yêu cầu chức năng UI (từ Mục 2.2), Quy tắc hiển thị đồng bộ trạng thái bơm & cấm Optimistic UI (Mục 8.3), Tích hợp Service Worker `firebase-messaging-sw.js`, điều hướng `/incidents/{event_id}`, vòng đời `fcm_tokens` khi login/logout (Mục 9.1–9.2), biến môi trường `VITE_*` (Mục 14)                                            | Xây dựng giao diện **React PWA**, màn hình Dashboard, biểu đồ cảm biến, chi tiết sự cố, nút điều khiển bơm/còi, trang quản trị và nhận thông báo đẩy Web Push      |
| **`docs/07_OPS_SECURITY_AND_QA.md`**        | 10 kịch bản xử lý lỗi & phục hồi (Mục 12), Bảo mật & phân tách mạng HTTPS Tunnel / LAN (Mục 13.2), Kiến trúc triển khai, `mosquitto.conf`, biến môi trường Backend (Mục 14), 12 kịch bản kiểm thử nghiệm thu `TC-01`..`TC-12` (Mục 15.2) và 8 vấn đề trọng tâm đã chuẩn hóa (Phụ lục A)                                              | Thiết lập `docker-compose`, cấu hình `mosquitto.conf`, mở Tailscale Funnel / Cloudflare Tunnel, rà soát bảo mật, xử lý lỗi biên và chạy kiểm thử nghiệm thu        |
| **`docs/PROGRESS.md`**                      | Checklist theo dõi tiến độ chi tiết chia theo đúng 6 Giai đoạn triển khai (`GĐ 1` → `GĐ 6`) bám sát Mục 15.1                                                                                                                                                                                                                         | Trước và sau khi hoàn thành mỗi hạng mục code để kiểm tra đầu việc và cập nhật trạng thái `[ ]` / `[x]`                                                            |

(**Chú ý:** Các file trong thư mục `docs/original` là bản thiết kế ban đầu sử dụng làm tham chiếu. Không đọc các file trong thư mục này.)

---

## 1. Project Overview (Tổng quan dự án)

### 1.1. Mục tiêu hệ thống

Xây dựng **mô hình mô phỏng** hệ thống cảnh báo và chữa cháy tự động quy mô nhỏ phục vụ đồ án môn học IoT:

- Phát hiện sớm dấu hiệu bất thường về **lửa, khói và khí gas** bằng các cảm biến gắn trên vi điều khiển ESP32-DevKit.
- Tự động kích hoạt **còi, đèn cảnh báo tại chỗ** khi xác nhận nguy hiểm; tự động **bật máy bơm nước khi xác nhận có lửa** và **tuyệt đối không phun nước khi chỉ rò rỉ khí gas**.
- Ghi nhận dữ liệu cảm biến, lịch sử sự cố, lịch sử điều khiển và gửi **thông báo đẩy (Web Push) qua Firebase Cloud Messaging (FCM HTTP v1 API)**.
- Cung cấp ứng dụng **React PWA (Progressive Web App)** chạy trên trình duyệt máy tính và cài đặt được trên điện thoại để nhận thông báo đẩy, mở thẳng chi tiết sự cố, theo dõi trạng thái thực tế và gửi lệnh điều khiển từ xa trong giới hạn an toàn.
- Chụp **chuỗi ảnh hiện trường** khi có báo động bằng ESP32-CAM (chức năng tùy chọn mức P2, độc lập với luồng chữa cháy).

### 1.2. Nguyên tắc thiết kế cốt lõi

1. **Ưu tiên xử lý tại biên (Edge-first & Local Fail-safe):** ESP32-DevKit tự đọc cảm biến, tự xác nhận cháy/gas và tự điều khiển còi, đèn, máy bơm. Kết nối WiFi, Internet, Backend, Database, FCM và React PWA **không nằm trên đường điều khiển bảo vệ**.
2. **Phân tách rõ trách nhiệm:** Thiết bị biên chịu trách nhiệm an toàn tức thời; Backend chỉ chịu trách nhiệm xác thực, lưu trữ, đẩy thông báo qua FCM và chuyển tiếp lệnh yêu cầu của người dùng. **FCM chỉ dùng để đẩy thông báo một chiều** (Backend → React PWA), tuyệt đối không dùng Firebase Realtime Database hay Firestore làm cầu nối điều khiển thiết bị.
3. **Không đồng nhất "đã gửi lệnh" với "đã thực thi":** Mọi lệnh điều khiển từ xa phải đi từ React PWA → Backend REST API → Mosquitto MQTT → ESP32-DevKit và chờ phản hồi xác nhận (`ack`); giao diện chỉ hiển thị trạng thái máy bơm theo dữ liệu thực tế thiết bị báo về.
4. **Đơn giản:** Một tiến trình Backend duy nhất (monolith), một cơ sở dữ liệu PostgreSQL, một MQTT Broker nhẹ (Eclipse Mosquitto), một ứng dụng giao diện React PWA. Không dùng microservices, không dùng Kafka/RabbitMQ/Redis, không dùng WebSocket phức tạp hay AI.

---

## 2. System Scope and Requirements (Phạm vi và yêu cầu)

### 2.1. Tác nhân hệ thống

| Tác nhân                             | Phân loại                | Vai trò chính                                                                                                                                              |
| :----------------------------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Người vận hành (`OPERATOR`)**      | Người dùng               | Đăng nhập trên React PWA, cấp quyền nhận thông báo đẩy FCM; xem trạng thái, biểu đồ cảm biến, lịch sử sự cố và ảnh; gửi lệnh bật/tắt bơm thủ công, tắt còi |
| **Quản trị viên (`ADMIN`)**          | Người dùng               | Kế thừa toàn bộ quyền của `OPERATOR`; quản lý thiết bị, quản lý tài khoản người dùng và cấu hình ngưỡng cảm biến/thời gian bơm                             |
| **ESP32-DevKit (`CONTROLLER`)**      | Thiết bị biên            | Đọc cảm biến, lọc nhiễu, xác nhận cháy/gas, điều khiển còi/đèn/bơm cục bộ, giao tiếp UART với camera, gửi dữ liệu và nhận lệnh qua MQTT                    |
| **ESP32-CAM (`CAMERA`)**             | Thiết bị biên (tùy chọn) | Nhận lệnh chụp ảnh qua UART khi báo động, lưu thẻ SD, tải ảnh lên Backend qua HTTP nội bộ, gửi heartbeat qua MQTT                                          |
| **Firebase Cloud Messaging (`FCM`)** | Dịch vụ ngoài            | Dịch vụ đẩy thông báo một chiều (FCM HTTP v1 API) từ Backend tới Service Worker của ứng dụng React PWA trên điện thoại/trình duyệt                         |

### 2.2. Yêu cầu chức năng và mức ưu tiên

Phân loại rõ ràng để nhóm kiểm soát tiến độ:

- **P0 (Bắt buộc – Lõi đồ án):** Phải hoàn thành để hệ thống hoạt động đúng mục tiêu cốt lõi.
- **P1 (Quan trọng – Hoàn thiện sản phẩm):** Hoàn thành ngay sau P0 để đầy đủ tính năng điều khiển và quản trị.
- **P2 (Tùy chọn – Nâng cao):** Triển khai khi P0 và P1 đã ổn định.
- **P3 (Mở rộng tương lai):** Ghi nhận định hướng, không bắt buộc cài đặt trong đồ án.

| Mã        | Chức năng                                                                                                                                                                     | Thành phần thực hiện        | Mức ưu tiên |
| :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :---------: |
| **FR-01** | Đọc cảm biến lửa, khói, gas định kỳ; lọc nhiễu và phát hiện cảm biến lỗi                                                                                                      | ESP32-DevKit                |   **P0**    |
| **FR-02** | Xác nhận nguy cơ cháy/gas qua nhiều chu kỳ liên tiếp; vận hành máy trạng thái và bật còi/đèn tại chỗ                                                                          | ESP32-DevKit                |   **P0**    |
| **FR-03** | Tự động điều khiển máy bơm khi xác nhận có lửa (giới hạn thời gian, giữ bơm, nghỉ/bơm lại); khóa bơm khi chỉ có gas                                                           | ESP32-DevKit                |   **P0**    |
| **FR-04** | Gửi dữ liệu cảm biến (`telemetry`) và sự kiện sự cố (`event`) qua MQTT; lưu hàng đợi sự cố vào NVS khi mất mạng                                                               | ESP32-DevKit                |   **P0**    |
| **FR-05** | Xác thực thiết bị, kiểm tra hợp lệ, khử trùng lặp và lưu trữ dữ liệu cảm biến, sự cố vào PostgreSQL                                                                           | Backend + DB                |   **P0**    |
| **FR-06** | Đăng ký/thu hồi FCM token của thiết bị người dùng; gửi thông báo đẩy qua FCM HTTP v1 API theo cơ chế hộp thư đi (outbox), chống gửi lặp và tự động thử lại khi lỗi            | React PWA + Backend + FCM   |   **P0**    |
| **FR-07** | Ứng dụng React PWA: đăng nhập, nhận Web Push qua Service Worker (chạm thông báo mở thẳng trang sự cố), xem trạng thái hệ thống, biểu đồ cảm biến, danh sách và chi tiết sự cố | React PWA + Backend         |   **P0**    |
| **FR-08** | Theo dõi trạng thái kết nối thiết bị (`ONLINE`/`OFFLINE`) qua MQTT heartbeat + LWT; cảnh báo qua FCM khi mất kết nối                                                          | Backend + Mosquitto         |   **P1**    |
| **FR-09** | Điều khiển bật/tắt máy bơm thủ công trực tiếp trong React PWA có kiểm tra an toàn tại ESP32, xác nhận `ack` và xử lý `TIMEOUT`                                                | React PWA + Backend + ESP32 |   **P1**    |
| **FR-10** | Tắt tiếng còi báo động bằng nút nhấn vật lý trên mạch hoặc lệnh từ xa trên React PWA                                                                                          | ESP32 + React PWA + Backend |   **P1**    |
| **FR-11** | Cấu hình ngưỡng cảm biến và tham số thời gian bơm từ xa, lưu vào bộ nhớ NVS của ESP32 và đồng bộ phiên bản                                                                    | React PWA + Backend + ESP32 |   **P1**    |
| **FR-12** | Quản lý danh sách thiết bị và tài khoản người dùng (`ADMIN`/`OPERATOR`)                                                                                                       | React PWA + Backend         |   **P1**    |
| **FR-13** | Chụp chuỗi ảnh hiện trường khi báo động bằng ESP32-CAM, lưu thẻ SD, đồng bộ bù qua HTTP và đẩy thông báo `INCIDENT_PHOTO` qua FCM mở thẳng trang xem ảnh sự cố trên React PWA | ESP32-CAM + Backend + FCM   |   **P2**    |
| **FR-14** | Đánh dấu "đã tiếp nhận xử lý" (`acknowledge`) hoặc đóng sự cố treo thủ công trên React PWA                                                                                    | React PWA + Backend         |   **P3**    |

### 2.3. Yêu cầu phi chức năng (chỉ tiêu kiểm chứng)

| Chỉ tiêu                                                                                    | Mục tiêu thiết kế                                                                                  |
| :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| Độ trễ kích hoạt tại chỗ (từ lúc đủ N chu kỳ xác nhận đến khi còi/bơm bật)                  | **≤ 1 giây**, hoạt động độc lập kể cả khi mất WiFi/Backend                                         |
| Thời gian xác nhận báo động mặc định (`confirm_cycles_n × 1s`)                              | **5 giây** (cấu hình được trong khoảng 3–20 giây)                                                  |
| Độ trễ nhận thông báo đẩy FCM trên React PWA (từ lúc Backend nhận sự kiện, khi có Internet) | **≤ 10 giây**                                                                                      |
| Thời gian phản hồi lệnh điều khiển từ xa (`cmd` → `cmd/ack`)                                | Thông thường **≤ 3 giây**; quá **10 giây** đánh dấu `TIMEOUT`                                      |
| Thời gian phát hiện thiết bị mất kết nối                                                    | Tức thời khi đóng kết nối/LWT (~45 giây) hoặc tối đa **≤ 90 giây** qua kiểm tra heartbeat          |
| Khả năng chịu lỗi mất mạng khi đang cháy                                                    | Còi/bơm hoạt động bình thường; tối đa **10 sự cố hoàn chỉnh** lưu bền vững trong NVS để đồng bộ bù |

### 2.4. Các giả định kỹ thuật

| Mã     | Nội dung giả định                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1** | Mô hình demo triển khai **1 khu vực** (`zone_code = "zone-01"`) gồm 1 `ESP32-DevKit` và (tùy chọn P2) 1 `ESP32-CAM`. Mô hình dữ liệu vẫn hỗ trợ mở rộng nhiều khu vực.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **A2** | Dữ liệu cảm biến truyền về là giá trị **ADC 12-bit chuẩn hóa (`0–4095`)** theo quy ước thống nhất: **giá trị càng lớn mức nguy hiểm càng cao** (với cảm biến lửa xuất áp thấp khi gặp lửa, firmware đảo chiều `4095 - raw_adc` ngay sau khi đọc).                                                                                                                                                                                                                                                                                                                                                              |
| **A3** | Mô hình **không có cảm biến mực nước và không có cảm biến dòng chảy**. Trường `pump_on` phản ánh trạng thái đóng/ngắt ngõ ra điều khiển relay của ESP32, không khẳng định nước thực tế đang phun.                                                                                                                                                                                                                                                                                                                                                                                                              |
| **A4** | ESP32-DevKit, ESP32-CAM và máy chủ chạy Backend đặt trong **cùng mạng WiFi/LAN 2.4 GHz** để giao tiếp MQTT và tải ảnh nội bộ. Kết nối Internet được dùng để Backend gọi FCM HTTP v1 API, duy trì đường hầm HTTPS cho người dùng truy cập React PWA và đồng bộ giờ NTP công cộng.                                                                                                                                                                                                                                                                                                                               |
| **A5** | **FCM chỉ đẩy thông báo một chiều** từ Backend tới ứng dụng React PWA; người dùng chạm vào thông báo đẩy để mở thẳng trang chi tiết sự cố và thao tác điều khiển ngay trong app (qua REST API của Backend). Để trình duyệt cho phép đăng ký Service Worker và nhận FCM Web Push trên điện thoại, giao diện React PWA và `/api` người dùng được xuất bản qua tên miền **HTTPS cố định có chứng chỉ hợp lệ** (dùng **Tailscale Funnel** hoặc **Cloudflare Tunnel**); hỗ trợ trình duyệt máy tính, Android Chrome và iOS Safari 16.4+ (sau khi người dùng chọn _"Thêm vào màn hình chính / Add to Home Screen"_). |
| **A6** | Quy mô người dùng nhỏ (≤ 10 tài khoản, mỗi tài khoản vài thiết bị đăng nhập) và số thiết bị biên ít (1–4 thiết bị), nên chạy trọn bộ Backend + PostgreSQL + Mosquitto trên một máy tính/Raspberry Pi là hoàn toàn đáp ứng.                                                                                                                                                                                                                                                                                                                                                                                     |
| **A7** | Sử dụng **Eclipse Mosquitto (MQTT)**: hỗ trợ đẩy lệnh tức thời xuống ESP32 mà không cần ESP32 HTTP-polling liên tục, có cơ chế LWT phát hiện rớt mạng và Retained Message cho cấu hình.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **A8** | Các ngưỡng ADC mặc định trong tài liệu chỉ là giá trị khởi tạo ban đầu; nhóm bắt buộc phải đo thực nghiệm trên linh kiện thực tế để hiệu chỉnh trước khi bảo vệ đồ án.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **A9** | Giao diện người dùng cố định là **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + `firebase-messaging-sw.js`); Firmware trên ESP32 dùng Arduino Framework (PlatformIO / Arduino IDE). Backend sử dụng NestJS (Node.js) có hỗ trợ **Firebase Admin SDK**.                                                                                                                                                                                                                                                                                                                                     |

---

## 3. Technology Stack (Công nghệ sử dụng)

| Tầng / Thành phần       | Công nghệ lựa chọn                                                                                                                     | Lý do chọn (tránh over-engineering)                                                                                                                                                     |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vi điều khiển chính** | ESP32-DevKit-V1                                                                                                                        | Phổ biến, tích hợp WiFi, có ADC1 nhiều kênh, NVS flash nội bộ và FreeRTOS tích hợp sẵn                                                                                                  |
| **Module Camera (P2)**  | ESP32-CAM (AI-Thinker OV2640) + thẻ nhớ MicroSD                                                                                        | Giá rẻ, có sẵn khe thẻ SD lưu ảnh cục bộ khi mất mạng                                                                                                                                   |
| **Firmware**            | Arduino Framework (PlatformIO / Arduino IDE)                                                                                           | Thư viện đầy đủ (`PubSubClient`/`AsyncMqttClient`, `ArduinoJson`, `Preferences` cho NVS)                                                                                                |
| **Giao tiếp thiết bị**  | **MQTT 3.1.1** (Eclipse Mosquitto) + **HTTP/1.1** (tải ảnh LAN)                                                                        | Mosquitto là broker đơn tĩnh cực nhẹ (~2 MB RAM); MQTT tối ưu cho bản tin nhỏ và lệnh điều khiển; HTTP POST nhị phân tối ưu khi gửi file ảnh JPEG                                       |
| **Backend**             | NestJS Application (REST API + MQTT Client + Background Timer + Firebase Admin SDK)                                                    | Mọi tác vụ nền (đẩy thông báo FCM, quét timeout lệnh, quét offline, dọn dữ liệu cũ) chạy bằng bộ định thời ngay trong cùng tiến trình Backend, không tách worker riêng                  |
| **Cơ sở dữ liệu**       | PostgreSQL                                                                                                                             | Đảm bảo toàn vẹn dữ liệu qua Transaction, Foreign Key, Partial Unique Index và `CHECK` constraint; đóng luôn vai trò bảng hộp thư thông báo (outbox)                                    |
| **Lưu trữ ảnh (P2)**    | Hệ thống tệp cục bộ (Local Filesystem) trên máy chủ                                                                                    | Đơn giản, dễ sao lưu; CSDL chỉ lưu đường dẫn tương đối và metadata                                                                                                                      |
| **Ứng dụng người dùng** | **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + Service Worker `firebase-messaging-sw.js`) + HTTP Polling (3 giây) | Một mã nguồn duy nhất vừa chạy trên máy tính vừa cài như ứng dụng trên Android/iOS, nhận Web Push khi đóng tab và điều khiển trực tiếp trong app mà không cần viết app mobile gốc riêng |
| **Dịch vụ thông báo**   | **Firebase Cloud Messaging (FCM HTTP v1 API)** qua Firebase Admin SDK                                                                  | Chuẩn công nghiệp cho Web Push miễn phí; xác thực an toàn bằng OAuth 2.0 Service Account JSON từ Backend                                                                                |
| **Xuất bản HTTPS**      | **Tailscale Funnel** hoặc **Cloudflare Tunnel** (hoặc Nginx HTTPS)                                                                     | Cấp tên miền HTTPS hợp lệ miễn phí trỏ vào Backend/React PWA nội bộ để trình duyệt cho phép kích hoạt Service Worker & Web Push                                                         |
| **Đồng bộ thời gian**   | NTP (`pool.ntp.org` hoặc NTP nội bộ LAN)                                                                                               | Đồng bộ đồng hồ thời gian thực (RTC phần mềm) trên ESP32 để gắn nhãn thời gian cho sự cố                                                                                                |

---

## 4. System Architecture (Kiến trúc tổng thể)

```mermaid
flowchart LR
    subgraph EDGE ["Tầng Thiết bị biên (Hiện trường - LAN)"]
        direction TB
        SEN["Cảm biến lửa, khói (MQ-2), gas (MQ-6)"]
        BTN["Nút nhấn tắt còi"]
        ACT["Cơ cấu chấp hành: Relay máy bơm, Còi, Đèn LED"]
        DK["ESP32-DevKit (CONTROLLER) - Đọc cảm biến, xác nhận cháy, điều khiển cục bộ"]
        CAM["ESP32-CAM (CAMERA - P2) - Chụp ảnh sự cố"]
        SD[("Thẻ nhớ MicroSD")]

        SEN --> DK
        BTN --> DK
        DK --> ACT
        DK <-->|"UART 115200 8N1 (START / STOP / ACK)"| CAM
        CAM --> SD
    end

    subgraph SERVER ["Tầng Máy chủ (Mạng LAN nội bộ)"]
        direction TB
        MQ["Mosquitto MQTT Broker (:1883)"]
        BE["Backend Monolith (:8080) - REST API, MQTT Client, Static PWA, Background Jobs"]
        DB[("PostgreSQL (:5432 localhost)")]
        FS[("Thư mục lưu ảnh (Local Disk)")]

        MQ <-->|"MQTT nội bộ"| BE
        BE <-->|"SQL / TCP"| DB
        BE <-->|"Đọc/ghi file"| FS
    end

    subgraph CLIENT ["Tầng Người dùng và Dịch vụ Đám mây"]
        direction TB
        FCM["Firebase Cloud Messaging (FCM HTTP v1)"]
        PWA["React PWA (Trình duyệt / Điện thoại - Service Worker)"]
        FCM -->|"Web Push (thông báo một chiều)"| PWA
    end

    DK <-->|"MQTT: telemetry, event, status, cmd, config"| MQ
    CAM -->|"MQTT: status (heartbeat, LWT)"| MQ
    CAM -->|"HTTP POST JPEG (LAN - Bearer Device Token)"| BE
    PWA <-->|"HTTPS REST JSON (Tunnel - Bearer JWT)"| BE
    BE -->|"HTTPS POST :443 (OAuth 2.0 Service Account)"| FCM
```

### 4.1. Ba luồng tách biệt trong kiến trúc

1. **Luồng bảo vệ khẩn cấp (Local Safety Loop – Không qua mạng):**
   `Cảm biến` → `ESP32-DevKit` → `Còi / Đèn / Relay máy bơm` (và `UART` → `ESP32-CAM`). Luồng này thực thi theo chu kỳ cứng 1 giây trên ESP32, hoàn toàn miễn nhiễm với lỗi đứt cáp mạng, sập Backend hay mất Internet.
2. **Luồng thu thập và cảnh báo (Telemetry & Alerting Path – Chịu lỗi gián đoạn):**
   `ESP32-DevKit` → `Mosquitto` → `Backend` → `PostgreSQL` → `React PWA` / `FCM HTTP v1 API`. Nếu đứt mạng, sự cố được giữ trong NVS của ESP32 (ảnh giữ trong thẻ SD của ESP32-CAM) và đồng bộ bù sau.
3. **Luồng điều khiển và cấu hình từ xa (Remote Control Path – Có kiểm duyệt tại biên):**
   `React PWA` → `Backend REST API` → `Mosquitto MQTT` → `ESP32-DevKit` (kiểm tra điều kiện an toàn → thực thi hoặc từ chối) → gửi `cmd/ack` và `telemetry` phản hồi ngược lại. **Không đi qua Firebase.**

_(Bảng 4.2 – Bảng tổng hợp giao thức giao tiếp được đặt tại `docs/01_CONTRACTS_MQTT_AND_FCM.md`)._

---

## 5. Component Responsibilities (Trách nhiệm của từng thành phần)

Mỗi nghiệp vụ trong hệ thống chỉ do **một thành phần duy nhất làm chủ** để không xảy ra xung đột quyết định hoặc trùng lặp logic.

| Nghiệp vụ / Chức năng                                                                                        | ESP32-DevKit |  ESP32-CAM  |  Mosquitto  |   Backend   | PostgreSQL  |     FCM     |  React PWA  |
| :----------------------------------------------------------------------------------------------------------- | :----------: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------: |
| Đọc cảm biến, chuẩn hóa ADC, lọc nhiễu, phát hiện đứt/chập dây cảm biến                                      | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Đánh giá ngưỡng, đếm chu kỳ xác nhận cháy/gas (`N` chu kỳ)                                                   | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Quản lý máy trạng thái an toàn, mở/đóng sự cố và sinh `event_id`                                             | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Điều khiển trực tiếp còi, đèn LED và relay máy bơm; giới hạn thời gian bơm                                   | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Kiểm duyệt điều kiện an toàn đối với mọi lệnh điều khiển từ xa                                               | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Đệm sự cố vào bộ nhớ NVS khi mất kết nối mạng                                                                | **Chủ trì**  |      —      |      —      |      —      |      —      |      —      |      —      |
| Chụp chuỗi ảnh sự cố, lưu thẻ SD và tải ảnh bù lên máy chủ (P2)                                              |      —       | **Chủ trì** |      —      |      —      |      —      |      —      |      —      |
| Định tuyến bản tin MQTT, kiểm soát ACL topic và phát LWT khi rớt kết nối                                     |      —       |      —      | **Chủ trì** |      —      |      —      |      —      |      —      |
| Xác thực HTTP (JWT, Device Token), kiểm tra schema và khử trùng lặp dữ liệu                                  |      —       |      —      |      —      | **Chủ trì** |      —      |      —      |      —      |
| Theo dõi thiết bị `ONLINE`/`OFFLINE` và xử lý `TIMEOUT` của lệnh điều khiển                                  |      —       |      —      |      —      | **Chủ trì** |      —      |      —      |      —      |
| Quản lý hàng đợi thông báo (outbox), danh sách `fcm_tokens`, chống gửi lặp và thử lại                        |      —       |      —      |      —      | **Chủ trì** |      —      |      —      |      —      |
| Lưu trữ bền vững, đảm bảo toàn vẹn khóa ngoại và ràng buộc dữ liệu                                           |      —       |      —      |      —      |      —      | **Chủ trì** |      —      |      —      |
| Phân phối thông báo đẩy Web Push tới trình duyệt/điện thoại đăng ký                                          |      —       |      —      |      —      |      —      |      —      | **Chủ trì** |      —      |
| Hiển thị trạng thái thực tế, nhận thông báo nền qua Service Worker, mở trang sự cố và gửi yêu cầu điều khiển |      —       |      —      |      —      |      —      |      —      |      —      | **Chủ trì** |

**Ranh giới cấm (Anti-responsibilities):**

- **Backend tuyệt đối không** tự suy diễn trạng thái cháy từ bảng `sensor_readings`, không tự động phát lệnh bật/tắt bơm thay cho ESP32, và không tự ý sửa trạng thái `pump_on` khi chưa nhận được báo cáo từ ESP32.
- **React PWA tuyệt đối không** cập nhật lạc quan (optimistic UI) kiểu "vừa bấm nút Bật bơm đã đổi nhãn thành Bơm Đang Bật"; giao diện chỉ hiển thị trạng thái lệnh (`PENDING`/`EXECUTED`/`REJECTED`/`TIMEOUT`) tách biệt với trạng thái máy bơm thực tế.
- **Firebase / FCM tuyệt đối không** được dùng làm kênh trung gian truyền lệnh điều khiển thiết bị (không dùng Firestore/Realtime Database); FCM chỉ chuyên trách đẩy thông báo một chiều để đánh thức người dùng mở React PWA.

---

## 15.1. Thứ tự triển khai theo giai đoạn (từ lõi bắt buộc đến tùy chọn)

Nhóm sinh viên triển khai tuần tự 6 giai đoạn; kết thúc mỗi giai đoạn đều có sản phẩm chạy được để kiểm thử ngay:

| Giai đoạn | Hạng mục công việc                                                                                                                                                                                                                                                            | Ưu tiên | Kết quả bàn giao & Tiêu chí đạt                                                                                                                                              |
| :-------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GĐ 1**  | **Firmware an toàn cục bộ trên ESP32-DevKit** (chưa cần WiFi/MQTT): đọc & lọc ADC, phát hiện đứt dây cảm biến, cờ `mq_warmup`, máy trạng thái cháy/gas, máy trạng thái máy bơm, nút tắt còi vật lý, Watchdog                                                                  | **P0**  | Rút hoàn toàn mạng WiFi, mạch vẫn tự phát hiện lửa/gas, chống báo giả dưới `N` giây, bật còi/bơm đúng luật và tự ngắt an toàn                                                |
| **GĐ 2**  | **Hạ tầng Backend, Mosquitto & PostgreSQL:** dựng DB 9 bảng + migration, cấu hình Mosquitto (`password_file`, `acl_file`), viết MQTT Ingest xử lý `telemetry`, `event` (khử trùng lặp theo `rev`), `status`                                                                   | **P0**  | ESP32 gửi dữ liệu thật vào DB; khởi động lại ESP32 hoặc gửi lặp bản tin không sinh dữ liệu rác/trùng                                                                         |
| **GĐ 3**  | **Hàng đợi NVS Offline & Đồng bộ NTP trên ESP32-DevKit:** lưu vòng 10 sự cố trong NVS, reconnect backoff, đóng sự cố treo `DEVICE_REBOOT` khi khởi động lại                                                                                                                   | **P0**  | Rút nguồn WiFi Router, gây cháy thử nghiệm, bật lại Router → sự cố tự đồng bộ đầy đủ lên DB                                                                                  |
| **GĐ 4**  | **FCM Outbox, HTTPS Tunnel & React PWA giám sát cơ bản:** tích hợp Firebase Admin SDK + job nền gửi FCM; xây dựng React PWA (`vite-plugin-pwa` + `firebase-messaging-sw.js`), API đăng nhập, đăng ký/xóa `fcm_tokens`, `/api/status`, biểu đồ và trang sự cố qua HTTPS Tunnel | **P0**  | Hoàn chỉnh toàn bộ luồng **MVP bắt buộc**: phát hiện cháy → chữa cháy tại chỗ → lưu DB → nhận Web Push trên điện thoại → chạm thông báo mở thẳng trang sự cố trong React PWA |
| **GĐ 5**  | **Điều khiển từ xa & Quản trị trên React PWA:** lệnh `PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM` kèm `cmd/ack` và `TIMEOUT`; cấu hình ngưỡng từ xa (`config/ack`); phát hiện `OFFLINE`; trang quản lý thiết bị/người dùng                                                          | **P1**  | Giao diện React PWA hiển thị trung thực trạng thái bơm; chặn lệnh bật bơm khi rò gas; báo mất kết nối sau `<= 90s`                                                           |
| **GĐ 6**  | **Tích hợp ESP32-CAM chụp và đồng bộ ảnh sự cố:** giao tiếp UART `START`/`STOP`, lưu thẻ SD 1-bit, HTTP upload nhị phân + `/complete`, đẩy thông báo `INCIDENT_PHOTO` mở thẳng chi tiết chuỗi ảnh sự cố trên React PWA                                                        | **P2**  | Khi có báo động, trang sự cố trên React PWA hiển thị đầy đủ chuỗi ảnh hiện trường và nhận thông báo khi ảnh đồng bộ xong (kể cả gửi bù sau mất mạng)                         |

_(Xem checklist theo dõi tiến độ chi tiết tại `docs/PROGRESS.md` và danh sách 12 kịch bản kiểm thử nghiệm thu `TC-01`..`TC-12` tại `docs/07_OPS_SECURITY_AND_QA.md`)._
