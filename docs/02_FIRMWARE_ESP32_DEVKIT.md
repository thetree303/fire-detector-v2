# 02. FIRMWARE ESP32-DEVKIT, MÁY TRẠNG THÁI & AN TOÀN PHẦN CỨNG

_(Đặc tả Firmware Arduino một tệp tinh gọn — xem hợp đồng MQTT tại `docs/01_CONTRACTS_MQTT_AND_FCM.md`)_

---

## 1. Cơ chế an toàn cục bộ & Chống báo động giả

Toàn bộ việc đọc cảm biến, xác nhận nguy cơ và điều khiển còi/LED/máy bơm chạy cục bộ trên **`ESP32-DevKit`** theo chu kỳ **1 giây** trong duy nhất một tệp `src/main.cpp` (không phụ thuộc Wi-Fi hay Backend):

1. **Lấy trung bình 5 mẫu & Chuẩn hóa mức thấp tích cực:** Ở mỗi chu kỳ 1 giây, ESP32 đọc nhanh 5 mẫu `analogRead()` cho mỗi kênh nguy hiểm (`flame` tại `GPIO34` và `gas` MQ-6 tại `GPIO32`) rồi lấy trung bình (`0..4095`). Do mạch cảm biến lửa IR thông dụng kéo điện áp chân `AO` xuống thấp khi gặp lửa, firmware đảo ngay giá trị (`4095 - raw`) để thống nhất **giá trị càng cao = nguy hiểm càng lớn**. Cảm biến **`DHT11`** tại `GPIO4` được đọc mỗi **2 giây** để lấy `temperature` (°C) và `humidity` (%RH) phục vụ giám sát môi trường (không kích hoạt báo động).
2. **Thời gian làm nóng cảm biến gas (`mq_warmup` = 60s):** Trong **60 giây đầu** sau khi cấp nguồn, bộ gia nhiệt của cảm biến khí `MQ-6` chưa ổn định. Firmware bật `mq_warmup = true` để **bỏ qua ngưỡng khí gas**, trong khi **cảm biến lửa IR vẫn giám sát ngay từ giây thứ 0**.
3. **Xác nhận theo nhiều chu kỳ liên tiếp (`confirm_cycles_n` = 5s mặc định):** Một xung nhiễu đơn lẻ không thể gây báo động. Giá trị lửa hoặc gas phải duy trì `>= threshold` đủ `confirm_cycles_n` giây liên tiếp mới kích hoạt `ALARM_*` (riêng gas `>= gas_threshold` đủ `WARN_CYCLES = 3s` sẽ kích hoạt mức cảnh báo sớm `WARNING`). Nếu giá trị tụt xuống dưới ngưỡng, bộ đếm vi phạm của kênh đó lập tức đặt lại về `0`.
4. **Độ trễ hồi phục có trễ ngắt (`< 0.9 × threshold` trong `CLEAR_CYCLES` = 5s):** Trạng thái cảnh báo hoặc báo động chỉ trở về `NORMAL` sau khi mọi kênh đều giảm xuống dưới **90% ngưỡng kích hoạt** (`val * 10 < threshold * 9`) liên tục trong **5 giây**.

---

## 2. Máy trạng thái phát hiện cháy 4 trạng thái (FSM)

```mermaid
stateDiagram-v2
    [*] --> NORMAL: Khởi động (Bơm, Còi, LED đều TẮT)

    NORMAL --> WARNING: Gas >= ngưỡng trong 3s
    WARNING --> NORMAL: Mọi kênh < 0.9 * ngưỡng trong 5s

    NORMAL --> ALARM_FIRE: Lửa >= ngưỡng trong N chu kỳ (5s)
    WARNING --> ALARM_FIRE: Lửa >= ngưỡng trong N chu kỳ (5s)

    NORMAL --> ALARM_GAS: Gas >= ngưỡng trong N chu kỳ (5s), không có lửa
    WARNING --> ALARM_GAS: Gas >= ngưỡng trong N chu kỳ (5s), không có lửa

    ALARM_GAS --> ALARM_FIRE: Lửa >= ngưỡng trong N chu kỳ (5s)
    ALARM_GAS --> NORMAL: Mọi kênh < 0.9 * ngưỡng trong 5s

    ALARM_FIRE --> NORMAL: Mọi kênh < 0.9 * ngưỡng trong 5s + hết pump_hold_sec
    ALARM_FIRE --> ALARM_GAS: Hết lửa + hết pump_hold_sec, nhưng gas vẫn >= ngưỡng
```

| `system_state` | LED trạng thái (`GPIO25`) | Còi báo động (`GPIO27`) | Máy bơm nước (`GPIO26`) |
| :--- | :--- | :--- | :--- |
| **`NORMAL`** | TẮT | TẮT | TẮT (trừ khi đang chạy bơm thủ công) |
| **`WARNING`** | Nhấp nháy chậm (1 Hz) | TẮT | TẮT (trừ khi đang chạy bơm thủ công) |
| **`ALARM_GAS`** | Nhấp nháy nhanh (4 Hz) | **BẬT** (trừ khi đã tắt còi) | **KHÓA CỨNG TẮT (OFF)** |
| **`ALARM_FIRE`** | Sáng liên tục | **BẬT** (trừ khi đã tắt còi) | **TỰ ĐỘNG BẬT** (có giữ bơm & giới hạn chạy) |

> **Ưu tiên an toàn khi phát hiện đồng thời cả lửa và gas:** Nhánh xác nhận lửa luôn được xét trước khí gas, do đó hệ thống ưu tiên chuyển lên `ALARM_FIRE` để dập lửa ngay. Khi lửa đã tắt hoàn toàn nhưng nồng độ gas vẫn vượt ngưỡng, hệ thống chuyển về `ALARM_GAS` và lập tức khóa cứng máy bơm.

---

## 3. Điều khiển máy bơm 3 chế độ & Nút nhấn vật lý

Máy bơm hoạt động qua **3 chế độ rõ ràng**:

1. **`PUMP_OFF` (Mặc định khi khởi động):** Ngắt kích relay (`pump_on = false`).
2. **`PUMP_AUTO` (Dập cháy tự động trong `ALARM_FIRE`):**
   - Tự động bật khi vào `ALARM_FIRE` (chiếm quyền nếu đang chạy bơm thủ công).
   - **Giữ bơm sau khi tắt lửa (`pump_hold_sec`, mặc định `5s`):** Khi lửa giảm `< 0.9 × flame_trigger_level` đủ `5s`, bơm tiếp tục chạy thêm `pump_hold_sec` giây để dập tàn lửa rồi mới tắt về `PUMP_OFF` và trở về `NORMAL`.
   - **Ngắt bảo vệ mô-tơ (`max_pump_duration_sec`, mặc định `60s`):** Nếu bơm tự động chạy liên tục chạm `max_pump_duration_sec` mà đám cháy chưa tắt (ví dụ hết nước trong bình), firmware tự ngắt bơm (`pump_limit = true`) để tránh cháy khô mô-tơ trong khi vẫn giữ còi báo động. Trạng thái này tự xóa khi đám cháy trở về `NORMAL`.
   - **Người vận hành dừng thủ công (`PUMP_OFF`):** Tắt bơm ngay lập tức (`manual_pump_stop = true` trong đợt báo động hiện tại; tự đặt lại khi sang đợt báo động mới hoặc khi gửi lệnh `PUMP_ON`).
3. **`PUMP_MANUAL` (Chạy thử / điều khiển có hẹn giờ từ xa):**
   - Kích hoạt bằng lệnh `PUMP_ON` với `1 <= duration_sec <= 60` (từ chối với mã `GAS_HAZARD` nếu đang ở `ALARM_GAS`, hoặc `PUMP_LIMIT` nếu `pump_limit == true`).
   - Đếm ngược cục bộ bằng `millis()` và tự động tắt khi hết `duration_sec` (ngay cả khi mất Wi-Fi ngay sau đó) hoặc tắt ngay khi nhận `PUMP_OFF` / phát sinh `ALARM_GAS`.

#### Sơ đồ máy trạng thái điều khiển Máy bơm 3 chế độ

```mermaid
stateDiagram-v2
    [*] --> PUMP_OFF: Khởi động an toàn (GPIO26 = OFF)

    PUMP_OFF --> PUMP_AUTO: Vào ALARM_FIRE (chưa pump_limit & chưa manual_stop)
    PUMP_OFF --> PUMP_MANUAL: Nhận lệnh PUMP_ON (1-60s) ở NORMAL/WARNING

    PUMP_MANUAL --> PUMP_OFF: Hết duration_sec (millis) / Nhận PUMP_OFF / Vào ALARM_GAS
    PUMP_MANUAL --> PUMP_AUTO: Xác nhận ALARM_FIRE (tự động chiếm quyền)

    PUMP_AUTO --> PUMP_OFF: Hết lửa + hết pump_hold_sec -> về NORMAL
    PUMP_AUTO --> PUMP_OFF: Chạm max_pump_duration_sec (pump_limit = true)
    PUMP_AUTO --> PUMP_OFF: Nhận PUMP_OFF hoặc giữ GPIO14 5s (manual_stop = true)
    PUMP_AUTO --> PUMP_OFF: Chuyển sang ALARM_GAS (khóa cứng bơm)
```

**Tắt còi từ xa (`SILENCE_ALARM`) & 2 nút nhấn vật lý (`GPIO14` / `GPIO33`):**

- **Nút Báo cháy thủ công & Dừng tại chỗ (`GPIO14`, `PIN_ALARM_BTN`):** Mức thấp tích cực nối `GND`, chống dội 50 ms, **nhấn giữ liên tục 5 giây** (LED nhấp nháy nhanh 8 Hz trong lúc giữ):
  - Khi đang `NORMAL` / `WARNING`: chốt `manual_alarm = true`, kích hoạt `ALARM_FIRE` (bật còi + LED + `PUMP_AUTO`), gửi `event` với `"trigger_source": "MANUAL_BUTTON"`. Giới hạn bảo vệ mô-tơ `max_pump_duration_sec` vẫn áp dụng bình thường.
  - Khi đang chốt `manual_alarm == true`: giữ 5s để hủy chốt; nếu không có lửa thật sẽ tắt ngay bơm & còi và trở về `NORMAL` (hoặc `ALARM_GAS` nếu gas còn cao) kèm `"trigger_source": "MANUAL_BUTTON"`.
  - Khi đang `ALARM_FIRE` do cảm biến (hoặc vẫn còn lửa thật): giữ 5s sẽ tắt đồng thời **cả bơm và còi** (`manualPumpStopped = true`, `alarmSilenced = true`).
  - Khi đang `ALARM_GAS`: giữ 5s chỉ tắt còi, máy bơm vẫn giữ khóa cứng `OFF`.
- **Nút Cấu hình Wi-Fi (`GPIO33`, `PIN_WIFI_BTN`):** Mức thấp tích cực nối `GND`, chống dội 50 ms; **nhấn giữ 5s ở trạng thái `NORMAL`** để mở lại điểm phát Wi-Fi cấu hình không chặn `WiFiManager` (`FireDetector-Setup`).
- **Lệnh tắt còi từ xa (`SILENCE_ALARM`):** Đặt `alarm_silenced = true` (chỉ tắt còi; LED và máy bơm giữ nguyên). Tự động mở lại còi nếu sự cố leo thang hoặc khi trở về `NORMAL`.

### 3.1. Chỉ thị trạng thái 2 đèn LED (`GPIO25` và `GPIO2`)

Cả hai đèn LED đều được cập nhật không chặn (`millis()`) theo **thứ tự ưu tiên từ trên xuống dưới**:

#### A. LED Cảnh báo trạng thái (`PIN_LED` — `GPIO25`, LED đỏ)

| Thứ tự ưu tiên | Điều kiện / Trạng thái | Kiểu hiển thị | Chu kỳ / Tần số | Ý nghĩa |
| :-: | :--- | :--- | :--- | :--- |
| 1 | Đang nhấn giữ nút `GPIO14` (0–5s) | **Nháy rất nhanh** | ~8 Hz (`62 ms` sáng / `62 ms` tắt) | Phản hồi trực quan khi người dùng đang giữ nút báo cháy / dừng khẩn cấp |
| 2 | `ALARM_FIRE` | **Sáng liên tục** | Liên tục (`HIGH`) | Đang báo động cháy (từ cảm biến hoặc nút cứng) |
| 3 | `ALARM_GAS` | **Nháy nhanh** | 4 Hz (`125 ms` sáng / `125 ms` tắt) | Đang báo động rò rỉ khí gas (bơm khóa cứng) |
| 4 | `WARNING` | **Nháy chậm** | 1 Hz (`500 ms` sáng / `500 ms` tắt) | Cảnh báo sớm khí gas vượt ngưỡng (`3s`) |
| 5 | `NORMAL` | **Tắt hẳn** | Tắt (`LOW`) | Trạng thái an toàn bình thường |

#### B. LED Hệ thống & Mạng (`PIN_SYS_LED` — `GPIO2`, LED xanh tích hợp trên bo ESP32)

| Thứ tự ưu tiên | Điều kiện / Trạng thái | Kiểu hiển thị | Chu kỳ / Tần số | Ý nghĩa |
| :-: | :--- | :--- | :--- | :--- |
| 1 | Đang mở cổng AP `WiFiManager` | **Nháy kép** | 2 nhịp sáng `100 ms` (cách `120 ms`), lặp mỗi `1.5s` | Thiết bị đang phát Wi-Fi `FireDetector-Setup` chờ cấu hình mạng |
| 2 | Đang làm nóng cảm biến `MQ-6` (`mq_warmup = true`) | **Nháy đều chậm** | 1 Hz (`500 ms` sáng / `500 ms` tắt) | Trong 60 giây đầu sau khởi động (bỏ qua ngưỡng gas; cảm biến lửa đã hoạt động) |
| 3 | Wi-Fi + NTP + MQTTS đã kết nối & hết `mq_warmup` | **Sáng liên tục** | Liên tục (`HIGH`) | Thiết bị hoạt động ổn định và trực tuyến (`ONLINE`) |
| 4 | Mất Wi-Fi, chưa đồng bộ NTP, hoặc mất MQTTS | **Chớp ngắn đơn** | Sáng `100 ms` / tắt `1.4s` (chu kỳ `1.5s`) | Đang ngoại tuyến (`OFFLINE`); an toàn biên vẫn chạy bình thường và tự kết nối lại mỗi 5s |

---

## 4. Tham số cấu hình & Quy tắc an toàn phần cứng

### 4.1. Các tham số cấu hình từ xa và biên kiểm tra an toàn

| Tham số | Mặc định | Miền hợp lệ | Mô tả |
| :--- | :---: | :---: | :--- |
| `flame_trigger_level` | `2500` | `500 – 4000` | Ngưỡng lửa ADC (đã chuẩn hóa `4095 - raw`) |
| `gas_threshold` | `2200` | `300 – 4000` | Ngưỡng khí gas `MQ-6` ADC |
| `confirm_cycles_n` | `5` | `3 – 20` | Số giây liên tiếp vượt ngưỡng để xác nhận `ALARM_*` |
| `max_pump_duration_sec` | `60` | `5 – 300` | Thời gian chạy tối đa liên tục của bơm tự động trước khi ngắt bảo vệ |
| `pump_hold_sec` | `5` | `0 – 60` | Số giây giữ bơm thêm sau khi lửa đã tắt để dập tàn lửa |

Các hằng số cố định: `SAMPLE_INTERVAL_MS = 1000`, `WARN_CYCLES = 3`, `CLEAR_CYCLES = 5`, `MQ_WARMUP_SEC = 60`, `BUTTON_DEBOUNCE_MS = 50`, `WATCHDOG_TIMEOUT_SEC = 10`.

### 4.2. Quy tắc an toàn phần cứng bắt buộc & Bảng chân GPIO

1. **Khởi động an toàn (Fail-Safe Boot):** Những dòng đầu tiên của `setup()` PHẢI kéo `GPIO26` (Bơm), `GPIO27` (Còi) và `GPIO25` (LED) về `OFF` trước khi làm bất kỳ việc gì khác. Tuyệt đối không khôi phục trạng thái bơm đang bật từ NVS sau khi reset.
2. **Watchdog phần cứng:** Kích hoạt ESP32 Task Watchdog Timer **10 giây** để nếu firmware bị treo sẽ tự khởi động lại về trạng thái `OFF` an toàn.
3. **Chỉ dùng `ADC1` & Cách ly nguồn:** Chỉ đấu cảm biến tương tự vào nhóm chân `ADC1` (`GPIO32–GPIO39`; không dùng `ADC2` vì xung đột khi bật Wi-Fi). Giảm áp chân `AO` `5V` của `MQ-6` xuống `<= 3.3V` qua cầu chia áp (`10kΩ + 20kΩ`). Cấp nguồn riêng **5–12V** cho máy bơm DC (chỉ nối chung `GND` và mắc diode chống xung ngược `1N4007` song song hai cực bơm).

| Chức năng | Chân ESP32-DevKit | Chế độ | Ghi chú đấu nối |
| :--- | :---: | :--- | :--- |
| Cảm biến lửa IR (`AO`) | `GPIO34` | `INPUT` (ADC1) | Chân chỉ nhận đầu vào; cấp nguồn `3.3V`, đảo ngược giá trị trong code |
| Cảm biến khí gas MQ-6 (`AO`) | `GPIO32` | `INPUT` (ADC1) | Qua cầu chia áp `10kΩ + 20kΩ` để điện áp `<= 3.3V` |
| Cảm biến DHT11 (Nhiệt/Ẩm) | `GPIO4` | Số 1 dây | Cấp nguồn `3.3V`; đọc mỗi `2s` (chỉ giám sát môi trường) |
| Relay máy bơm nước | `GPIO26` | `OUTPUT` | Chân khởi động không xung giả + điện trở kéo `10kΩ` về mức TẮT |
| Còi báo động (Buzzer) | `GPIO27` | `OUTPUT` | Kích qua transistor NPN / MOSFET |
| LED cảnh báo trạng thái | `GPIO25` | `OUTPUT` | Mắc nối tiếp điện trở hạn dòng `220Ω–330Ω` |
| LED hệ thống / mạng | `GPIO2` | `OUTPUT` | LED xanh tích hợp trên bo mạch (báo AP / Warmup / Offline / Online) |
| Nút cấu hình Wi-Fi | `GPIO33` | `INPUT_PULLUP` | Mức thấp tích cực nối `GND`; giữ 5s ở `NORMAL` để mở AP |
| Nút báo cháy / dừng khẩn cấp | `GPIO14` | `INPUT_PULLUP` | Mức thấp tích cực nối `GND`; giữ 5s để kích hoạt hoặc dừng báo động + bơm |
