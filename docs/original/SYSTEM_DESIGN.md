# SYSTEM DESIGN: Smart Fire Detector & Extinguisher System

_(File thiết kế hệ thống nguyên bản, không đọc và sửa file này)_
_(Original System Design document, DO NOT READ AND MODIFY THIS)_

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
| **A9** | Giao diện người dùng cố định là **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + `firebase-messaging-sw.js`); Firmware trên ESP32 dùng Arduino Framework (PlatformIO / Arduino IDE). Riêng ngôn ngữ Backend giữ linh hoạt (nhóm có thể chọn Node.js/Express, Python/FastAPI, Go hoặc Java/Spring Boot có hỗ trợ chính thức **Firebase Admin SDK**).                                                                                                                                                                                                                                         |

---

## 3. Technology Stack (Công nghệ sử dụng)

| Tầng / Thành phần       | Công nghệ lựa chọn                                                                                                                     | Lý do chọn (tránh over-engineering)                                                                                                                                                     |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vi điều khiển chính** | ESP32-DevKit-V1                                                                                                                        | Phổ biến, tích hợp WiFi, có ADC1 nhiều kênh, NVS flash nội bộ và FreeRTOS tích hợp sẵn                                                                                                  |
| **Module Camera (P2)**  | ESP32-CAM (AI-Thinker OV2640) + thẻ nhớ MicroSD                                                                                        | Giá rẻ, có sẵn khe thẻ SD lưu ảnh cục bộ khi mất mạng                                                                                                                                   |
| **Firmware**            | Arduino Framework (PlatformIO / Arduino IDE)                                                                                           | Thư viện đầy đủ (`PubSubClient`/`AsyncMqttClient`, `ArduinoJson`, `Preferences` cho NVS)                                                                                                |
| **Giao tiếp thiết bị**  | **MQTT 3.1.1** (Eclipse Mosquitto) + **HTTP/1.1** (tải ảnh LAN)                                                                        | Mosquitto là broker đơn tĩnh cực nhẹ (~2 MB RAM); MQTT tối ưu cho bản tin nhỏ và lệnh điều khiển; HTTP POST nhị phân tối ưu khi gửi file ảnh JPEG                                       |
| **Backend**             | Một ứng dụng Monolith (REST API + MQTT Client + Background Timer + Firebase Admin SDK)                                                 | Mọi tác vụ nền (đẩy thông báo FCM, quét timeout lệnh, quét offline, dọn dữ liệu cũ) chạy bằng bộ định thời ngay trong cùng tiến trình Backend, không tách worker riêng                  |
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

### 4.2. Bảng tổng hợp giao thức giao tiếp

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

## 6. Data Flow and Communication (Luồng dữ liệu và giao tiếp)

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

### 6.7. Giao tiếp nội bộ ESP32-DevKit ↔ ESP32-CAM và luồng đồng bộ ảnh (Tùy chọn P2)

Hai mạch nối trực tiếp bằng dây UART (3.3V, nối chung `GND`, `115200 8N1`):

- **Chân kết nối đề xuất:** `ESP32-DevKit GPIO17 (TX2)` → `ESP32-CAM GPIO13 (RX)`; `ESP32-DevKit GPIO16 (RX2)` ← `ESP32-CAM GPIO4 (TX)`. Thẻ nhớ SD trên ESP32-CAM chạy ở **chế độ 1-bit** (`CLK=GPIO14`, `CMD=GPIO15`, `D0=GPIO2`) để giải phóng chân `GPIO4` và `GPIO13` (tránh dùng `GPIO12` vì là chân strapping khi boot).
- **Tập lệnh ASCII (kết thúc bằng `\n`):**
  - DevKit → CAM: `START:<event_id>` (bắt đầu chụp), `STOP` (dừng chụp).
  - CAM → DevKit: `ACK:START:<event_id>`, `ACK:STOP`, hoặc `ERR:<mã_lỗi>` (`SD_FAIL`, `CAM_FAIL`).
- **Quy tắc không chặn (Non-blocking):** Nếu không nhận được `ACK` sau 500 ms, tác vụ giao tiếp trên DevKit thử gửi lại tối đa 3 lần (bằng bộ đếm thời gian bất đồng bộ, **tuyệt đối không dùng `delay()` chặn vòng lặp cảm biến**). Quá 3 lần thất bại thì ghi mã `"CAMERA"` vào mảng `faults` và tiếp tục vận hành còi/bơm bình thường. (Nếu hệ thống không lắp ESP32-CAM, Backend tự bỏ qua cảnh báo lỗi `CAMERA` khi khu vực đó chưa đăng ký thiết bị loại `CAMERA`).
- **Quy tắc chụp và tải ảnh trên ESP32-CAM:**
  1. Khi nhận `START:<event_id>`, camera chụp **1 ảnh JPEG/giây** (độ phân giải VGA `640×480`, dung lượng ~20–40 KB/ảnh), lưu vào thẻ SD tại `/events/<event_id>/<seq>.jpg` (`seq` bắt đầu từ `0`) và ghi trạng thái vào `/events/<event_id>/index.txt`.
  2. Để tránh tràn thẻ nhớ và nghẽn mạng nếu mất lệnh `STOP`, mỗi sự cố giới hạn tối đa **60 ảnh hoặc 120 giây**. Khi thẻ SD đầy (> 85%), camera xóa thư mục sự cố cũ nhất **đã đồng bộ xong** (không xóa ảnh chưa gửi).
  3. Tác vụ nền trên camera đọc các ảnh chưa gửi và gọi `POST /device-api/events/{event_id}/images` trong mạng LAN. Nếu Backend trả `404 EVENT_NOT_FOUND` (do bản tin MQTT `event` từ DevKit chưa kịp tới Backend), camera giữ ảnh lại và thử lại sau 5 giây. Khi đã nhận `STOP` và tải xong toàn bộ ảnh của sự cố, camera gọi `POST /device-api/events/{event_id}/images/complete` kèm tổng số ảnh `total`.

---

## 7. Fire Detection Workflow (Quy trình phát hiện và xử lý cháy)

Toàn bộ logic phát hiện, xác nhận và điều khiển bảo vệ tại mục này được thực thi cục bộ trên **ESP32-DevKit**.

### 7.1. Phân biệt rõ các khái niệm và trạng thái dữ liệu

Thiết kế tách bạch 6 cấp độ khái niệm để không nhầm lẫn giữa nhiễu tức thời, sự kiện cháy thực sự và trạng thái gửi thông báo:

| Cấp độ / Khái niệm                                                | Định nghĩa chính xác trong hệ thống                                                                                                  | Hệ quả xử lý                                                                                                                                                       |
| :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Dữ liệu cảm biến không hợp lệ (Sensor Fault)**               | Giá trị ADC kẹt ở biên chết (`0` hoặc `4095`) liên tục từ `FAULT_CYCLES` (10 chu kỳ = 10 giây) trở lên do đứt dây/hỏng mạch          | Loại cảm biến đó khỏi phép xét ngưỡng, đặt bộ đếm vượt ngưỡng của nó về `0`, gửi `null` trong `telemetry` và thêm mã lỗi vào `faults`                              |
| **2. Dữ liệu cảm biến bất thường (Abnormal Reading)**             | Một mẫu đọc hợp lệ (sau lọc nhiễu) vượt ngưỡng cấu hình. **Một lần vượt ngưỡng KHÔNG phải là cháy**                                  | Chưa đổi trạng thái, chưa báo động, chưa gửi `event`; chỉ tăng bộ đếm chu kỳ liên tiếp của cảm biến tương ứng                                                      |
| **3. Nguy cơ đang hình thành (`WARNING`)**                        | Khói hoặc gas duy trì vượt ngưỡng liên tục đủ `WARN_CYCLES` (3 chu kỳ = 3 giây), nhưng lửa và gas chưa đạt ngưỡng xác nhận báo động  | Mở sự cố mới (`status = OPEN`, `severity = WARNING`), nhấp nháy đèn LED cảnh báo tại chỗ, gửi `event` để thông báo cảnh báo sớm; **chưa bật còi hú, chưa bật bơm** |
| **4. Sự kiện nguy hiểm đã xác nhận (`ALARM_FIRE` / `ALARM_GAS`)** | Cảm biến lửa (hoặc cảm biến gas) duy trì vượt ngưỡng liên tục đủ **`confirm_cycles_n` chu kỳ** (mặc định 5 chu kỳ = 5 giây)          | Xác nhận báo động (`severity = ALARM`): bật còi + đèn sáng liên tục, gửi lệnh chụp ảnh UART; **chỉ bật máy bơm khi ở `ALARM_FIRE`**                                |
| **5. Cảnh báo đã được gửi (`Notification Status`)**               | Trạng thái đẩy thông báo qua FCM tới thiết bị của từng người dùng (`PENDING` → `SENT` / `FAILED`) lưu tại bảng `notifications`       | Hoàn toàn độc lập với quá trình chữa cháy: dù `FAILED` thì còi và bơm tại hiện trường vẫn đang chạy bình thường                                                    |
| **6. Trạng thái vòng đời sự cố (`Incident Lifecycle`)**           | Trạng thái hồ sơ sự cố từ lúc hệ thống rời `NORMAL` (`OPEN`) cho đến khi môi trường an toàn ổn định qua hết giai đoạn chờ (`CLOSED`) | Quản lý theo `event_id` trên ESP32 và đồng bộ sang bảng `incidents` trên PostgreSQL                                                                                |

### 7.2. Cơ chế chống cảnh báo giả (Anti-False-Alarm)

1. **Lọc nhiễu tín hiệu đầu vào:** Trong mỗi chu kỳ 1 giây, ESP32 đọc liên tiếp 5 mẫu ADC cách nhau 10 ms cho mỗi cảm biến, loại bỏ giá trị lớn nhất và nhỏ nhất rồi lấy trung bình 3 mẫu giữa (trimmed mean) để triệt tiêu gai nhiễu điện từ (đặc biệt khi đóng/ngắt relay bơm).
2. **Thời gian làm nóng cảm biến khí (`mq_warmup`):** Trong `MQ_WARMUP_SEC` (60 giây đầu sau khi cấp nguồn), lớp bán dẫn của MQ-2 và MQ-6 chưa ổn định điện trở nên thường vọt giá trị ảo. ESP32 bật cờ `mq_warmup = true` để **tạm bỏ qua phép so ngưỡng khói và gas**, nhưng **vẫn giám sát cảm biến lửa hồng ngoại bình thường** (đảm bảo nếu có lửa thật ngay lúc vừa bật mạch vẫn phát hiện và chữa cháy được).
3. **Xác nhận đa chu kỳ liên tiếp (`confirm_cycles_n`):** Tia nắng quét qua, bật lửa chớp nhoáng hoặc nhiễu thoáng qua dưới `N` giây sẽ tự xóa bộ đếm về `0` ngay khi có 1 chu kỳ tụt xuống dưới ngưỡng, không gây kích hoạt còi/bơm giả.
4. **Ngưỡng trễ phục hồi (Hysteresis `0.9 × ngưỡng` + `CLEAR_CYCLES`):** Để tránh trạng thái bật/tắt liên tục khi giá trị cảm biến dao động sát ngưỡng, một chỉ số chỉ được coi là "đã về mức an toàn" khi giảm xuống **dưới `90%` ngưỡng kích hoạt** liên tục trong `CLEAR_CYCLES` (5 chu kỳ = 5 giây).

### 7.3. Máy trạng thái phát hiện cháy và xử lý kết thúc nguy hiểm

```mermaid
stateDiagram-v2
    [*] --> NORMAL: Khởi động (Relay bơm, còi, đèn đều TẮT)

    NORMAL --> WARNING: Khói hoặc gas >= ngưỡng đủ WARN_CYCLES (3s)
    WARNING --> NORMAL: Mọi chỉ số < 0.9 * ngưỡng đủ CLEAR_CYCLES (5s)

    NORMAL --> ALARM_FIRE: Lửa >= ngưỡng đủ N chu kỳ (5s)
    WARNING --> ALARM_FIRE: Lửa >= ngưỡng đủ N chu kỳ (5s)
    NORMAL --> ALARM_GAS: Gas >= ngưỡng đủ N chu kỳ (5s), không có lửa
    WARNING --> ALARM_GAS: Gas >= ngưỡng đủ N chu kỳ (5s), không có lửa

    ALARM_GAS --> ALARM_FIRE: Lửa >= ngưỡng đủ N chu kỳ (5s)

    ALARM_FIRE --> ALARM_GAS: Lửa đã an toàn + hết pump_hold_sec, nhưng gas vẫn cao
    ALARM_FIRE --> WARNING: Lửa đã an toàn + hết pump_hold_sec, nhưng khói vẫn cao (gas thấp)
    ALARM_FIRE --> COOLDOWN: Lửa đã an toàn + hết pump_hold_sec, mọi chỉ số đều an toàn

    ALARM_GAS --> COOLDOWN: Gas < 0.9 * ngưỡng đủ CLEAR_CYCLES (5s), khói/lửa an toàn

    COOLDOWN --> ALARM_FIRE: Tái phát lửa >= ngưỡng đủ N chu kỳ
    COOLDOWN --> ALARM_GAS: Tái phát gas >= ngưỡng đủ N chu kỳ (không có lửa)
    COOLDOWN --> WARNING: Hết COOLDOWN_SEC nhưng khói vẫn >= ngưỡng
    COOLDOWN --> NORMAL: Hết COOLDOWN_SEC (60s) và mọi chỉ số an toàn (Đóng sự cố)
```

**Bảng hành vi tại từng trạng thái:**

| Trạng thái       | Đèn LED         | Còi báo động                   | Máy bơm tự động            | Lệnh UART Camera (P2)                          | Quy tắc `incident_type` & Sự cố                                                     |
| :--------------- | :-------------- | :----------------------------- | :------------------------- | :--------------------------------------------- | :---------------------------------------------------------------------------------- |
| **`NORMAL`**     | Tắt             | Tắt                            | Tắt                        | Rảnh                                           | Không có sự cố mở                                                                   |
| **`WARNING`**    | Nhấp nháy chậm  | Tắt                            | Tắt                        | Rảnh _(gửi `STOP` nếu lùi từ `ALARM_FIRE` về)_ | Mở sự cố (`WARNING`); `FIRE` nếu có khói/lửa, `GAS_LEAK` nếu chỉ có gas             |
| **`ALARM_GAS`**  | Nhấp nháy nhanh | **Bật** (trừ khi đã tắt tiếng) | **Khóa (Tắt)**             | `START:<event_id>`                             | Nâng `severity = ALARM`                                                             |
| **`ALARM_FIRE`** | Sáng liên tục   | **Bật** (trừ khi đã tắt tiếng) | **Kích hoạt** (theo mục 8) | `START:<event_id>`                             | Nâng `severity = ALARM`, `incident_type = FIRE` (không bao giờ hạ về `GAS_LEAK`)    |
| **`COOLDOWN`**   | Tắt             | Tắt                            | Tắt                        | `STOP`                                         | Giữ mở cùng `event_id` trong 60 giây để gom các đợt bùng phát lại vào chung 1 sự cố |

**Cách xử lý khi trạng thái nguy hiểm kết thúc:**

1. Khi đang `ALARM_FIRE` mà cảm biến lửa giảm xuống dưới `0.9 × flame_trigger_level` đủ `CLEAR_CYCLES` (5 giây), hệ thống **chưa tắt bơm ngay** mà giữ bơm chạy thêm `pump_hold_sec` (mặc định 10 giây) để dập tàn lửa và bù cho việc hơi nước có thể che khuất cảm biến.
2. Sau khi hết `pump_hold_sec`:
   - Nếu mọi chỉ số đều dưới `0.9 × ngưỡng`, ESP32 tắt bơm, tắt còi/đèn, gửi `UART: STOP` cho ESP32-CAM và chuyển sang `COOLDOWN` (phát `event` cập nhật `last_state = COOLDOWN`).
   - Nếu lửa đã tắt và gas thấp nhưng khói vẫn còn vượt ngưỡng, ESP32 tắt bơm, tắt còi (đèn chuyển về nhấp nháy chậm), **cũng gửi `UART: STOP` tới ESP32-CAM** để dừng chụp burst và chuyển sang `WARNING`.
3. Trong suốt `COOLDOWN_SEC` (60 giây), nếu lửa hoặc gas bùng phát trở lại đủ `N` chu kỳ, hệ thống quay lại `ALARM_FIRE` / `ALARM_GAS` trên **cùng `event_id`** và tăng `alarm_seq` thêm 1. Nếu giữ an toàn suốt 60 giây (hoặc từ `WARNING` hạ thẳng về an toàn đủ `CLEAR_CYCLES`), hệ thống trở về `NORMAL` và phát `event` đóng sự cố (`closed = true`, `close_reason = "RECOVERED"`).

### 7.4. Bảng tham số cấu hình và hằng số bảo vệ

**Các tham số cho phép ADMIN cấu hình từ xa** (cả Backend và ESP32 đều kiểm tra/kẹp cứng trong miền hợp lệ):

| Tham số                 | Mặc định | Miền hợp lệ  | Ý nghĩa                                                      |
| :---------------------- | :------: | :----------: | :----------------------------------------------------------- |
| `flame_trigger_level`   |  `2500`  | `500 – 4000` | Ngưỡng kích hoạt cảm biến lửa (ADC chuẩn hóa)                |
| `smoke_threshold`       |  `2000`  | `300 – 4000` | Ngưỡng kích hoạt cảm biến khói MQ-2                          |
| `gas_threshold`         |  `2200`  | `300 – 4000` | Ngưỡng kích hoạt cảm biến gas MQ-6                           |
| `confirm_cycles_n`      |   `5`    |   `3 – 20`   | Số chu kỳ 1 giây liên tiếp để xác nhận báo động `ALARM_*`    |
| `max_pump_duration_sec` |   `60`   |  `5 – 300`   | Thời gian chạy tối đa cho mỗi lượt bơm tự động (giây)        |
| `pump_hold_sec`         |   `10`   |   `0 – 60`   | Thời gian duy trì bơm thêm sau khi không còn thấy lửa (giây) |

**Các hằng số bảo vệ cố định trong Firmware** (không cho sửa qua mạng để đảm bảo an toàn):

- `SAMPLE_PERIOD_SEC = 1` (chu kỳ đọc cảm biến), `WARN_CYCLES = 3`, `CLEAR_CYCLES = 5`, `FAULT_CYCLES = 10`.
- `MQ_WARMUP_SEC = 60` (thời gian làm nóng MQ-2/MQ-6), `COOLDOWN_SEC = 60` (thời gian chờ tái phát).
- `PUMP_REST_SEC = 10` (thời gian nghỉ làm mát bơm giữa hai lượt), `PUMP_MAX_CYCLES = 3` (tối đa 3 lượt bơm tự động trong một sự cố trước khi khóa bảo vệ `LOCKOUT`).
- `MANUAL_PUMP_MAX_SEC = 60` (thời lượng tối đa cho 1 lệnh bật bơm thủ công), `OVERRIDE_HOLD_SEC = 60` (thời gian tạm hoãn bơm tự động khi người dùng chủ động bấm tắt bơm), `CMD_TTL_SEC = 10`.

### 7.5. Sơ đồ tuần tự quy trình phát hiện và xử lý cháy

```mermaid
sequenceDiagram
    autonumber
    participant S as Cảm biến
    participant E as ESP32-DevKit
    participant A as Còi / Đèn / Bơm
    participant C as ESP32-CAM (P2)
    participant M as Mosquitto
    participant B as Backend
    participant DB as PostgreSQL
    participant F as FCM HTTP v1 API

    loop Chu kỳ 1 giây
        S->>E: Đọc 5 mẫu ADC, lọc nhiễu, kiểm tra lỗi kẹt biên
        E->>E: So ngưỡng và cập nhật bộ đếm chu kỳ liên tiếp
    end
    Note over E: 1–4 chu kỳ vượt ngưỡng: chỉ tăng bộ đếm, CHƯA báo động
    E->>E: Chu kỳ thứ N: Xác nhận ALARM_FIRE, mở sự cố (event_id, rev=1, alarm_seq=1)
    E->>A: Bật Còi + Đèn sáng liên tục + Bật Relay Bơm
    E->>C: UART START:{event_id} (không chặn vòng lặp điều khiển)
    E->>M: Publish event (rev=1, QoS 1) & telemetry (STATE_CHANGE)
    Note over E,A: Mất mạng từ bước này thì Còi và Bơm vẫn tự vận hành đầy đủ
    M->>B: Chuyển tiếp event (rev=1)
    B->>DB: Transaction: Upsert incidents + Chèn notifications (PENDING)
    B->>F: Job nền đẩy cảnh báo Web Push tới React PWA (không chặn luồng MQTT)
    loop Trong khi sự cố đang diễn ra
        E->>M: Gửi telemetry mỗi 1 giây (cập nhật giá trị thực tế)
        Note over E: Cảm biến duy trì cao -> KHÔNG tăng alarm_seq -> KHÔNG gửi lặp FCM
    end
    E->>E: Lửa tắt đủ CLEAR_CYCLES (5s) -> giữ bơm thêm pump_hold_sec (10s)
    E->>A: Tắt Bơm, tắt Còi/Đèn -> chuyển sang COOLDOWN (60s)
    E->>C: UART STOP
    E->>M: Publish event (rev=2, last_state=COOLDOWN)
    E->>E: Hết 60s COOLDOWN an toàn -> về NORMAL, đóng sự cố
    E->>M: Publish event (rev=3, closed=true, close_reason=RECOVERED)
    M->>B: Chuyển tiếp event đóng sự cố
    B->>DB: Transaction: Cập nhật incidents (CLOSED) + Chèn thông báo INCIDENT_CLOSED
    B->>F: Job nền đẩy thông báo sự cố đã kết thúc
```

---

## 8. Pump Control Workflow (Quy trình điều khiển máy bơm và cơ cấu chấp hành)

### 8.1. Phân quyền và điều kiện cho phép điều khiển

| Thao tác                            | `OPERATOR` |  `ADMIN`  | Điều kiện bắt buộc để thực thi thành công tại ESP32-DevKit                                                                               |
| :---------------------------------- | :--------: | :-------: | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **Bật bơm thủ công (`PUMP_ON`)**    | Được phép  | Được phép | Thiết bị đang `ONLINE`; `system_state != ALARM_GAS`; bơm không ở trạng thái khóa `LOCKOUT`; `1 <= duration_sec <= 60`; lệnh chưa hết hạn |
| **Tắt bơm (`PUMP_OFF`)**            | Được phép  | Được phép | **Luôn được chấp nhận** (dừng phun nước là thao tác an toàn khi có người tại hiện trường)                                                |
| **Tắt tiếng còi (`SILENCE_ALARM`)** | Được phép  | Được phép | Thiết bị đang ở `ALARM_FIRE` hoặc `ALARM_GAS` (nếu không báo động thì từ chối với mã `NOT_IN_ALARM`)                                     |
| **Nút nhấn vật lý tắt còi**         |  Tại mạch  | Tại mạch  | Tác động trực tiếp trên ESP32 khi đang `ALARM_*`, không cần mạng                                                                         |
| **Cập nhật ngưỡng / tham số bơm**   |   Không    | Được phép | Tất cả giá trị nằm trong miền hợp lệ ở mục 7.4                                                                                           |

**Giới hạn cứng của điều khiển từ xa:** Người dùng từ xa **không thể** vô hiệu hóa máy trạng thái phát hiện cháy, **không thể** ép bật máy bơm khi đang rò rỉ khí gas (`ALARM_GAS`), và **không thể** bật máy bơm chạy liên tục không thời hạn (mọi lệnh `PUMP_ON` bắt buộc đi kèm `duration_sec <= 60` và tự ngắt bằng bộ đếm `millis()` nội bộ của ESP32).

### 8.2. Máy trạng thái máy bơm hợp nhất (Tự động & Thủ công)

Để tránh xung đột giữa chế độ tự động và lệnh thủ công, firmware quản lý relay máy bơm bằng **một máy trạng thái duy nhất**:

```mermaid
stateDiagram-v2
    [*] --> IDLE: Khởi động (Relay TẮT)

    IDLE --> MANUAL_RUNNING: Nhận lệnh PUMP_ON hợp lệ (chạy duration_sec)
    MANUAL_RUNNING --> IDLE: Hết duration_sec hoặc nhận PUMP_OFF hoặc vào ALARM_GAS
    MANUAL_RUNNING --> AUTO_RUNNING: Xác nhận ALARM_FIRE (chế độ tự động tiếp quản)

    IDLE --> AUTO_RUNNING: Vào ALARM_FIRE (lượt bơm = 1)
    AUTO_RUNNING --> AUTO_HOLD: Lửa đã an toàn (giữ thêm pump_hold_sec)
    AUTO_HOLD --> AUTO_RUNNING: Lửa bùng lại trong lúc giữ
    AUTO_HOLD --> IDLE: Hết pump_hold_sec (hết lửa)

    AUTO_RUNNING --> AUTO_REST: Chạy chạm trần max_pump_duration_sec mà lửa còn
    AUTO_REST --> AUTO_RUNNING: Nghỉ đủ PUMP_REST_SEC (10s), lửa còn và lượt bơm < 3
    AUTO_REST --> LOCKOUT: Đã chạy hết 3 lượt tối đa mà lửa vẫn còn (báo PUMP_LIMIT)
    AUTO_REST --> IDLE: Lửa đã tắt trong lúc nghỉ

    AUTO_RUNNING --> IDLE: Chuyển sang ALARM_GAS hoặc về NORMAL
    AUTO_HOLD --> IDLE: Chuyển sang ALARM_GAS hoặc về NORMAL

    AUTO_RUNNING --> OVERRIDE_HOLD: Người dùng gửi lệnh PUMP_OFF
    AUTO_HOLD --> OVERRIDE_HOLD: Người dùng gửi lệnh PUMP_OFF
    AUTO_REST --> OVERRIDE_HOLD: Người dùng gửi lệnh PUMP_OFF
    OVERRIDE_HOLD --> AUTO_RUNNING: Hết OVERRIDE_HOLD_SEC (60s) mà lửa vẫn đang ALARM_FIRE (hoặc nhận PUMP_ON)
    OVERRIDE_HOLD --> IDLE: Lửa đã hết hoặc sự cố đóng

    LOCKOUT --> IDLE: Sự cố hiện tại kết thúc (về NORMAL)
```

- **Trạng thái đóng relay (`pump_on = true`):** Chỉ khi ở `MANUAL_RUNNING`, `AUTO_RUNNING`, `AUTO_HOLD`. Tất cả trạng thái còn lại ngắt relay (`pump_on = false`).
- **Ý nghĩa `OVERRIDE_HOLD`:** Khi đang cháy mà người tại hiện trường bấm `PUMP_OFF` trong React PWA (ví dụ phát hiện chập điện hoặc báo giả), ESP32 ngắt bơm ngay lập tức và tạm hoãn bơm tự động trong `60 giây`. Nếu người dùng gửi lại `PUMP_ON` sớm hơn, hoặc sau 60 giây mà cảm biến lửa vẫn xác nhận `ALARM_FIRE` (chưa dập được nguồn cháy), cơ chế tự động kích hoạt lại để không bỏ mặc đám cháy vô thời hạn.
- **Ý nghĩa `LOCKOUT`:** Nếu đã phun hết `3 lượt × max_pump_duration_sec` mà cảm biến lửa vẫn báo cháy (có thể cạn bể nước hoặc hỏng bơm), ESP32 ngắt bơm sang `LOCKOUT`, bật cờ `"PUMP_LIMIT"` trong `faults` để Backend gửi cảnh báo khẩn cho quản trị viên, tránh cháy máy bơm do chạy khô liên tục.
- **Hành vi tắt còi (`SILENCE_ALARM` và nút vật lý):** Chỉ đặt cờ nội bộ `alarm_silenced = true` làm tắt còi buzzer (`alarm_on = false`) và phát ngay một bản tin `telemetry` (`reason = OUTPUT_CHANGE`); đèn LED cảnh báo và máy bơm **giữ nguyên**. Còi tự động kêu trở lại nếu sự cố leo thang (`ALARM_GAS` → `ALARM_FIRE`), tái phát từ `COOLDOWN` (`alarm_seq` tăng), hoặc sang sự cố mới.

### 8.3. Quy trình thực thi lệnh, Timeout và đồng bộ giao diện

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

**Quy tắc hiển thị đồng bộ trạng thái bơm trên React PWA:**

| Trạng thái thiết bị & Dữ liệu                                | Nhãn trạng thái máy bơm thực tế                                                 | Khu vực trạng thái lệnh điều khiển                                                                                                          |
| :----------------------------------------------------------- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `ONLINE` và `recorded_at` mới nhất `<= 15 giây`              | Hiển thị đúng theo `latest_reading.pump_on`: **"ĐANG BẬT"** hoặc **"ĐANG TẮT"** | Hiển thị kết quả lệnh gần nhất (`Đã thực thi` / `Bị từ chối: <lý do>`)                                                                      |
| `ONLINE` nhưng `recorded_at` cũ `> 15 giây` (`stale = true`) | **"Chưa rõ (dữ liệu trễ)"** kèm mốc cập nhật cuối                               | Khóa tạm nút gửi lệnh mới nếu đang có lệnh `PENDING`                                                                                        |
| `OFFLINE`                                                    | **"Không xác định (Thiết bị mất kết nối)"**                                     | Vô hiệu hóa nút Bật/Tắt bơm                                                                                                                 |
| Đang có lệnh `PENDING` (trong vòng 10 giây)                  | **Giữ nguyên trạng thái thực tế trước đó**                                      | Hiển thị spinner **"Đang gửi lệnh tới ESP32..."**; nếu thành `TIMEOUT` thì báo _"Thiết bị không phản hồi, hãy kiểm tra trạng thái thực tế"_ |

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
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `device_id` | `VARCHAR(50)` | `PK, FK → devices(device_id) ON DELETE CASCADE` | Thiết bị nhận cấu hình |
| `flame_trigger_level` | `INT` | `NN, CHECK (BETWEEN 500 AND 4000)` | Ngưỡng lửa |
| `smoke_threshold` | `INT` | `NN, CHECK (BETWEEN 300 AND 4000)` | Ngưỡng khói |
| `gas_threshold` | `INT` | `NN, CHECK (BETWEEN 300 AND 4000)` | Ngưỡng gas |
| `confirm_cycles_n` | `INT` | `NN, CHECK (BETWEEN 3 AND 20)` | Số chu kỳ xác nhận liên tiếp |
| `max_pump_duration_sec` | `INT` | `NN, CHECK (BETWEEN 5 AND 300)` | Thời gian chạy tối đa mỗi lượt bơm tự động |
| `pump_hold_sec` | `INT` | `NN, CHECK (BETWEEN 0 AND 60)` | Thời gian giữ bơm thêm sau khi hết lửa |
| `version` | `INT` | `NN, DEFAULT 1, CHECK (version >= 1)` | Phiên bản cấu hình do Backend tăng dần mỗi lần sửa |
| `applied_version` | `INT` | `NN, DEFAULT 0, CHECK (applied_version >= 0)` | Phiên bản mới nhất ESP32 đã xác nhận qua `config/ack` |
| `updated_by_user_id` | `BIGINT` | `FK → users(user_id) ON DELETE SET NULL, NULL` | Quản trị viên cập nhật gần nhất |
| `updated_at` | `TIMESTAMPTZ` | `NN, DEFAULT NOW()` | Thời điểm sửa cấu hình |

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

## 13. Security and Safety Considerations (An toàn và Bảo mật)

### 13.1. Các nguyên tắc an toàn bắt buộc cho mô hình

1. **Trạng thái an toàn mặc định khi cấp nguồn và khi lỗi (Safe Default State):**
   - Trong khoảng vài trăm mili-giây khi ESP32 vừa cấp nguồn hoặc đang nạp code, các chân GPIO ở trạng thái trở kháng cao (floating). Mạch phần cứng bắt buộc chọn chân không phát xung lúc boot (như `GPIO26`) và lắp điện trở kéo xuống/kéo lên phù hợp với mức kích của module relay để **máy bơm luôn TẮT tuyệt đối khi vi điều khiển chưa sẵn sàng hoặc đang reset**.
2. **Không tự động bật lại máy bơm ngoài ý muốn sau khi khởi động lại:**
   - Trạng thái relay không bao giờ được lưu vào NVS. Kết nối MQTT dùng `clean_session = true` để xóa bỏ mọi lệnh điều khiển tồn đọng. Sau khi khởi động lại, bơm chỉ có thể bật nếu cảm biến lửa đọc và xác nhận mới đủ `N` chu kỳ liên tiếp, hoặc có lệnh mới hợp lệ từ người dùng.
3. **Giới hạn thời gian cứng trên mọi nhánh kích hoạt máy bơm:**
   - Bơm tự động bị giới hạn bởi `max_pump_duration_sec`, chu kỳ nghỉ `PUMP_REST_SEC` và khóa cứng `LOCKOUT` sau tối đa 3 lượt.
   - Bơm thủ công bắt buộc có `duration_sec <= 60s` đếm ngược trực tiếp bằng `millis()` trên ESP32 (dù Backend hay WiFi sập ngay sau khi vừa bật bơm thủ công, ESP32 vẫn tự tắt bơm đúng hẹn).
4. **Cấm phun nước khi rò rỉ khí gas:**
   - Nước không dập được khí gas rò rỉ mà còn làm tăng nguy cơ chập điện đánh tia lửa gây nổ. Khi ở `ALARM_GAS`, cả nhánh tự động lẫn lệnh thủ công `PUMP_ON` đều bị khóa cứng tại firmware (`GAS_HAZARD`) và kiểm tra chéo bằng `CHECK` constraint trong CSDL.
5. **Cách ly điện – nước trong mô hình vật lý:**
   - Máy bơm dùng nguồn DC điện áp thấp riêng (`5–12V`), **không lấy nguồn từ chân `5V`/`3.3V` của board ESP32**, có lắp **diode chống dòng điện ngược (flyback diode)**, **cầu chì bảo vệ quá dòng** và khuyến nghị mắc nối tiếp một **công tắc gạt cơ khí ngắt nguồn bơm khẩn cấp** bên ngoài hộp mạch. Khu vực phun nước thử nghiệm phải có vách ngăn tách biệt hoàn toàn với hộp chứa mạch điện.

### 13.2. Bảo mật hệ thống ở mức phù hợp đồ án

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

## 15. Implementation Priorities (Lộ trình thực hiện và Kiểm thử)

### 15.1. Thứ tự triển khai theo giai đoạn (từ lõi bắt buộc đến tùy chọn)

Nhóm sinh viên triển khai tuần tự 6 giai đoạn; kết thúc mỗi giai đoạn đều có sản phẩm chạy được để kiểm thử ngay:

| Giai đoạn | Hạng mục công việc                                                                                                                                                                                                                                                            | Ưu tiên | Kết quả bàn giao & Tiêu chí đạt                                                                                                                                              |
| :-------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GĐ 1**  | **Firmware an toàn cục bộ trên ESP32-DevKit** (chưa cần WiFi/MQTT): đọc & lọc ADC, phát hiện đứt dây cảm biến, cờ `mq_warmup`, máy trạng thái cháy/gas, máy trạng thái máy bơm, nút tắt còi vật lý, Watchdog                                                                  | **P0**  | Rút hoàn toàn mạng WiFi, mạch vẫn tự phát hiện lửa/gas, chống báo giả dưới `N` giây, bật còi/bơm đúng luật và tự ngắt an toàn                                                |
| **GĐ 2**  | **Hạ tầng Backend, Mosquitto & PostgreSQL:** dựng DB 9 bảng + migration, cấu hình Mosquitto (`password_file`, `acl_file`), viết MQTT Ingest xử lý `telemetry`, `event` (khử trùng lặp theo `rev`), `status`                                                                   | **P0**  | ESP32 gửi dữ liệu thật vào DB; khởi động lại ESP32 hoặc gửi lặp bản tin không sinh dữ liệu rác/trùng                                                                         |
| **GĐ 3**  | **Hàng đợi NVS Offline & Đồng bộ NTP trên ESP32-DevKit:** lưu vòng 10 sự cố trong NVS, reconnect backoff, đóng sự cố treo `DEVICE_REBOOT` khi khởi động lại                                                                                                                   | **P0**  | Rút nguồn WiFi Router, gây cháy thử nghiệm, bật lại Router → sự cố tự đồng bộ đầy đủ lên DB                                                                                  |
| **GĐ 4**  | **FCM Outbox, HTTPS Tunnel & React PWA giám sát cơ bản:** tích hợp Firebase Admin SDK + job nền gửi FCM; xây dựng React PWA (`vite-plugin-pwa` + `firebase-messaging-sw.js`), API đăng nhập, đăng ký/xóa `fcm_tokens`, `/api/status`, biểu đồ và trang sự cố qua HTTPS Tunnel | **P0**  | Hoàn chỉnh toàn bộ luồng **MVP bắt buộc**: phát hiện cháy → chữa cháy tại chỗ → lưu DB → nhận Web Push trên điện thoại → chạm thông báo mở thẳng trang sự cố trong React PWA |
| **GĐ 5**  | **Điều khiển từ xa & Quản trị trên React PWA:** lệnh `PUMP_ON`, `PUMP_OFF`, `SILENCE_ALARM` kèm `cmd/ack` và `TIMEOUT`; cấu hình ngưỡng từ xa (`config/ack`); phát hiện `OFFLINE`; trang quản lý thiết bị/người dùng                                                          | **P1**  | Giao diện React PWA hiển thị trung thực trạng thái bơm; chặn lệnh bật bơm khi rò gas; báo mất kết nối sau `<= 90s`                                                           |
| **GĐ 6**  | **Tích hợp ESP32-CAM chụp và đồng bộ ảnh sự cố:** giao tiếp UART `START`/`STOP`, lưu thẻ SD 1-bit, HTTP upload nhị phân + `/complete`, đẩy thông báo `INCIDENT_PHOTO` mở thẳng chi tiết chuỗi ảnh sự cố trên React PWA                                                        | **P2**  | Khi có báo động, trang sự cố trên React PWA hiển thị đầy đủ chuỗi ảnh hiện trường và nhận thông báo khi ảnh đồng bộ xong (kể cả gửi bù sau mất mạng)                         |

### 15.2. Danh sách kịch bản kiểm thử nghiệm thu (Acceptance Test Cases)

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

---

## Phụ lục B. Đề xuất linh kiện và Sơ đồ chân GPIO (Tham khảo lắp mạch)

> Các thông số linh kiện và gán chân dưới đây là cấu hình tham chiếu an toàn cho ESP32, nhóm cần đối chiếu lại với sơ đồ chân của module thực tế mua về trước khi cấp nguồn.

### B.1. Danh mục linh kiện cơ bản (BOM)

| Nhóm                 | Linh kiện đề xuất                                                                                   | Lưu ý kỹ thuật bắt buộc khi lắp ráp                                                                                                                                                          |
| :------------------- | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Điều khiển chính** | Board `ESP32-DevKit-V1` (30 hoặc 38 chân)                                                           | Dùng cáp USB tốt hoặc cấp nguồn `5V` ổn định vào chân `VIN`                                                                                                                                  |
| **Cảm biến lửa**     | Module cảm biến lửa hồng ngoại (760–1100 nm) có chân `AO`                                           | Cấp `3.3V` để ngõ ra `AO` nằm trong dải `0–3.3V` an toàn cho ADC ESP32; đảo chiều `4095 - raw` trong code nếu module xuất áp thấp khi gặp lửa                                                |
| **Cảm biến khói**    | Module `MQ-2` (ngõ ra Analog `AO`)                                                                  | Cần nguồn đốt tim `5V` đủ dòng; dùng **mạch chia áp điện trở** (ví dụ `10kΩ` + `20kΩ`) trên chân `AO` để hạ mức đỉnh `5V` xuống `<= 3.3V` trước khi đưa vào chân ESP32                       |
| **Cảm biến gas**     | Module `MQ-6` hoặc `MQ-5` (chuyên LPG/butan, ngõ ra `AO`)                                           | **Tách riêng cảm biến gas với MQ-2** để phân biệt được tình huống chỉ rò khí gas với khói cháy; hạ áp `AO` xuống `<= 3.3V` tương tự MQ-2                                                     |
| **Cơ cấu chữa cháy** | Máy bơm nước mini chìm/màng `5V` hoặc `12V DC` + Module Relay 1 kênh có cách ly quang (Optocoupler) | Nguồn nuôi máy bơm **tách riêng** với đường `3.3V` của ESP32 (nối chung `GND`); mắc diode chống xung ngược `1N4007` song song hai cực motor bơm, cầu chì bảo vệ và công tắc cơ ngắt khẩn cấp |
| **Báo động tại chỗ** | Còi chip chủ động (Active Buzzer `3.3V/5V` qua transistor kích) + Đèn LED đỏ + Nút nhấn nhả         | Nút nhấn nối giữa chân GPIO và `GND` (dùng điện trở kéo lên nội `INPUT_PULLUP`, chống dội phím 50 ms trong phần mềm)                                                                         |
| **Khối Camera (P2)** | `ESP32-CAM` (AI-Thinker OV2640) + Thẻ MicroSD `<= 16 GB` (FAT32)                                    | Cấp nguồn `5V >= 2A` ổn định riêng cho ESP32-CAM để tránh sụt áp khởi động lại (brown-out) khi bật WiFi và ghi thẻ SD                                                                        |

### B.2. Bảng phân bổ chân GPIO trên ESP32-DevKit

Toàn bộ các ngõ vào tương tự (Analog) bắt buộc gán vào cụm **ADC1 (`GPIO32 – GPIO39`)**, tuyệt đối không dùng các chân thuộc ADC2 vì bộ ADC2 của ESP32 bị xung đột phần cứng khi bật WiFi.

| Chức năng                      |         Chân ESP32-DevKit          | Chế độ             | Ghi chú an toàn phần cứng                                                                      |
| :----------------------------- | :--------------------------------: | :----------------- | :--------------------------------------------------------------------------------------------- |
| Cảm biến lửa (`AO`)            |              `GPIO34`              | `INPUT` (ADC1_CH6) | Chân chỉ đọc (input-only), không có điện trở kéo nội                                           |
| Cảm biến khói MQ-2 (`AO`)      |              `GPIO35`              | `INPUT` (ADC1_CH7) | Chân chỉ đọc; qua cầu phân áp `<= 3.3V`                                                        |
| Cảm biến gas MQ-6 (`AO`)       |              `GPIO32`              | `INPUT` (ADC1_CH4) | Qua cầu phân áp `<= 3.3V`                                                                      |
| Điều khiển Relay máy bơm       |              `GPIO26`              | `OUTPUT`           | Không phát xung lạ lúc boot; lắp trở kéo ngoài (`10kΩ`) giữ mức ngắt relay khi chip đang reset |
| Điều khiển Còi báo động        |              `GPIO27`              | `OUTPUT`           | Kích qua transistor NPN/MOSFET nếu còi ăn dòng `> 15 mA`                                       |
| Điều khiển Đèn LED cảnh báo    |              `GPIO25`              | `OUTPUT`           | Mắc nối tiếp điện trở hạn dòng `220Ω – 330Ω`                                                   |
| Nút nhấn vật lý tắt còi        |              `GPIO33`              | `INPUT_PULLUP`     | Nhấn xuống mức `LOW`; lọc chống dội phím bằng phần mềm                                         |
| UART2 giao tiếp ESP32-CAM (P2) | `GPIO17` (`TX2`), `GPIO16` (`RX2`) | `UART2`            | `GPIO17` nối `GPIO13 (RX)` của CAM; `GPIO16` nối `GPIO4 (TX)` của CAM; nối chung `GND`         |
