# 06. GIAO DIỆN NGƯỜI DÙNG REACT PWA, WEB PUSH & QUY TẮC ĐỒNG BỘ UI
*(Trích xuất đầy đủ các yêu cầu và quy tắc dành riêng cho React PWA từ `SYSTEM_DESIGN.md` — Mục 2, 3, 5, 8.1, 8.3, 9.1–9.3, 11, 13.2, 14; xem đặc tả chi tiết toàn bộ REST API tại `docs/05_BACKEND_API_AND_JOBS.md`)*

---

## 1. Vai trò, Phạm vi Chức năng & Ranh giới cấm của React PWA

### 1.1. Tác nhân người dùng trên React PWA (từ Mục 2.1)

| Tác nhân                        | Phân loại  | Vai trò chính trên React PWA                                                                                                                               |
| :------------------------------ | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Người vận hành (`OPERATOR`)** | Người dùng | Đăng nhập trên React PWA, cấp quyền nhận thông báo đẩy FCM; xem trạng thái, biểu đồ cảm biến, lịch sử sự cố và ảnh; gửi lệnh bật/tắt bơm thủ công, tắt còi |
| **Quản trị viên (`ADMIN`)**     | Người dùng | Kế thừa toàn bộ quyền của `OPERATOR`; quản lý thiết bị, quản lý tài khoản người dùng và cấu hình ngưỡng cảm biến/thời gian bơm                             |

### 1.2. Các Yêu cầu Chức năng liên quan tới React PWA (từ Mục 2.2)

| Mã        | Chức năng                                                                                                                                                                     | Thành phần thực hiện        | Mức ưu tiên |
| :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :---------: |
| **FR-06** | Đăng ký/thu hồi FCM token của thiết bị người dùng; gửi thông báo đẩy qua FCM HTTP v1 API theo cơ chế hộp thư đi (outbox), chống gửi lặp và tự động thử lại khi lỗi            | React PWA + Backend + FCM   |   **P0**    |
| **FR-07** | Ứng dụng React PWA: đăng nhập, nhận Web Push qua Service Worker (chạm thông báo mở thẳng trang sự cố), xem trạng thái hệ thống, biểu đồ cảm biến, danh sách và chi tiết sự cố | React PWA + Backend         |   **P0**    |
| **FR-09** | Điều khiển bật/tắt máy bơm thủ công trực tiếp trong React PWA có kiểm tra an toàn tại ESP32, xác nhận `ack` và xử lý `TIMEOUT`                                                | React PWA + Backend + ESP32 |   **P1**    |
| **FR-10** | Tắt tiếng còi báo động bằng nút nhấn vật lý trên mạch hoặc lệnh từ xa trên React PWA                                                                                          | ESP32 + React PWA + Backend |   **P1**    |
| **FR-11** | Cấu hình ngưỡng cảm biến và tham số thời gian bơm từ xa, lưu vào bộ nhớ NVS của ESP32 và đồng bộ phiên bản                                                                    | React PWA + Backend + ESP32 |   **P1**    |
| **FR-12** | Quản lý danh sách thiết bị và tài khoản người dùng (`ADMIN`/`OPERATOR`)                                                                                                       | React PWA + Backend         |   **P1**    |
| **FR-13** | Chụp chuỗi ảnh hiện trường khi báo động bằng ESP32-CAM, lưu thẻ SD, đồng bộ bù qua HTTP và đẩy thông báo `INCIDENT_PHOTO` qua FCM mở thẳng trang xem ảnh sự cố trên React PWA | ESP32-CAM + Backend + FCM   |   **P2**    |
| **FR-14** | Đánh dấu "đã tiếp nhận xử lý" (`acknowledge`) hoặc đóng sự cố treo thủ công trên React PWA                                                                                    | React PWA + Backend         |   **P3**    |

### 1.3. Công nghệ, Giả định vận hành & Chỉ tiêu trải nghiệm (từ Mục 2.3, 2.4, 3)

- **Công nghệ cố định (`A9`, Mục 3):** **React PWA** (React + Vite + `vite-plugin-pwa` + Firebase JS SDK + Service Worker `firebase-messaging-sw.js`) + **HTTP Polling mỗi 3 giây** (`GET /api/status` khi ứng dụng đang mở). Không dùng WebSocket phức tạp.
- **Yêu cầu HTTPS & Hỗ trợ đa nền tảng (`A5`):** Để trình duyệt cho phép đăng ký Service Worker và nhận FCM Web Push trên điện thoại, giao diện React PWA và `/api` người dùng bắt buộc xuất bản qua tên miền **HTTPS cố định có chứng chỉ hợp lệ** (dùng **Tailscale Funnel** hoặc **Cloudflare Tunnel**); hỗ trợ trình duyệt máy tính, Android Chrome và **iOS Safari 16.4+** (sau khi người dùng chọn _"Thêm vào màn hình chính / Add to Home Screen"_ — giao diện nên có hướng dẫn cài PWA cho người dùng iOS).
- **Ý nghĩa dữ liệu hiển thị (`A2`, `A3`):**
  - Giá trị cảm biến là **ADC 12-bit chuẩn hóa (`0–4095`)** theo quy ước thống nhất: **giá trị càng lớn mức nguy hiểm càng cao** (`null` khi cảm biến bị lỗi đứt/chập dây).
  - Mô hình không có cảm biến mực nước hay dòng chảy: trường `pump_on` phản ánh trạng thái đóng/ngắt relay của ESP32, không khẳng định nước thực tế đang phun.
- **Chỉ tiêu thời gian (Mục 2.3):** Độ trễ nhận Web Push FCM **≤ 10 giây**; thời gian phản hồi lệnh điều khiển thông thường **≤ 3 giây**, quá **10 giây** đánh dấu `TIMEOUT`.

### 1.4. Trách nhiệm làm chủ & Ranh giới cấm (từ Mục 5)

- **Trách nhiệm chủ trì của React PWA:** Hiển thị trạng thái thực tế, nhận thông báo nền qua Service Worker, mở trang sự cố và gửi yêu cầu điều khiển qua REST API của Backend.
- **Ranh giới cấm bắt buộc (Anti-responsibilities):**
  - **React PWA tuyệt đối không** cập nhật lạc quan (**Cấm Optimistic UI**) kiểu _"vừa bấm nút Bật bơm đã đổi nhãn thành Bơm Đang Bật"_; giao diện chỉ hiển thị trạng thái lệnh (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) **tách biệt hoàn toàn** với nhãn trạng thái máy bơm thực tế lấy từ `latest_reading.pump_on`.
  - **Tuyệt đối không** dùng Firebase Realtime Database hay Firestore từ phía client để đọc trạng thái hay gửi lệnh điều khiển thiết bị.

---

## 2. Quy tắc Điều khiển từ xa & Đồng bộ Trạng thái Bơm trên UI (Mục 8.1 & 8.3)

### 2.1. Phân quyền hiển thị và thao tác trên giao diện (từ Mục 8.1)

| Thao tác trên React PWA             | `OPERATOR` |  `ADMIN`  | Quy tắc kiểm tra / Giới hạn trên UI & Backend                                                                                            |
| :---------------------------------- | :--------: | :-------: | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **Bật bơm thủ công (`PUMP_ON`)**    | Được phép  | Được phép | Bắt buộc truyền `duration_sec` (`1 <= duration_sec <= 60`); khóa nút khi thiết bị `OFFLINE`, đang `ALARM_GAS`, `PUMP_LIMIT` hoặc có lệnh `PENDING` |
| **Tắt bơm (`PUMP_OFF`)**            | Được phép  | Được phép | Không truyền `duration_sec`; luôn cho phép gửi khi thiết bị `ONLINE` (kể cả khi bơm tự động đang chạy — sẽ kích hoạt `OVERRIDE_HOLD` 60s) |
| **Tắt tiếng còi (`SILENCE_ALARM`)** | Được phép  | Được phép | Không truyền `duration_sec`; chỉ hiệu lực khi thiết bị đang ở `ALARM_FIRE` hoặc `ALARM_GAS` (nếu không báo động sẽ bị từ chối `NOT_IN_ALARM`) |
| **Cập nhật ngưỡng / tham số bơm**   |   Ẩn/Khóa  | Được phép | Chỉ `ADMIN` được gọi `PUT /api/devices/{id}/config`; kiểm tra miền hợp lệ: lửa `500–4000`, khói `300–4000`, gas `300–4000`, `N` `3–20`, max bơm `5–300s`, giữ bơm `0–60s` |
| **Quản lý thiết bị & tài khoản**    |   Ẩn/Khóa  | Được phép | Chỉ `ADMIN` truy cập quản lý `/api/devices` và `/api/users`                                                                              |

### 2.2. Luồng tương tác Gửi lệnh & Polling trên React PWA (từ Mục 8.3)

1. Người dùng bấm nút điều khiển → React PWA gọi `POST /api/devices/{id}/commands`.
   - Nếu nhận `409 Conflict` (`DEVICE_OFFLINE` hoặc `COMMAND_IN_PROGRESS`), hiển thị thông báo lỗi tương ứng ngay cho người dùng.
   - Nếu nhận `202 Accepted {command_id, status: "PENDING", expires_at}`, giao diện chuyển khu vực lệnh sang trạng thái chờ (`"Đang chờ thiết bị xác nhận..."`), **giữ nguyên nhãn trạng thái máy bơm thực tế**.
2. React PWA thực hiện polling `GET /api/commands/{command_id}` và `GET /api/status` để cập nhật cả kết quả lệnh (`EXECUTED` / `REJECTED` kèm `reject_reason` / `TIMEOUT`) lẫn trạng thái thực tế `latest_reading.pump_on` và `latest_reading.alarm_on`.
3. Các mã lý do từ chối lệnh (`reject_reason`) cần chuyển ngữ rõ ràng trên UI:
   - `GAS_HAZARD`: Đang có cảnh báo rò rỉ khí gas — khóa bơm để đảm bảo an toàn cháy nổ.
   - `PUMP_LOCKOUT`: Máy bơm đang bị khóa bảo vệ do đã chạy hết 3 lượt tối đa trong sự cố.
   - `NOT_IN_ALARM`: Hệ thống hiện không ở trạng thái báo động nên không cần tắt còi.
   - `EXPIRED`: Lệnh đã quá hạn hiệu lực 10 giây khi tới thiết bị.
   - `INVALID`: Tham số lệnh không hợp lệ.

### 2.3. Bảng quy tắc hiển thị đồng bộ trạng thái bơm trên React PWA (Nguyên bản Mục 8.3)

| Trạng thái thiết bị & Dữ liệu                                | Nhãn trạng thái máy bơm thực tế                                                 | Khu vực trạng thái lệnh điều khiển                                                                                                          |
| :----------------------------------------------------------- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `ONLINE` và `recorded_at` mới nhất `<= 15 giây`              | Hiển thị đúng theo `latest_reading.pump_on`: **"ĐANG BẬT"** hoặc **"ĐANG TẮT"** | Hiển thị kết quả lệnh gần nhất (`Đã thực thi` / `Bị từ chối: <lý do>`)                                                                      |
| `ONLINE` nhưng `recorded_at` cũ `> 15 giây` (`stale = true`) | **"Chưa rõ (dữ liệu trễ)"** kèm mốc cập nhật cuối                               | Khóa tạm nút gửi lệnh mới nếu đang có lệnh `PENDING`                                                                                        |
| `OFFLINE`                                                    | **"Không xác định (Thiết bị mất kết nối)"**                                     | Vô hiệu hóa nút Bật/Tắt bơm                                                                                                                 |
| Đang có lệnh `PENDING` (trong vòng 10 giây)                  | **Giữ nguyên trạng thái thực tế trước đó**                                      | Hiển thị spinner **"Đang gửi lệnh tới ESP32..."**; nếu thành `TIMEOUT` thì báo _"Thiết bị không phản hồi, hãy kiểm tra trạng thái thực tế"_ |

_(Lưu ý: Cờ `latest_reading.stale = true` đã được Backend tính sẵn trong phản hồi của `GET /api/status` khi `devices.status = 'OFFLINE'` hoặc `NOW() - recorded_at > 15 giây`; ngoài ra khi `mq_warmup = true` hoặc mảng `faults` khác rỗng như `FLAME_SENSOR`, `SMOKE_SENSOR`, `GAS_SENSOR`, `CAMERA`, `PUMP_LIMIT`, giao diện cần hiển thị huy hiệu cảnh báo rõ ràng cho người vận hành)._

---

## 3. Tích hợp FCM Web Push, Service Worker & Quản lý Token (Mục 9.1–9.3, 11.1, 13.2)

### 3.1. Service Worker `firebase-messaging-sw.js` và Điều hướng thông báo

- **Vai trò:** `firebase-messaging-sw.js` chạy nền trên trình duyệt / điện thoại cài PWA để nhận thông báo đẩy một chiều từ FCM HTTP v1 API ngay cả khi người dùng đang đóng tab ứng dụng.
- **Điều hướng khi chạm vào thông báo (`notificationclick`):**
  - Payload từ Backend luôn đính kèm `data.url = "/incidents/{event_id}"` đối với mọi thông báo sự cố (`INCIDENT_WARNING`, `INCIDENT_ALARM_FIRE`, `INCIDENT_ALARM_GAS`, `INCIDENT_CLOSED`, `INCIDENT_PHOTO`, `DEVICE_OFFLINE_ALARM`) hoặc `data.url = "/devices"` đối với cảnh báo thiết bị (`DEVICE_OFFLINE`, `DEVICE_ONLINE`, `DEVICE_FAULT`).
  - Khi người dùng chạm vào thông báo đẩy trên điện thoại/máy tính, Service Worker lấy `data.url`, focus cửa sổ PWA sẵn có (hoặc mở cửa sổ mới) và điều hướng thẳng tới trang `/incidents/{event_id}` để người dùng xem diễn biến thực tế và thao tác điều khiển ngay trong app.
  - Khi ứng dụng đang mở trực tiếp ở tiền cảnh (foreground `onMessage`), hiển thị banner/toast cảnh báo nổi bật kèm nút mở nhanh `/incidents/{event_id}` và kích hoạt làm mới dữ liệu ngay.
- **Xử lý hiển thị ảnh sự cố `INCIDENT_PHOTO` (P2 — Mục 9.3):**
  - Khi nhận thông báo `INCIDENT_PHOTO`, người dùng chạm vào thông báo để mở `/incidents/{event_id}`.
  - Vì endpoint `GET /api/media/{media_id}` yêu cầu `Authorization: Bearer <jwt>` trong header (không gắn trực tiếp vào `notification.image` của FCM), React PWA tải ảnh bằng `fetch`/axios kèm JWT header rồi tạo Object URL (`URL.createObjectURL(blob)`) để hiển thị chuỗi ảnh hiện trường an toàn.

### 3.2. Danh mục các loại thông báo người dùng nhận được trên PWA (từ Mục 9.2)

| Loại thông báo (`kind`) | Khi nào người dùng nhận được                                                 | Ai nhận được                  | Trang đích khi chạm (`data.url`) |
| :---------------------- | :--------------------------------------------------------------------------- | :---------------------------- | :------------------------------- |
| `INCIDENT_WARNING`      | Sự cố mới mở ở mức cảnh báo sớm `WARNING` (khói/gas vượt ngưỡng 3s)          | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `INCIDENT_ALARM_FIRE`   | Xác nhận báo động cháy `ALARM_FIRE` (hoặc tái phát tăng `alarm_seq`)         | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `INCIDENT_ALARM_GAS`    | Xác nhận báo động rò rỉ khí gas `ALARM_GAS` (hoặc tái phát tăng `alarm_seq`) | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `INCIDENT_CLOSED`       | Sự cố đã kết thúc an toàn và đóng lại (`CLOSED`)                             | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `INCIDENT_PHOTO`        | (P2) Chuỗi ảnh hiện trường của sự cố đã đồng bộ xong (`SYNCED`)              | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `DEVICE_OFFLINE_ALARM`  | Thiết bị mất kết nối khẩn cấp **ngay trong lúc đang có báo động `ALARM`**    | `OPERATOR` & `ADMIN` (active) | `/incidents/{event_id}`          |
| `DEVICE_OFFLINE`        | Thiết bị chuyển sang `OFFLINE` khi hệ thống đang bình thường                 | Chỉ `ADMIN` (active)          | `/devices`                       |
| `DEVICE_ONLINE`         | Thiết bị kết nối `ONLINE` trở lại sau khi từng `OFFLINE`                     | Chỉ `ADMIN` (active)          | `/devices`                       |
| `DEVICE_FAULT`          | Xuất hiện mã lỗi phần cứng mới trong mảng `faults`                           | Chỉ `ADMIN` (active)          | `/devices`                       |

### 3.3. Quản lý vòng đời Phiên đăng nhập & FCM Token khi Login / Logout (Mục 11.1 & 13.2)

1. **Khi Đăng nhập (`POST /api/auth/login`):**
   - Nhận JWT có thời hạn **8 giờ** cùng thông tin `user` (`user_id`, `username`, `role`).
   - Xử lý rõ mã lỗi `401` (sai tên đăng nhập/mật khẩu) và `423 Locked` (tài khoản đang bị khóa tạm thời **15 phút** sau 5 lần nhập sai mật khẩu liên tiếp).
2. **Đăng ký / Làm mới quyền nhận thông báo (`POST /api/fcm-tokens`):**
   - Sau khi đăng nhập thành công (và khi người dùng cấp quyền `Notification.requestPermission() === 'granted'`), React PWA dùng Firebase JS SDK (`getToken(messaging, { vapidKey })` gắn với Service Worker đăng ký sẵn) để lấy FCM Registration Token.
   - Gửi `POST /api/fcm-tokens` với body `{"token": "...", "device_label": "..."}` (ví dụ `"Chrome Android"`, `"Edge Laptop"`, `"iOS PWA"`).
   - Backend sẽ tự động upsert theo `token` và gán lại `user_id` về tài khoản vừa đăng nhập (`is_active = true`, `last_seen_at = NOW()`), đảm bảo nếu đổi tài khoản trên cùng một trình duyệt/điện thoại thì tài khoản cũ không còn nhận nhầm cảnh báo.
   - Nên gọi xác nhận lại `POST /api/fcm-tokens` mỗi lần mở lại ứng dụng khi phiên JWT còn hạn để cập nhật `last_seen_at` và đồng bộ nếu trình duyệt vừa xoay vòng token.
3. **Khi Đăng xuất (`DELETE /api/fcm-tokens` — Bắt buộc trước khi xóa JWT):**
   - Trước khi xóa JWT khỏi bộ nhớ trình duyệt, nếu máy hiện tại đang có FCM `token`, React PWA **bắt buộc gọi `DELETE /api/fcm-tokens`** với body `{"token": "..."}` (kèm JWT hiện tại) để Backend thu hồi token (`is_active = false`), đảm bảo thiết bị vừa đăng xuất **ngừng nhận thông báo đẩy ngay lập tức** (kịch bản nghiệm thu `TC-08`).

---

## 4. Cấu hình Build Vite, Biến môi trường & Đóng gói PWA (Mục 13.2 & 14)

### 4.1. Biến môi trường lúc build React PWA (`Vite` — Mục 14)

Khai báo đầy đủ 5 biến môi trường tiền tố `VITE_` khi build giao diện:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_VAPID_KEY=...
```

> **Lưu ý bảo mật (Mục 13.2):** `firebaseConfig` và `vapidKey` phía client trong React PWA là khóa định danh công khai theo thiết kế chuẩn của Firebase Web Push, chỉ dùng để trình duyệt xin cấp FCM Registration Token, hoàn toàn không có quyền gửi thông báo. Tuyệt đối **không bao giờ** đưa tệp JSON Service Account của Firebase Admin SDK vào thư mục mã nguồn Frontend.

### 4.2. Đóng gói Static Build & Phục vụ qua HTTPS Tunnel (Mục 14)

- Bản build tĩnh `dist/` của React PWA được phục vụ trực tiếp bởi tiến trình Backend (hoặc reverse proxy cùng gốc tên miền) để dùng chung origin với `/api/*` (tránh lỗi CORS phức tạp).
- Hai tệp **`manifest.webmanifest`** (cấu hình tên app, icon, `display: "standalone"` để cài đặt lên màn hình chính điện thoại) và **`firebase-messaging-sw.js`** bắt buộc phải được phục vụ đúng tại đường dẫn gốc **`/`** của tên miền HTTPS (`PUBLIC_PWA_URL=https://<ten-mien-tunnel>`).
- Khi mất Internet nhưng mạng LAN nội bộ vẫn hoạt động (kịch bản `TC-09`), người vận hành mở React PWA qua địa chỉ LAN nội bộ vẫn theo dõi được trạng thái cảm biến, sự cố và điều khiển máy bơm bình thường qua HTTP Polling `/api/status`.
