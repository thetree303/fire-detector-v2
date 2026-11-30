# 02. FIRMWARE ESP32-DEVKIT, MÁY TRẠNG THÁI & AN TOÀN PHẦN CỨNG
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Mục 7, Mục 8.1–8.2, Mục 13.1, Phụ lục B; xem hợp đồng MQTT/JSON tại `docs/01_CONTRACTS_MQTT_AND_FCM.md` và giao tiếp UART Camera tại `docs/03_FIRMWARE_ESP32_CAM_P2.md`)*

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

## 8. Pump Control Workflow (Quy trình điều khiển máy bơm và cơ cấu chấp hành — Mục 8.1 & 8.2)

### 8.1. Phân quyền và điều kiện cho phép điều khiển

| Thao tác                            | `OPERATOR` |  `ADMIN`  | Điều kiện bắt buộc để thực thi thành công tại ESP32-DevKit                                                                               |
| :---------------------------------- | :--------: | :-------: | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **Bật bơm thủ công (`PUMP_ON`)**    | Được phép  | Được phép | Thiết bị đang `ONLINE`; `system_state != ALARM_GAS`; bơm không ở trạng thái khóa `LOCKOUT`; `1 <= duration_sec <= 60`; lệnh chưa hết hạn |
| **Tắt bơm (`PUMP_OFF`)**            | Được phép  | Được phép | **Luôn được chấp nhận** (dừng phun nước là thao tác an toàn khi có người tại hiện trường)                                                |
| **Tắt tiếng còi (`SILENCE_ALARM`)** | Được phép  | Được phép | Thiết bị đang ở `ALARM_FIRE` hoặc `ALARM_GAS` (nếu không báo động thì từ chối với mã `NOT_IN_ALARM`)                                     |
| **Nút nhấn vật lý tắt còi**         |  Tại mạch  | Tại mạch  | Tác động trực tiếp trên ESP32 khi đang `ALARM_*`, không cần mạng                                                                         |
| **Cập nhật ngưỡng / tham số bơm**   |   Không    | Được phép | Tất cả giá trị nằm trong miền hợp lệ ở mục 7.4                                                                                           |

**Giới hạn cứng của điều khiển từ xa:** Người dùng từ xa **không thể** vô hiệu hóa máy trạng thái phát hiện cháy, **không thể** ép bật máy bơm khi đang rò rỉ khí gas (`ALARM_GAS`), và **không thể** bật máy bơm chạy liên tục không thời hạn (mọi lệnh `PUMP_ON` bắt buộc đi kèm `duration_sec <= 60` và tự ngắt bằng bộ đếm `millis()` nội bộ của ESP32).

> [!IMPORTANT]
> **Lưu ý kiểm tra hạn lệnh (`expires_at`) trên ESP32 (từ Mục 8.3):** Backend gán `expires_at = issued_at + 10s`. Nếu ESP32 đã đồng bộ NTP hợp lệ (`epoch > 1700000000`), ESP32 từ chối lệnh có `now > expires_at` (`EXPIRED`). Nếu ESP32 chạy trong mạng LAN phòng thí nghiệm không có Internet/NTP, ESP32 bỏ qua bước so sánh `expires_at` (vì `clean_session = true` kết hợp điều kiện thiết bị `ONLINE` đã ngăn chặn lệnh cũ tồn đọng), nhờ đó chức năng điều khiển thủ công vẫn demo được bình thường khi không có Internet.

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

---

## 13.1. Các nguyên tắc an toàn bắt buộc cho mô hình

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
