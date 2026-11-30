# 03. FIRMWARE ESP32-CAM: CHỤP ẢNH HIỆN TRƯỜNG & ĐỒNG BỘ HTTP (TÙY CHỌN P2)
*(Trích xuất nguyên bản từ `SYSTEM_DESIGN.md` — Mục 6.7, thông số ESP32-CAM tại Phụ lục B và các quy ước liên quan từ Mục 6.1–6.6, 11.4; xem tổng quan tại `docs/00_OVERVIEW.md`)*

---

## 6.7. Giao tiếp nội bộ ESP32-DevKit ↔ ESP32-CAM và luồng đồng bộ ảnh (Tùy chọn P2)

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

## Quy tắc Retry Backoff, Timestamp, MQTT Heartbeat & Xác thực HTTP của ESP32-CAM
*(Tổng hợp đối chiếu nguyên bản từ Mục 6.1, 6.2, 6.3, 6.5, 6.6 và 11.4)*

### 1. Cơ chế Retry Backoff và Chống trùng lặp khi Upload ảnh (Mục 6.6)

| Luồng dữ liệu       | Cơ chế gửi lại khi lỗi/mất mạng                                                           | Cơ chế chống ghi nhận trùng lặp                                                                                       |
| :------------------ | :---------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| **Upload ảnh (P2)** | Lưu file JPEG và danh sách trạng thái trong thẻ SD; thử lại HTTP POST theo backoff `2s → 5s → 15s → 60s` | Ràng buộc `UNIQUE (event_id, sequence_no)` trong CSDL; nếu gửi trùng ảnh đã lưu, Backend trả `200 OK {"duplicate": true}` để camera đánh dấu đã gửi |

### 2. Xác thực HTTP & Định dạng Endpoint nhận ảnh (Mục 6.1 & 11.4)

- **Xác thực HTTP cho ESP32-CAM:** Khi quản trị viên tạo thiết bị loại `CAMERA` (`POST /api/devices`), Backend sinh ngẫu nhiên một `api_token` dài 32 byte (mã hóa hex 64 ký tự), chỉ trả về **một lần duy nhất** để nạp vào firmware và chỉ lưu bản băm `SHA-256` vào cột `devices.api_token_hash`. Camera gửi kèm header `Authorization: Bearer <device_token>` trong mạng LAN nội bộ.
- **Nhóm API `/device-api` (chỉ nhận kết nối từ mạng LAN nội bộ):**

| Method | Endpoint                                        | Xác thực                         | Mục đích                              | Request chính                                                                                                | Response chính                                                                                                                                                                |
| :----- | :---------------------------------------------- | :------------------------------- | :------------------------------------ | :----------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/device-api/events/{event_id}/images`          | Device Token (`CAMERA`, chỉ LAN) | ESP32-CAM tải lên 1 ảnh JPEG thô      | Header `Content-Type: image/jpeg`, `X-Seq: 0`, `X-Captured-At: 1764470002`; Body nhị phân JPEG (`<= 200 KB`) | `201 {"stored": true}`; `200 {"duplicate": true}` nếu `(event_id, seq)` đã tồn tại; `403` khác `zone_code` hoặc gọi ngoài LAN; `404 EVENT_NOT_FOUND` (camera giữ lại thử sau) |
| `POST` | `/device-api/events/{event_id}/images/complete` | Device Token (`CAMERA`, chỉ LAN) | Báo hoàn tất chuỗi ảnh của sự cố      | `{"total": 18}`                                                                                              | `200 {"image_sync_status": "SYNCED"}` nếu đủ số lượng; `200 {"image_sync_status": "PENDING", "missing_seq": [4, 5]}` nếu còn thiếu                                            |

### 3. Đồng bộ thời gian NTP cho `X-Captured-At` (Mục 6.5)

- Khi có mạng, ESP32-CAM đồng bộ giờ UTC qua NTP (`pool.ntp.org` hoặc NTP nội bộ LAN). Thiết bị coi đồng hồ là hợp lệ nếu `epoch > 1700000000`.
- Nếu camera vừa khởi động lại trong mạng cô lập chưa có NTP, gửi header `X-Captured-At` rỗng; Backend tự gán thời điểm máy chủ nhận được và bật cờ `is_time_estimated = TRUE`. Nếu timestamp lệch về tương lai quá 5 phút so với giờ máy chủ, Backend cũng thay bằng giờ máy chủ và bật `is_time_estimated = TRUE`.

### 4. MQTT Status Heartbeat & LWT trên ESP32-CAM (Mục 6.2 & 6.3)

- ESP32-CAM kết nối tới Mosquitto (`:1883` trong LAN) bằng `username` = `device_id` (ví dụ `cam-01`), `clean_session = true`, `keepalive = 30s`, reconnect backoff không chặn `1s → 2s → 4s → 8s → ... → tối đa 60s` (+ jitter `0–500 ms`).
- Khai báo LWT trên `fire/{id}/status` (QoS 1, `retain = true`):
  ```json
  { "v": 1, "online": false }
  ```
- Gửi heartbeat ngay lúc kết nối và lặp lại mỗi **30 giây/lần** lên `fire/{id}/status` (QoS 1, `retain = true`), có thể kèm thông tin thẻ SD và số ảnh chờ đồng bộ:
  ```json
  { "v": 1, "online": true, "uptime_ms": 987654, "fw": "1.0.0", "rssi": -62, "sd_ok": true, "pending_images": 0 }
  ```

---

## Thông số phần cứng & Sơ đồ chân ESP32-CAM (Phụ lục B)

> Các thông số linh kiện và gán chân dưới đây là cấu hình tham chiếu an toàn cho ESP32, nhóm cần đối chiếu lại với sơ đồ chân của module thực tế mua về trước khi cấp nguồn.

### 1. Danh mục linh kiện khối Camera (từ Bảng B.1)

| Nhóm                 | Linh kiện đề xuất                                                 | Lưu ý kỹ thuật bắt buộc khi lắp ráp                                                                                     |
| :------------------- | :---------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **Khối Camera (P2)** | `ESP32-CAM` (AI-Thinker OV2640) + Thẻ MicroSD `<= 16 GB` (FAT32)  | Cấp nguồn `5V >= 2A` ổn định riêng cho ESP32-CAM để tránh sụt áp khởi động lại (brown-out) khi bật WiFi và ghi thẻ SD   |

### 2. Bảng phân bổ chân kết nối trên ESP32-CAM (từ Mục 6.7 & Bảng B.2)

| Chức năng trên ESP32-CAM       | Chân ESP32-CAM | Kết nối tới / Chế độ                  | Ghi chú an toàn phần cứng                                                                                  |
| :----------------------------- | :------------: | :------------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| UART RX (nhận lệnh `START`/`STOP`) |   `GPIO13`     | Nối với `GPIO17` (`TX2`) của DevKit   | Giao tiếp UART `3.3V`, `115200 8N1`; bắt buộc nối chung `GND` giữa hai mạch                                |
| UART TX (gửi `ACK`/`ERR`)      |    `GPIO4`     | Nối với `GPIO16` (`RX2`) của DevKit   | Được giải phóng nhờ chuyển thẻ SD sang chế độ 1-bit (lưu ý `GPIO4` trên AI-Thinker nối kèm đèn Flash LED) |
| MicroSD Clock (`CLK`)          |   `GPIO14`     | SD_MMC **1-bit mode**                 | Chạy thẻ nhớ ở chế độ 1-bit để giải phóng `GPIO4` và `GPIO13`                                              |
| MicroSD Command (`CMD`)        |   `GPIO15`     | SD_MMC **1-bit mode**                 | —                                                                                                          |
| MicroSD Data 0 (`D0`)          |    `GPIO2`     | SD_MMC **1-bit mode**                 | —                                                                                                          |
| Chân cấm dùng cho UART/ngoại vi |   `GPIO12`     | Không sử dụng (để hở)                 | **Tránh dùng `GPIO12`** vì là chân strapping quyết định điện áp Flash (`VDD_SDIO`) khi ESP32 khởi động     |
