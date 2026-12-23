# 00. TỔNG QUAN HỆ THỐNG, PHẠM VI & ĐIỀU HƯỚNG TÀI LIỆU

---

## Hướng dẫn điều hướng tài liệu

Bộ hồ sơ thiết kế hệ thống được tổ chức thành **10 tệp trọng tâm**. Luôn đọc `docs/00_OVERVIEW.md` và `docs/PROGRESS.md` trước, sau đó mở đúng tệp liên quan đến hạng mục đang thực hiện:

| Tệp đặc tả                                   | Nội dung chính                                                                                                                                                                                                                       | Khi nào cần đọc                                                                            |
| :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| **`docs/00_OVERVIEW.md`** _(Tệp hiện tại)_   | Mục tiêu, 4 nguyên tắc cốt lõi, Tác nhân, Yêu cầu chức năng (`FR`) & phi chức năng (`NFR`), lượng hóa lợi ích, thuyết minh công nghệ, kiến trúc & lộ trình                                                                           | Bắt đầu phiên làm việc; đối chiếu phạm vi, nguyên tắc Edge-first hoặc lý do chọn công nghệ |
| **`docs/01_CONTRACTS_MQTT_AND_FCM.md`**      | Ma trận giao thức, Mosquitto ACL, Topic/QoS/Retain/LWT, cấu trúc JSON chuẩn (`v: 1`), chu kỳ gửi và luồng thông báo FCM HTTP v1                                                                                                      | Lập trình MQTT trên ESP32 hoặc Backend; cấu hình Mosquitto; tích hợp Firebase Admin SDK    |
| **`docs/02_FIRMWARE_ESP32_DEVKIT.md`**       | Quy tắc chống báo giả, FSM phát hiện cháy 4 trạng thái (`NORMAL`/`WARNING`/`ALARM_GAS`/`ALARM_FIRE`), bơm 3 chế độ (`OFF`/`AUTO`/`MANUAL`), an toàn phần cứng & sơ đồ chân GPIO                                                      | Viết firmware `ESP32-DevKit` (`src/main.cpp`), đấu nối cảm biến, relay bơm, còi, nút nhấn  |
| **`docs/04_DATABASE_SCHEMA.md`**             | Sơ đồ ER và lược đồ 8 bảng PostgreSQL (`users`, `fcm_tokens`, `refresh_tokens`, `devices`, `device_configs`, `sensor_readings`, `incidents`, `device_commands`)                                                                      | Viết SQL migration, định nghĩa Entity/Query trên Backend                                   |
| **`docs/05_BACKEND_API_AND_JOBS.md`**        | Vòng đời lệnh điều khiển từ xa (`PENDING`/`EXECUTED`/`REJECTED`/`TIMEOUT`), danh sách REST API (`/api/*`) và các tác vụ định kỳ trong tiến trình                                                                                     | Triển khai REST API, MQTT handler, phân quyền RBAC và timer trên Backend                   |
| **`docs/06_FRONTEND_REACT_PWA.md`**          | Các màn hình React PWA, ma trận đồng bộ trạng thái bơm (No-Optimistic-UI), `firebase-messaging-sw.js` điều hướng sâu tới `/incidents/{id}` và vòng đời `fcm_tokens`                                                                  | Xây dựng giao diện Dashboard, biểu đồ, lịch sử sự cố, điều khiển bơm/tắt còi và Web Push   |
| **`docs/07_OPS_SECURITY_AND_QA.md`**         | Xử lý sự cố, kiến trúc bảo mật (mTLS, JWT, OWASP IoT Top 10, danh mục 12 mục), triển khai Docker/Mosquitto, 8 ca kiểm thử nghiệm thu (`TC-01`..`TC-08`), 3 ca bảo mật (`SEC-01`..`SEC-03`) & 2 kịch bản bất lợi (`ADV-01`..`ADV-02`) | Triển khai Mosquitto/Docker, HTTPS Tunnel, kiểm tra bảo mật và chạy kiểm thử nghiệm thu    |
| **`docs/08_BOM_WIRING_AND_HANDOVER.md`**     | Danh mục vật tư (BOM) kèm giá khảo sát, sơ đồ đấu nối mạch điện, và **Hồ sơ bàn giao 6 phần** (danh sách tài sản, hướng dẫn người vận hành, bảng xử lý sự cố)                                                                        | Mua sắm/lắp ráp phần cứng, bàn giao hệ thống                                               |
| **`docs/09_PROJECT_MANAGEMENT_AND_LOGS.md`** | Nhật ký lỗi & bài học thực tế Rubric                                                                                                                                                                                                 | Theo dõi rủi ro, ghi nhật ký lỗi/vận hành thử                                              |
| **`docs/PROGRESS.md`**                       | Danh mục kiểm tra tiến độ triển khai qua 4 Giai đoạn cốt lõi (`Phase 1` → `Phase 4`) và các mốc hoàn thiện bàn giao                                                                                                                  |

---

## 1. Tổng quan dự án

### 1.1. Bối cảnh & Mục tiêu hệ thống

Xây dựng nguyên mẫu hệ thống IoT cảnh báo cháy và rò rỉ khí gas tự động phục vụ phòng thí nghiệm, nhà ở hoặc kho nhỏ với các mục tiêu:

- Phát hiện sớm bất thường về **ngọn lửa (cảm biến lửa IR)** và **khí gas dễ cháy (`MQ-6`)** trực tiếp trên vi điều khiển `ESP32-DevKit`, đồng thời theo dõi **nhiệt độ & độ ẩm môi trường (`DHT11`)** (chỉ phục vụ quan sát môi trường, không kích hoạt báo cháy).
- Tự động điều khiển **còi báo động và LED trạng thái tại chỗ** khi xác nhận nguy cơ; **tự động bật máy bơm nước khi xác nhận cháy (`ALARM_FIRE`)** và **khóa cứng máy bơm nước khi rò rỉ khí gas (`ALARM_GAS`)** ngay cả khi mất hoàn toàn Wi-Fi hoặc máy chủ.
- Truyền dữ liệu đo trực tiếp và sự kiện chuyển trạng thái qua **MQTTS (TLS 1.2 + mTLS)** về máy chủ **NestJS + PostgreSQL** và gửi thông báo đẩy **FCM HTTP v1 Web Push**.
- Cung cấp ứng dụng **React PWA** (cài đặt được trên máy tính & điện thoại) để nhận thông báo đẩy, theo dõi trạng thái trực tiếp, xem biểu đồ/lịch sử sự cố và gửi lệnh bật/tắt bơm hoặc tắt còi từ xa có kiểm tra an toàn (không dùng Optimistic UI).

### 1.2. Bốn nguyên tắc thiết kế cốt lõi

1. **Edge-first & An toàn cục bộ (Local Fail-safe):** `ESP32-DevKit` tự đọc cảm biến, xác nhận nguy cơ và điều khiển còi, LED, relay máy bơm mỗi 1 giây. Wi-Fi, Backend, CSDL, FCM và React PWA **TUYỆT ĐỐI KHÔNG nằm trên đường dẫn an toàn tối quan trọng**.
2. **Tách biệt rạch ròi trách nhiệm:** Firmware biên chịu trách nhiệm phát hiện vật lý và chấp hành an toàn; Backend chịu trách nhiệm xác thực, lưu trữ, quản lý bản ghi sự cố và gửi FCM Push. **FCM chỉ hoạt động một chiều (Backend → React PWA)**; không sử dụng Firebase Realtime Database hay Firestore để điều khiển thiết bị.
3. **Không đánh đồng "Đã gửi lệnh" với "Đã thực thi lệnh":** Mọi lệnh từ xa đi qua chuỗi `React PWA` → `Backend REST API` → `Mosquitto MQTT` → `ESP32-DevKit` → `cmd/ack` + `telemetry`. Giao diện chỉ cập nhật trạng thái `pump_on` theo telemetry thực tế từ thiết bị.
4. **Đơn giản phù hợp đồ án (Tránh phức tạp hóa không cần thiết):** Firmware Arduino một tệp gọn gàng trên `ESP32-DevKit`, Backend NestJS nguyên khối (dùng dấu thời gian `NOW()` của máy chủ và gọi trực tiếp Firebase Admin SDK), một CSDL PostgreSQL, một Mosquitto Broker, và React PWA dùng HTTP Polling chu kỳ 3 giây.

---

## 2. Phạm vi và Yêu cầu hệ thống

### 2.1. Các tác nhân (Actors)

| Tác nhân                        | Tóm tắt vai trò                                                                                                                                         |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Người vận hành (`OPERATOR`)** | Đăng nhập React PWA, nhận FCM Web Push, xem Dashboard trực tiếp, biểu đồ cảm biến và lịch sử sự cố; gửi lệnh bật/tắt bơm thủ công & tắt còi từ xa       |
| **Quản trị viên (`ADMIN`)**     | Toàn bộ quyền của `OPERATOR` + cấu hình ngưỡng cảm biến/thời gian bơm và quản lý danh sách thiết bị IoT, tài khoản người dùng                           |
| **ESP32-DevKit (`CONTROLLER`)** | Đọc cảm biến (chu kỳ 1s), chạy FSM phát hiện cháy 4 trạng thái & điều khiển bơm 3 chế độ tại chỗ, gửi MQTT telemetry/event, kiểm tra an toàn lệnh từ xa |
| **FCM (`FCM HTTP v1`)**         | Chuyển phát thông báo đẩy Web Push một chiều từ Backend tới Service Worker của React PWA                                                                |

#### Sơ đồ Use Case tổng thể hệ thống

```mermaid
flowchart LR
    OP(["Người vận hành (OPERATOR)"])
    AD(["Quản trị viên (ADMIN)"])
    ESP(["ESP32-DevKit (CONTROLLER)"])
    FCM(["FCM HTTP v1"])

    AD -.->|"Kế thừa toàn bộ quyền"| OP

    subgraph SYS ["Hệ thống Cảnh báo & Chữa cháy Thông minh (Fire Detector v2)"]
        subgraph UC_AUTH ["Xác thực & Hồ sơ"]
            UC1("Đăng nhập / Đăng xuất / Đổi mật khẩu")
            UC2("Đăng ký nhận thông báo Web Push")
        end
        subgraph UC_MON ["Giám sát & Sự cố"]
            UC3("Xem Dashboard trực tiếp (poll 3s)")
            UC4("Xem biểu đồ lịch sử cảm biến")
            UC5("Xem danh sách & chi tiết sự cố")
            UC6("Nhận cảnh báo đẩy & mở thẳng sự cố")
        end
        subgraph UC_CTRL ["Điều khiển từ xa"]
            UC7("Bật / Tắt máy bơm thủ công (1-60s)")
            UC8("Tắt còi báo động từ xa")
            UC9("Xem nhật ký lệnh điều khiển")
        end
        subgraph UC_ADM ["Quản trị hệ thống"]
            UC10("Cấu hình ngưỡng cảm biến & thời gian bơm")
            UC11("Quản lý thiết bị IoT (Thêm/Sửa/Xóa)")
            UC12("Quản lý tài khoản & phân quyền người dùng")
        end
        subgraph UC_EDGE ["An toàn biên tự trị"]
            UC13("Đọc cảm biến & xác nhận cháy/gas cục bộ")
            UC14("Tự động bật bơm khi cháy / khóa bơm khi rò gas")
            UC15("Báo cháy hoặc dừng khẩn cấp bằng nút cứng GPIO14")
        end
    end

    OP --> UC1
    OP --> UC2
    OP --> UC3
    OP --> UC4
    OP --> UC5
    OP --> UC6
    OP --> UC7
    OP --> UC8
    OP --> UC9

    AD --> UC10
    AD --> UC11
    AD --> UC12

    ESP --> UC13
    ESP --> UC14
    ESP --> UC15
    UC6 -.->|"Chuyển phát Push"| FCM
```

### 2.2. Yêu cầu chức năng (Functional Requirements)

| Mã        | Mô tả yêu cầu                                                                                                                                          | Thành phần                  | Ưu tiên |
| :-------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :-----: |
| **FR-01** | Đọc cảm biến lửa và khí gas mỗi 1s với trung bình 5 mẫu và thời gian làm nóng `mq_warmup` 60s sau khởi động; đọc `DHT11` mỗi 2s để giám sát môi trường | ESP32-DevKit                | **P0**  |
| **FR-02** | Xác nhận cháy/rò rỉ gas qua `N` chu kỳ liên tiếp (`confirm_cycles_n`); điều khiển còi báo động và LED trạng thái tại chỗ                               | ESP32-DevKit                | **P0**  |
| **FR-03** | Tự động bật/giữ/ngắt bảo vệ máy bơm nước ở trạng thái `ALARM_FIRE`; khóa cứng máy bơm khi ở trạng thái `ALARM_GAS`                                     | ESP32-DevKit                | **P0**  |
| **FR-04** | Gửi `telemetry` định kỳ, `event` khi chuyển trạng thái và `status` (retained + LWT) qua MQTTS                                                          | ESP32-DevKit + Mosquitto    | **P0**  |
| **FR-05** | Tiếp nhận dữ liệu MQTT vào PostgreSQL bằng dấu thời gian máy chủ (`NOW()`); tự động mở, nâng cấp và đóng bản ghi `incidents`                           | Backend + PostgreSQL        | **P0**  |
| **FR-06** | Quản lý `fcm_tokens` khi đăng nhập/đăng xuất và gửi thông báo đẩy FCM HTTP v1 trực tiếp khi trạng thái sự cố thay đổi                                  | React PWA + Backend + FCM   | **P0**  |
| **FR-07** | React PWA: đăng nhập, Service Worker Web Push điều hướng sâu tới `/incidents/{id}`, Dashboard trực tiếp (poll 3s), biểu đồ cảm biến, lịch sử sự cố     | React PWA + Backend         | **P0**  |
| **FR-08** | Giám sát trạng thái `ONLINE`/`OFFLINE` của thiết bị qua MQTT LWT + bộ quét quá hạn 90s                                                                 | Backend + Mosquitto         | **P1**  |
| **FR-09** | Điều khiển từ xa `PUMP_ON` (`duration_sec` 1–60s) và `PUMP_OFF` có kiểm tra an toàn trên ESP32, phản hồi `cmd/ack`, timeout 10s và No-Optimistic-UI    | React PWA + Backend + ESP32 | **P1**  |
| **FR-10** | Hỗ trợ nút cứng báo cháy/dừng khẩn cấp tại chỗ (`GPIO14`, giữ 5s), nút cấu hình Wi-Fi (`GPIO33`, giữ 5s) và lệnh tắt còi từ xa `SILENCE_ALARM`         | ESP32 + React PWA + Backend | **P1**  |
| **FR-11** | Cập nhật từ xa ngưỡng cảm biến & thời gian bơm qua MQTT retained `fire/{id}/config` và lưu bền vững vào `Preferences` (NVS) trên ESP32                 | React PWA + Backend + ESP32 | **P1**  |
| **FR-12** | Chức năng quản trị (`ADMIN`) thêm/sửa/xóa thiết bị IoT và quản lý tài khoản người dùng                                                                 | React PWA + Backend         | **P1**  |

### 2.3. Yêu cầu phi chức năng (Non-Functional Requirements — Đo lường & Nghiệm thu được)

| Mã         | Hạng mục                        | Yêu cầu định lượng                                                                                                                                                 | Cách kiểm chứng khi nghiệm thu                                                                                                  |
| :--------- | :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **NFR-01** | **Phản ứng an toàn cục bộ**     | Từ khi cảm biến xác nhận đủ `N = 5s` lửa đến khi bật còi + LED + relay bơm ≤ **1 giây**, kể cả khi mất Wi-Fi/Server                                                | Ngắt Wi-Fi, đốt bật lửa trước cảm biến IR trong 5s và bấm giờ phản hồi relay/còi (`TC-01`)                                      |
| **NFR-02** | **Độ trễ cảnh báo từ xa**       | Từ khi ESP32 chuyển trạng thái `ALARM_FIRE`/`ALARM_GAS` đến khi nhận thông báo FCM Web Push trên trình duyệt/điện thoại ≤ **5 giây** (trong điều kiện có Internet) | Kích hoạt báo cháy thật khi có mạng, đo chênh lệch thời gian giữa log `[EVENT]` trên Serial và lúc thông báo hiển thị (`TC-06`) |
| **NFR-03** | **Độ trễ lệnh điều khiển**      | Lệnh `PUMP_ON` / `PUMP_OFF` từ React PWA tới khi ESP32 thực thi và trả `cmd/ack` ≤ **2 giây** (timeout tối đa **10 giây**)                                         | Bấm nút `"Bật bơm"` trên Dashboard, so sánh `issued_at` và `acked_at` trong `/api/commands` (`TC-07`)                           |
| **NFR-04** | **Chu kỳ gửi & lưu trữ**        | Gửi telemetry mỗi **5s** ở `NORMAL`, mỗi **1s** khi có sự cố; lưu trữ lịch sử `sensor_readings` tối thiểu **30 ngày** và tự động dọn dẹp hằng ngày                 | Kiểm tra log `sensor_readings` và unit test cron job dọn dữ liệu cũ hơn `READINGS_RETENTION_DAYS`                               |
| **NFR-05** | **Độ ổn định & độ tin cậy**     | Thiết bị chạy liên tục tối thiểu **24 giờ** không cần khởi động lại thủ công; vận hành thử **7 ngày** đạt tỷ lệ bản tin đến đích **> 99%**                         | Theo dõi nhật ký vận hành thử 7 ngày (`docs/09_PROJECT_MANAGEMENT_AND_LOGS.md`) và đếm số bản tin                               |
| **NFR-06** | **Bảo mật kênh truyền & API**   | 100% lưu lượng ESP32 ↔ Broker mã hóa **MQTTS TLS 1.2 + mTLS (`:8883`)**; 100% API nghiệp vụ yêu cầu JWT + RBAC + Rate Limiting                                     | Bắt gói Wireshark trên cổng `8883` (`SEC-02`), thử kết nối không có cert (`SEC-01`), và chạy bộ test `401/403/429` (`SEC-03`)   |
| **NFR-07** | **Khả năng triển khai lại**     | Toàn bộ hệ thống phía server dựng lại được bằng **Docker Compose** trong ≤ **5 phút** từ kho mã nguồn sạch                                                         | Thực hiện phép thử bàn giao theo `README.md` và `docker compose up -d --build`                                                  |
| **NFR-08** | **Khả năng chịu lỗi phần cứng** | Khi mất điện/treo firmware, Hardware Watchdog **10s** tự reset về trạng thái an toàn (`Pump = OFF`, `Buzzer = OFF`); máy bơm tự ngắt sau tối đa `60s` liên tục     | Nhấn nút `RST` vật lý hoặc duy trì lửa > 60s để kiểm chứng `pump_limit = true` (`TC-05`)                                        |

### 2.4. Lượng hóa lợi ích kỳ vọng & Phân tích độ nhạy (Mục 1.6)

- **Bài toán chi phí đầu tư (CAPEX):** Chi phí phần cứng nguyên mẫu cho 1 vùng giám sát khoảng **~420.000 VNĐ** (chi tiết tại `docs/08_BOM_WIRING_AND_HANDOVER.md`), trong khi máy chủ tận dụng máy tính nội bộ/Raspberry Pi sẵn có và phần mềm nguồn mở miễn phí (PostgreSQL, Mosquitto, NestJS, React, FCM miễn phí).
- **Lợi ích kỳ vọng:** Rút ngắn thời gian phát hiện và dập lửa ban đầu từ **5–15 phút** (phát hiện thủ công khi không có người trực) xuống **< 6 giây** (tự động kích hoạt bơm cục bộ + gửi cảnh báo tức thời tới điện thoại), giảm thiểu thiệt hại tài sản phòng thí nghiệm/kho nhỏ (ước tính thiết bị điện tử trị giá 50–200 triệu VNĐ).
- **Phân tích độ nhạy theo 2 kịch bản:**
  - **Kịch bản cơ sở (1 phòng lab / 1 điểm giám sát):** Chỉ cần ngăn chặn sớm **1 sự cố cháy nhỏ** (thiệt hại tránh được ~10–30 triệu VNĐ) thì giá trị bảo vệ đã gấp **23–70 lần** chi phí đầu tư thiết bị (~420.000 VNĐ) và chi phí điện duy trì không đáng kể (~15.000 VNĐ/tháng).
  - **Kịch bản mở rộng (5 khu vực / 5 bộ ESP32-DevKit dùng chung 1 server):** Tổng chi phí phần cứng ~2,1 triệu VNĐ; chi phí biên mỗi điểm giám sát mới chỉ bằng giá phần cứng (~420.000 VNĐ), thời gian tích hợp thêm mỗi thiết bị mới ≤ 10 phút nhờ quy trình `init-certs.sh` + đăng ký qua `/devices`.

### 2.5. Các quy ước kỹ thuật chung

- **Quy ước ADC thống nhất (`0–4095`):** Mọi giá trị cảm biến nguy hiểm đều là số nguyên 12-bit trong đó **giá trị càng cao = mức độ nguy hiểm càng lớn** (cảm biến lửa IR mức thấp tích cực được đảo `4095 - raw` ngay khi đọc).
- **Dấu thời gian do máy chủ gán:** Backend gán `NOW()` (UTC) khi tiếp nhận gói tin MQTT (ESP32 vẫn đồng bộ NTP không chặn để xác minh hạn chứng thư X.509 mTLS).
- **Ngữ nghĩa trạng thái bơm:** Hệ thống không gắn cảm biến lưu lượng nước; `pump_on` biểu thị trạng thái đóng/ngắt điện thực tế của chân relay máy bơm trên ESP32.
- **HTTPS cho Web Push:** React PWA và `/api` đi qua cùng một origin (Nginx reverse proxy `/api/*`) và có thể đưa ra Internet qua HTTPS Tunnel (`Tailscale Funnel` hoặc `Cloudflare Tunnel`) để trình duyệt di động cấp quyền Service Worker Web Push, trong khi Mosquitto `:1883` và PostgreSQL `:5432` chỉ lắng nghe trên `127.0.0.1`.

---

## 3. Kiến trúc hệ thống & Trách nhiệm từng thành phần

```mermaid
flowchart LR
    subgraph EDGE ["Lớp Thiết bị Biên (LAN 2.4 GHz)"]
        SEN["Cảm biến Lửa IR, Khí Gas MQ-6, DHT11 + Nút nhấn"] --> DK["ESP32-DevKit (Bộ điều khiển an toàn cục bộ)"]
        DK --> ACT["Relay Máy bơm, Còi báo động, LED trạng thái"]
    end

    subgraph SERVER ["Lớp Máy chủ (Docker Compose - LAN)"]
        MQ["Mosquitto MQTTS (:8883 mTLS / :1883 nội bộ)"] <--> BE["NestJS Monolith (:8080)"]
        BE <--> DB[("PostgreSQL 17 (:5432)")]
        FE["React PWA + Nginx (:3000, proxy /api/*)"] <--> BE
    end

    subgraph CLIENT ["Lớp Ứng dụng & Thông báo Đẩy"]
        FCM["FCM HTTP v1 API"] -->|"Web Push"| USER["Trình duyệt / Mobile PWA"]
    end

    DK <-->|"MQTTS: telemetry, event, status, cmd, config"| MQ
    USER <-->|"HTTP / HTTPS Tunnel"| FE
    BE -->|"Firebase Admin SDK"| FCM
```

### Các Anti-Responsibilities (Những việc mỗi thành phần TUYỆT ĐỐI KHÔNG được làm)

- **Backend KHÔNG ĐƯỢC** tự so sánh ngưỡng ADC thô để kết luận cháy/rò rỉ gas (phải tin cậy hoàn toàn vào chuyển trạng thái từ `ESP32-DevKit`), **KHÔNG ĐƯỢC** tự ý bật/tắt máy bơm, và **KHÔNG ĐƯỢC** gán `pump_on = true` khi chưa nhận telemetry xác nhận từ ESP32.
- **React PWA KHÔNG ĐƯỢC** áp dụng Optimistic UI cho điều khiển chấp hành (nhãn trạng thái máy bơm chỉ cập nhật từ `latest_reading.pump_on`, tuyệt đối không tự đổi màu ngay khi bấm nút).
- **Firebase / FCM KHÔNG ĐƯỢC** dùng để điều khiển thiết bị hai chiều (không dùng Firestore hay Realtime Database).

---

## 4. Thuyết minh lựa chọn công nghệ & So sánh phương án thay thế (Bước 4)

| Hạng mục                        | Phương án đã chọn                          | Phương án thay thế đã cân nhắc       | Lý do chọn & Lý do loại bỏ phương án thay thế                                                                                                                                                                                                                                                                        |
| :------------------------------ | :----------------------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vi điều khiển**               | `ESP32-DevKit`                             | Arduino Uno + ESP-01; Raspberry Pi   | ESP32 tích hợp sẵn Wi-Fi, nhiều chân ADC1 (12-bit), hỗ trợ mTLS (mbedTLS) và NVS `Preferences` với giá rẻ (~100k). Arduino Uno thiếu Wi-Fi/TLS; Raspberry Pi quá đắt và tốn điện, không có ADC tích hợp                                                                                                              |
| **Giao thức Thiết bị ↔ Server** | **MQTTS (TLS 1.2 + mTLS)**                 | HTTP/REST; CoAP; LoRaWAN             | Bài toán trong phòng/khuôn viên có sẵn Wi-Fi và cần điều khiển 2 chiều độ trễ thấp + LWT phát hiện mất kết nối tức thì. HTTP tốn overhead khi gửi mỗi 1s và khó đẩy lệnh xuống thiết bị; LoRaWAN dư thừa và không phù hợp gửi liên tục 1s/lần                                                                        |
| **Cơ sở dữ liệu**               | **PostgreSQL 17**                          | MongoDB; InfluxDB                    | Cần đồng thời dữ liệu quan hệ chặt chẽ (`users`, `devices`, `incidents`, `device_commands` với khóa ngoại & partial unique index) và dữ liệu chuỗi thời gian (`sensor_readings` có composite index `(device_id, recorded_at DESC)`). Dùng 1 CSDL giúp giảm phức tạp vận hành hơn hẳn việc ghép InfluxDB + PostgreSQL |
| **Backend & Giao tiếp UI**      | **NestJS + REST Polling 3s + FCM HTTP v1** | WebSocket / Socket.IO; Firebase RTDB | REST Polling 3s đơn giản, tự phục hồi sau mất mạng, không tốn trạng thái kết nối dai dẳng; FCM HTTP v1 đánh thức điện thoại ngay cả khi tắt màn hình/đóng trình duyệt. Loại bỏ Firebase RTDB để tránh phụ thuộc nhà cung cấp (vendor lock-in) và đảm bảo toàn bộ dữ liệu nằm trên máy chủ tự chủ                     |
| **Triển khai Server**           | **Docker Compose (4 container)**           | Cài trực tiếp lên host / Cloud SaaS  | Tự chủ hạ tầng trong mạng LAN, không cần thẻ thanh toán quốc tế, không lo hết hạn mức gói miễn phí; dựng lại toàn hệ thống bằng một lệnh. Rủi ro phụ thuộc bên thứ ba duy nhất là FCM (chỉ dùng cho push ngoài mạng; khi mất Internet, hệ thống LAN và an toàn biên vẫn hoạt động 100%)                              |

---

## 5. Lộ trình triển khai tinh gọn (4 Giai đoạn cốt lõi)

|  Giai đoạn  | Hạng mục công việc chính                                                                                                  | Ưu tiên |
| :---------: | :------------------------------------------------------------------------------------------------------------------------ | :-----: |
| **Phase 1** | Firmware an toàn cục bộ một tệp trên `ESP32-DevKit` (đọc cảm biến tự trị, FSM 4 trạng thái, bơm 3 chế độ)                 | **P0**  |
| **Phase 2** | Mosquitto (MQTTS mTLS), PostgreSQL, NestJS MQTT Ingest & kết nối Wi-Fi/MQTTS trên `ESP32-DevKit`                          | **P0**  |
| **Phase 3** | FCM Web Push trực tiếp, HTTPS Tunnel & React PWA giám sát lõi (Đăng nhập, Dashboard, Biểu đồ, Sự cố — MVP)                | **P0**  |
| **Phase 4** | Điều khiển từ xa (`PUMP_ON`/`PUMP_OFF`/`SILENCE_ALARM` + `cmd/ack`), Cấu hình ngưỡng từ xa & Quản trị thiết bị/người dùng | **P1**  |
