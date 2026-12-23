# 08. DANH MỤC VẬT TƯ (BOM), SƠ ĐỒ ĐẤU NỐI & HỒ SƠ BÀN GIAO

---

## 1. Danh mục vật tư (Bill of Materials — BOM)

### 1.1. Bảng đối chiếu đại lượng cần đo ↔ Cảm biến

| Đại lượng / Chức năng                  | Cảm biến / Cơ cấu chọn                                         | Dải đo / Thông số quyết định                                           | Vai trò trong hệ thống                                           |
| :------------------------------------- | :------------------------------------------------------------- | :--------------------------------------------------------------------- | :--------------------------------------------------------------- |
| Ngọn lửa (tia hồng ngoại)              | Module cảm biến lửa IR (bước sóng 760–1100 nm)                 | Đầu ra tương tự `AO` (3.3V, active-low), góc quét ~60°                 | Phát hiện cháy tức thời từ giây 0 (`ALARM_FIRE`)                 |
| Khí gas dễ cháy (LPG, Butane, Propane) | Module cảm biến khí `MQ-6`                                     | Dải đo 200–10.000 ppm, nguồn gia nhiệt 5V, `AO` qua cầu chia áp ≤ 3.3V | Phát hiện rò rỉ gas (`WARNING` / `ALARM_GAS`), khóa bơm chống nổ |
| Nhiệt độ & Độ ẩm môi trường            | Cảm biến số `DHT11`                                            | Nhiệt độ 0–50 °C (±2 °C), Độ ẩm 20–90% RH (±5%)                        | Theo dõi điều kiện môi trường (chỉ quan sát, không báo cháy)     |
| Dập cháy cục bộ                        | Máy bơm nước mini DC 5–12V + Module Relay 1 kênh cách ly quang | Dòng bơm ~0.3–0.8A, nguồn rời 5–12V, diode `1N4007`                    | Tự động phun nước khi `ALARM_FIRE` hoặc chạy hẹn giờ từ xa       |
| Cảnh báo âm thanh & thị giác           | Còi chip Buzzer 5V + LED đỏ 5mm                                | Mạch lái NPN (`2N2222`/`S8050`) + điện trở `220Ω`                      | Báo động tại chỗ độc lập hoàn toàn với Wi-Fi/Server              |

### 1.2. Bảng dự toán vật tư (1 bộ thiết bị `dk-01`)

_(Giá khảo sát tham khảo tại các cửa hàng linh kiện điện tử Hà Nội — Hshop / Nshop / Shopee, cập nhật tháng 12/2026; nhóm cập nhật lại theo hóa đơn thực tế nếu có chênh lệch.)_

| STT | Tên linh kiện                                                                                        | Thông số quyết định                      |  SL  | Đơn giá (VNĐ) | Thành tiền (VNĐ) | Lý do lựa chọn                                                          |
| :-: | :--------------------------------------------------------------------------------------------------- | :--------------------------------------- | :--: | ------------: | ---------------: | :---------------------------------------------------------------------- |
|  1  | Bo mạch `ESP32-DevKit V1` (30/38 pin)                                                                | Wi-Fi 2.4 GHz, ADC1 12-bit, hỗ trợ mTLS  |  1   |       110.000 |          110.000 | Tích hợp Wi-Fi + TLS phần cứng/mbedTLS, đủ chân ADC1 & GPIO             |
|  2  | Module cảm biến lửa hồng ngoại (IR Flame)                                                            | 3.3V–5V, có cả chân `AO` và `DO`         |  1   |        20.000 |           20.000 | Phản hồi nhanh < 100 ms, đọc mức liên tục qua `AO` giúp lọc nhiễu 5 mẫu |
|  3  | Module cảm biến khí gas `MQ-6`                                                                       | Phát hiện LPG/gas bếp, nguồn 5V          |  1   |        35.000 |           35.000 | Nhạy với khí gas dân dụng, phổ biến, dễ mua dự phòng                    |
|  4  | Cảm biến nhiệt độ & độ ẩm `DHT11`                                                                    | Giao tiếp số 1 dây, 3.3V                 |  1   |        25.000 |           25.000 | Giao tiếp số đơn giản, không tốn thêm chân ADC                          |
|  5  | Module Relay 1 kênh 5V (cách ly quang)                                                               | Đóng cắt tải DC/AC, có optocoupler       |  1   |        20.000 |           20.000 | Cách ly nhiễu đóng cắt cuộn dây relay khỏi bo ESP32                     |
|  6  | Máy bơm nước mini chìm DC 5V–12V + ống dẫn                                                           | Lưu lượng 1–2 L/phút                     |  1   |        45.000 |           45.000 | An toàn điện áp thấp (không dùng bơm điện lưới 220V trong mô hình lab)  |
|  7  | Nguồn rời 5V/2A (cho ESP32 & MQ-6) + Nguồn rời 5–12V (cho bơm)                                       | Tách riêng nguồn logic và nguồn động lực |  2   |        40.000 |           80.000 | Tránh sụt áp (brown-out) làm reset ESP32 mỗi khi đóng bơm               |
|  8  | Còi Buzzer 5V, LED đỏ, 2 nút nhấn, Transistor NPN, Diode `1N4007`, Điện trở (`10kΩ`, `20kΩ`, `220Ω`) | Cầu chia áp MQ-6, dập xung ngược bơm     | 1 bộ |        35.000 |           35.000 | Bắt buộc về an toàn điện tử (bảo vệ chân ADC 3.3V & chống xung ngược)   |
|  9  | Breadboard / hộp nhựa, dây cắm Dupont, dây nguồn                                                     | Lắp ráp gọn, cố định phần cứng           | 1 bộ |        50.000 |           50.000 | Dễ kiểm tra, sửa chữa và mang đi bảo vệ                                 |
|     | **Tổng cộng (1 bộ nguyên mẫu)**                                                                      |                                          |      |               |      **420.000** | _(Nên dự phòng thêm 1 cảm biến lửa + 1 MQ-6 ~55.000 VNĐ)_               |

---

## 2. Sơ đồ đấu nối mạch điện thực tế (`ESP32-DevKit`)

```mermaid
flowchart LR
    subgraph PWR ["Nguồn điện (Tách riêng Logic & Động lực)"]
        P5V["Nguồn 5V/2A (Logic)"]
        P_PUMP["Nguồn rời 5-12V (Máy bơm)"]
        GND["GND Chung (Common Ground)"]
    end

    subgraph SENSORS ["Cụm Cảm biến & Nút nhấn"]
        FLAME["IR Flame (VCC 3.3V)"] -->|"AO"| G34["GPIO34 (ADC1)"]
        MQ6["MQ-6 Gas (VCC 5V)"] -->|"AO qua cầu chia áp 10kΩ + 20kΩ (≤3.3V)"| G32["GPIO32 (ADC1)"]
        DHT["DHT11 (VCC 3.3V)"] -->|"DATA"| G4["GPIO4 (1-Wire)"]
        BTN_ALARM["Nút Báo cháy / Dừng (giữ 5s)"] -->|"Active LOW tới GND"| G14["GPIO14 (INPUT_PULLUP)"]
        BTN_WIFI["Nút Cấu hình Wi-Fi (giữ 5s)"] -->|"Active LOW tới GND"| G33["GPIO33 (INPUT_PULLUP)"]
    end

    subgraph MCU ["ESP32-DevKit"]
        G34
        G32
        G4
        G14
        G33
        G26["GPIO26 (OUTPUT + trở kéo 10kΩ OFF)"]
        G27["GPIO27 (OUTPUT)"]
        G25["GPIO25 (OUTPUT)"]
        G2["GPIO2 (LED Xanh tích hợp)"]
    end

    subgraph ACTUATORS ["Cụm Chấp hành & Cảnh báo"]
        G26 --> RELAY["Relay Cách ly quang"]
        P_PUMP --> RELAY
        RELAY --> PUMP["Máy bơm DC (+ Diode 1N4007 song song)"]
        G27 -->|"Qua Transistor NPN"| BUZ["Còi Buzzer 5V"]
        G25 -->|"Qua trở 220Ω"| LED["LED Cảnh báo đỏ"]
    end

    P5V --- MCU
    P5V --- MQ6
    GND --- MCU
    GND --- PUMP
```

> **Kiểm tra an toàn điện trước khi cấp nguồn:**
>
> 1. Đo bằng đồng hồ vạn năng đảm bảo điện áp sau cầu chia áp `MQ-6` đưa vào `GPIO32` **không vượt quá 3.3V**.
> 2. Mắc ngược cực diode `1N4007` (vạch trắng về phía cực `+`) song song hai cực mô-tơ bơm để triệt xung điện cảm khi ngắt relay.
> 3. Không cấp nguồn trực tiếp máy bơm từ chân `VIN`/`3V3` của `ESP32-DevKit`.

---

## 3. Hồ sơ Bàn giao 6 phần

### Phần 1: Hướng dẫn dựng lại toàn bộ hệ thống từ đầu

Chi tiết từng lệnh nằm tại [`README.md`](../README.md). Tóm tắt 4 bước chuẩn để dựng lại toàn bộ máy chủ trên máy mới:

1. `./infra/mosquitto/init-passwords.sh` — tạo tài khoản nội bộ `backend` cho Mosquitto.
2. `./infra/mosquitto/init-certs.sh <IP_LAN> dk-01` — sinh CA nội bộ, cert broker và cert mTLS cho `dk-01`.
3. `cp .env.example .env` — điền mật khẩu thực (`POSTGRES_PASSWORD`, `MQTT_PASSWORD`, `JWT_SECRET`, và tùy chọn `VITE_FIREBASE_*` + `backend-app/secrets/firebase-service-account.json`).
4. `docker compose up -d --build` — khởi chạy đồng thời `postgres`, `mosquitto`, `backend`, `frontend` và kiểm tra `curl http://127.0.0.1:8080/api/health`.

### Phần 2: Sơ đồ kiến trúc & Sơ đồ đấu nối cập nhật đúng thực tế

- Sơ đồ kiến trúc 4 lớp: xem [`docs/00_OVERVIEW.md`](./00_OVERVIEW.md#3-kiến-trúc-hệ-thống--trách-nhiệm-từng-thành-phần).
- Sơ đồ đấu nối thực tế & bảng chân GPIO: xem Mục 2 ở trên và [`docs/02_FIRMWARE_ESP32_DEVKIT.md`](./02_FIRMWARE_ESP32_DEVKIT.md#42-quy-tắc-an-toàn-phần-cứng-bắt-buộc--bảng-chân-gpio).

### Phần 3: Danh sách tài sản thiết bị (Asset Inventory)

| `device_id` | Loại (`device_type`) | Tên thiết bị        | Khu vực (`zone_code`) | Phiên bản Firmware | Chứng thư mTLS (`CN`)    |        Ngày lắp đặt        |
| :---------- | :------------------- | :------------------ | :-------------------- | :----------------: | :----------------------- | :------------------------: |
| `dk-01`     | `CONTROLLER`         | Lab Main Controller | `zone-01`             |      `1.0.0`       | `dk-01.crt` (`CN=dk-01`) | _[Nhóm điền ngày thực tế]_ |

### Phần 4: Hướng dẫn sử dụng cho Người vận hành (Không cần biết lập trình)

1. **Đăng nhập hệ thống:** Mở trình duyệt trên máy tính hoặc điện thoại, truy cập địa chỉ web của hệ thống (`http://<IP_SERVER>:3000` hoặc link HTTPS Tunnel). Nhập tên đăng nhập và mật khẩu do Quản trị viên cung cấp.
2. **Bật thông báo cảnh báo tức thời:** Sau khi đăng nhập (qua HTTPS), bấm **Cho phép (Allow)** khi trình duyệt hỏi quyền gửi thông báo. Khi có cháy/rò rỉ gas, điện thoại sẽ đổ chuông thông báo — chạm vào thông báo để mở thẳng trang chi tiết sự cố.
3. **Theo dõi màn hình Tổng quan (`/`):**
   - Chấm **xanh lá (`ONLINE`)**: thiết bị đang hoạt động bình thường. Nếu hiện **màu vàng (`Dữ liệu cũ > 15s`)** hoặc **xám (`OFFLINE`)**, cần kiểm tra nguồn điện và Wi-Fi tại khu vực lắp thiết bị.
   - Nhãn **`Đang làm nóng cảm biến khí`** (`mq_warmup`): xuất hiện 60 giây đầu sau khi thiết bị vừa bật điện — đây là trạng thái bình thường của cảm biến MQ-6 (cảm biến lửa vẫn đang bảo vệ bình thường).
4. **Điều khiển máy bơm & tắt còi từ xa:**
   - **Bật bơm thủ công:** Chọn thời gian chạy (1–60 giây) rồi bấm **Bật bơm**. Chờ dòng trạng thái chuyển từ _Đang chờ ESP32 xác nhận_ sang _Đã thực thi_, sau đó quan sát ô **MÁY BƠM** chuyển sang **ON**.
   - **Lưu ý an toàn:** Khi đang có **rò rỉ khí gas (`ALARM_GAS`)**, hệ thống **khóa cứng nút Bật bơm** để tránh phát tia lửa điện gây nổ. Hãy mở cửa thông gió, khóa van gas và tuyệt đối không bật công tắc điện.
   - **Tắt còi báo động:** Bấm **Tắt còi** để ngừng tiếng hú sau khi đã nắm tình hình (máy bơm dập cháy vẫn tiếp tục chạy cho tới khi hết lửa).
5. **Sử dụng 2 nút cứng trên hộp thiết bị:**
   - **Nút Báo cháy / Dừng khẩn cấp (`GPIO14`, giữ liên tục 5 giây):** Khi bình thường sẽ kích hoạt báo cháy & bật bơm khẩn cấp ngay lập tức; khi đang báo cháy sẽ dừng đồng thời cả còi và máy bơm.
   - **Nút Cấu hình Wi-Fi (`GPIO33`, giữ liên tục 5 giây ở trạng thái bình thường):** Mở mạng Wi-Fi tạm tên `FireDetector-Setup` để đổi mạng Wi-Fi mới mà không cần nạp lại code.
6. **Đọc nhanh trạng thái qua 2 đèn LED trên thiết bị:**
   - **Đèn đỏ cảnh báo (`GPIO25`):** Tắt = Bình thường (`NORMAL`); Nháy chậm 1 Hz = Cảnh báo sớm gas (`WARNING`); Nháy nhanh 4 Hz = Báo động rò rỉ gas (`ALARM_GAS`); Sáng liên tục = Báo động cháy (`ALARM_FIRE`); Nháy rất nhanh 8 Hz = Đang giữ nút `GPIO14`.
   - **Đèn xanh hệ thống (`GPIO2`):** Nháy kép mỗi 1.5s = Đang mở Wi-Fi cấu hình `FireDetector-Setup`; Nháy đều 1 Hz = Đang làm nóng cảm biến gas (60s đầu); Sáng liên tục = Đã kết nối máy chủ (`ONLINE`); Chớp ngắn 1 nhịp mỗi 1.5s = Mất kết nối mạng/máy chủ (`OFFLINE`).
7. **Đăng xuất:** Luôn bấm nút **Đăng xuất** ở cuối thanh menu khi bàn giao ca/máy để ngừng nhận thông báo đẩy trên thiết bị cũ.

### Phần 5: Hướng dẫn xử lý sự cố thường gặp (Troubleshooting)

| Triệu chứng                                                    | Nguyên nhân có thể                                                                                                          | Cách xử lý                                                                                                                                                                       |
| :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thiết bị luôn báo `OFFLINE` trên Dashboard dù đã cắm điện      | Sai mật khẩu Wi-Fi, đổi IP máy chủ, hoặc sai chứng thư mTLS (`CA_CERT`/`DEVICE_CERT`)                                       | Kiểm tra LED xanh `GPIO2` trên bo mạch; giữ nút `GPIO33` 5s để kết nối `FireDetector-Setup` cấu hình lại Wi-Fi; kiểm tra log Mosquitto (`docker compose logs mosquitto`)         |
| Bật máy bơm làm ESP32 bị khởi động lại liên tục                | Cấp nguồn máy bơm chung với chân `5V`/`VIN` của ESP32 gây sụt áp, hoặc thiếu diode `1N4007`                                 | Tách nguồn máy bơm sang bộ nguồn rời 5–12V (chỉ nối chung `GND`) và kiểm tra diode `1N4007` mắc song song hai cực bơm                                                            |
| Cảm biến lửa báo giá trị luôn rất cao (~4095) khi không có lửa | Ánh nắng mặt trời chiếu trực tiếp vào đầu thu hồng ngoại hoặc chỉnh biến trở độ nhạy quá cao                                | Che chắn nguồn sáng mặt trời trực tiếp; dùng tua-vít xoay biến trở trên module lửa và kiểm tra giá trị `flame` trên Serial Monitor (< 500 ở trạng thái bình thường)              |
| Giá trị cảm biến gas `MQ-6` đọc ra luôn bằng `0` khi bật Wi-Fi | Đấu nhầm sang nhóm chân `ADC2` thay vì `ADC1`                                                                               | Kiểm tra lại dây tín hiệu `AO` của MQ-6 phải cắm đúng vào `GPIO32` (`ADC1`) và lửa vào `GPIO34` (`ADC1`)                                                                         |
| Bấm `Bật bơm` trên web báo `TIMEOUT` sau 10 giây               | ESP32 vừa mất mạng nhưng chưa hết chu kỳ 90s offline, hoặc Mosquitto bị gián đoạn                                           | Kiểm tra `/api/health` (`{"db":"ok","mqtt":"ok"}`), kiểm tra trạng thái `docker compose ps`, và kiểm tra kết nối Wi-Fi của ESP32                                                 |
| Không nhận được Web Push trên điện thoại                       | Truy cập bằng `http://` thay vì `https://`, chưa cấp quyền Notification, hoặc chưa cấu hình `firebase-service-account.json` | Truy cập qua HTTPS Tunnel (`Tailscale Funnel` / `Cloudflare Tunnel`), kiểm tra đã đặt `backend-app/secrets/firebase-service-account.json` và biến `VITE_FIREBASE_*` trong `.env` |
| Backend báo lỗi `401` liên tục khi tải lại trang               | Trình duyệt chặn cookie `fd_refresh_token` do bật `COOKIE_SECURE=true` trên môi trường `http://`                            | Đặt `COOKIE_SECURE=false` trong `.env` khi chạy local HTTP; chỉ đặt `COOKIE_SECURE=true` khi chạy sau HTTPS Tunnel                                                               |
