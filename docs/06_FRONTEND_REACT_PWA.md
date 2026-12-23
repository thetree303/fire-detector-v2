# 06. GIAO DIỆN REACT PWA, HỆ THỐNG THIẾT KẾ & QUY TẮC ĐỒNG BỘ UI

_(Đặc tả React PWA tinh gọn — xem hợp đồng REST API tại `docs/05_BACKEND_API_AND_JOBS.md`)_

---

## 1. Công nghệ sử dụng & Quy tắc chống sai lệch trạng thái

- **Nền tảng cốt lõi:** React 19 + Vite 8 + TypeScript + `vite-plugin-pwa` + Firebase JS SDK (`firebase-messaging-sw.js`) + **HTTP Polling mỗi 3 giây** (`GET /api/status`). Không dùng WebSocket, không dùng Firestore/RTDB.
- **Thư viện giao diện & tiện ích (`frontend-app/`):**
  - **Styling & Biểu tượng:** `tailwindcss` + `@tailwindcss/vite`, `lucide-react`
  - **Chuyển động & Phản hồi:** `framer-motion` (hiệu ứng chuyển trang & ngăn kéo menu di động), `react-hot-toast` (thông báo nổi cho lệnh & FCM foreground)
  - **Định tuyến, HTTP & Biểu đồ:** `react-router-dom`, `axios`, `recharts`
  - **PWA & Push:** `vite-plugin-pwa`, `firebase`
- **Yêu cầu HTTPS cho Web Push:** Giao diện và `/api/*` chạy chung một origin qua Nginx reverse proxy và có thể mở HTTPS qua Tunnel (`Tailscale Funnel` hoặc `Cloudflare Tunnel`) để trình duyệt máy tính và điện thoại cấp quyền Service Worker và FCM Web Push.
- **Quy tắc nghiêm ngặt Không Optimistic UI (No-Optimistic-UI):** Khi bấm `"Bật bơm"` hoặc `"Tắt bơm"`, giao diện **TUYỆT ĐỐI KHÔNG** tự đổi trạng thái nhãn máy bơm phần cứng ngay lập tức. Tiến trình lệnh (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`) được hiển thị tách biệt hoàn toàn với nhãn trạng thái phần cứng thực tế (`latest_reading.pump_on`).

---

## 2. Phân quyền thao tác & Ma trận đồng bộ trạng thái Máy bơm

### 2.1. Quy tắc phân quyền theo vai trò

| Thao tác | `OPERATOR` | `ADMIN` | Điều kiện khóa trên UI |
| :--- | :---: | :---: | :--- |
| **Bật bơm (`1–60s`)** | Được phép | Được phép | Khóa khi `OFFLINE`, đang `ALARM_GAS`, `pump_limit == true`, hoặc đang có lệnh `PENDING` |
| **Tắt bơm** | Được phép | Được phép | Cho phép bất cứ khi nào thiết bị `ONLINE` |
| **Tắt còi báo động** | Được phép | Được phép | Cho phép khi `ONLINE` và `system_state` là `ALARM_FIRE` hoặc `ALARM_GAS` |
| **Chỉnh ngưỡng / Thời gian bơm** | Ẩn | Được phép | Chỉ `ADMIN` (`PUT /api/devices/{id}/config`) |
| **Quản lý Thiết bị & Người dùng** | Ẩn | Được phép | Chỉ `ADMIN` |

### 2.2. Hiển thị Trạng thái Phần cứng so với Trạng thái Lệnh

| Trạng thái thiết bị | Nhãn Máy bơm Phần cứng | Phản hồi Trạng thái Lệnh |
| :--- | :--- | :--- |
| `ONLINE` và `stale == false` (`<= 15s`) | Phản ánh đúng `latest_reading.pump_on` (**ON** / **OFF**) | Kết quả lệnh gần nhất (`Executed` / `Rejected: <reason>`) |
| `ONLINE` và `stale == true` (`> 15s`) | **Không xác định (dữ liệu cũ)** | Hiển thị thời điểm nhận dữ liệu cuối |
| `OFFLINE` | **Không xác định (thiết bị mất kết nối)** | Vô hiệu hóa toàn bộ nút điều khiển |
| Lệnh đang `PENDING` (`<= 10s`) | **Giữ nguyên nhãn `pump_on` trước đó** | Hiển thị vòng quay `"Đang chờ ESP32 xác nhận..."` |

_(Hiển thị rõ các nhãn cảnh báo phụ khi `mq_warmup == true`, `pump_limit == true`, hoặc `manual_alarm == true`.)_

---

## 3. Vòng đời Phiên đăng nhập & FCM Web Push

1. **Đăng nhập & Đăng ký Token:** Sau khi `POST /api/auth/login` thành công (Access Token chỉ lưu trong RAM, Refresh Token nằm trong cookie `HttpOnly`), yêu cầu quyền Thông báo trình duyệt, lấy FCM token qua Firebase JS SDK (`VITE_FIREBASE_*` + `VITE_FIREBASE_VAPID_KEY`), và gọi `POST /api/fcm-tokens`.
2. **Chế độ dự phòng an toàn (Dry-run):** Nếu chưa khai báo biến môi trường `VITE_FIREBASE_*`, `src/utils/firebase.ts` tự bỏ qua khởi tạo Firebase (trả `null`) để Đăng nhập, Dashboard, Biểu đồ và Sự cố vẫn hoạt động 100% không phụ thuộc Firebase.
3. **Điều hướng sâu (`public/firebase-messaging-sw.js`):** Khi người dùng chạm vào thông báo đẩy, Service Worker đọc `data.url` (ví dụ `"/incidents/12"`) để mở/focus thẳng vào màn hình chi tiết sự cố đó. Nếu ứng dụng đang mở trên màn hình (`onMessage`), hiển thị toast cảnh báo nổi bật (`react-hot-toast`) và kích hoạt làm mới `/api/status` ngay lập tức.
4. **Dọn dẹp khi đăng xuất:** **Trước khi** gọi `POST /api/auth/logout` và xóa Access Token trong RAM, gọi `DELETE /api/fcm-tokens` để trình duyệt/điện thoại vừa đăng xuất ngừng nhận thông báo đẩy ngay lập tức.

---

## 4. Hệ thống Thiết kế Trực quan (Editorial / Brutalist Light Theme)

Áp dụng phong cách biên tập kỹ thuật độ tương phản cao, sắc nét:

### 4.1. Bảng màu ngữ nghĩa

| Thành phần / Mục đích | Mã màu | Ngữ nghĩa |
| :--- | :---: | :--- |
| **Nền chính** | `#ffffff` | Nền trắng tinh khiết (`color-scheme: light`) |
| **Chữ chính & Đường viền đậm** | `#000000` | Chữ chính, viền nhấn mạnh, nút tương phản cao |
| **Chữ phụ & Đường kẻ lưới** | `#a3a3a3` | Nhãn phụ, metadata, viền lưới 1px (`#e2e2e2` nhạt) |
| **Cảnh báo Cháy (`ALARM_FIRE`)** | `#F63115` | Biểu ngữ cháy khẩn cấp, mức nguy hiểm cảm biến lửa |
| **Đỏ nhấn phụ** | `#FF204E` | Nhấn mạnh trạng thái nguy hiểm / nhãn báo động |
| **Cảnh báo / Khí Gas (`WARNING`, `ALARM_GAS`)** | `#fcad03` | Cảnh báo khí gas, `mq_warmup`, `stale` |
| **Trực tuyến / An toàn** | `#10B981` | Chấm trạng thái `ONLINE`, nhãn `NORMAL`, chỉ số an toàn |

### 4.2. Kiểu chữ & Bề mặt

- **Phông chữ:** **`Lexend`** (nạp từ Google Fonts trong `index.html`, độ đậm `400..700`).
- **Tiêu đề:** In hoa (`uppercase`), nét vừa (`500`), giãn chữ chặt (`tracking-tight`).
- **Bề mặt & Viền:** Ưu tiên mặt phẳng trắng chia ô bằng đường kẻ 1px sắc nét, góc vuông gọn gàng, tránh đổ bóng nặng để người vận hành đọc nhanh chỉ số khi có sự cố.

---

## 5. Bố cục Ứng dụng & Đặc tả các Màn hình

### 5.1. Khung 2 cột đáp ứng (`AppShell`)

- **Máy tính (`>= lg`):** Thanh bên trái cố định (`Sidebar`, `w-64`, nền trắng, `border-r`) + vùng nội dung chính cuộn độc lập.
- **Di động (`< lg`):** Thanh trên cùng cố định có nút mở menu trượt (`framer-motion` drawer).
- **Các mục trên thanh điều hướng:**
  1. **Logo thương hiệu:** `FIRE DETECTOR v2`.
  2. **Bộ chọn thiết bị trực tiếp:** Liệt kê các bộ điều khiển từ `/api/status` (ví dụ `dk-01 - zone-01`) kèm chấm trạng thái sống.
  3. **Điều hướng chính:**
     - `TỔNG QUAN` (`/`) — Bảng điều khiển trực tiếp & Điều khiển từ xa
     - `BIỂU ĐỒ` (`/charts`) — Lịch sử dữ liệu cảm biến
     - `SỰ CỐ` (`/incidents`) — Lịch sử & Chi tiết sự cố (`/incidents/:id`)
     - `LỊCH SỬ LỆNH` (`/commands`) — Nhật ký lệnh điều khiển từ xa
     - _(Chỉ `ADMIN`)_ `THIẾT BỊ & NGƯỠNG` (`/devices`), `NGƯỜI DÙNG` (`/users`)
     - `HỒ SƠ` (`/profile`) — Cập nhật thông tin cá nhân & Đổi mật khẩu

### 5.2. Chức năng từng màn hình chính

1. **`LoginPage` (`/login`):** Biểu mẫu đăng nhập độ tương phản cao, hiển thị lỗi rõ ràng khi sai tài khoản/mật khẩu hoặc vượt giới hạn tốc độ (`429`).
2. **`DashboardPage` (`/` — poll `GET /api/status` mỗi 3 giây):**
   - **Biểu ngữ sự cố khẩn cấp:** Hiển thị toàn chiều rộng khi `open_incidents.length > 0` (`#F63115` cho `FIRE`, `#fcad03` cho `GAS_LEAK`), dẫn thẳng tới `/incidents/{incident_id}`.
   - **Lưới thông số thiết bị:** Thanh trạng thái (`ONLINE`/`OFFLINE`, `system_state`, `stale`, `mq_warmup`, `pump_limit`, `manual_alarm`), 4 ô cảm biến (**LỬA**, **GAS**, **NHIỆT ĐỘ**, **ĐỘ ẨM**), 2 ô cơ cấu chấp hành (**MÁY BƠM**, **CÒI BÁO ĐỘNG** — tuyệt đối không Optimistic UI), bảng điều khiển từ xa (`RemoteControlPanel`), và biểu đồ thu gọn 60 điểm gần nhất.
3. **`ChartsPage` (`/charts`):** Chọn thiết bị, số điểm (`60`, `120`, `300`, `500`) hoặc khoảng thời gian `from`/`to`; vẽ biểu đồ đường Lửa & Gas cùng biểu đồ môi trường Nhiệt độ & Độ ẩm (`DHT11`).
4. **`IncidentsPage` (`/incidents`) & `IncidentDetailPage` (`/incidents/:id`):** Lọc theo trạng thái (`OPEN`/`CLOSED`), loại sự cố (`FIRE`/`GAS_LEAK`), phân trang; trang chi tiết (đích đến của FCM deep-link) hiển thị thông số đỉnh (`peak_flame`, `peak_gas`, `pump_activated`, `trigger_source`) và bảng lệnh liên quan.
5. **`DevicesPage` (`/devices`) & `UsersPage` (`/users`) (`ADMIN`):** Quản trị thiết bị `CONTROLLER`, đồng bộ cấu hình ngưỡng xuống ESP32 qua MQTT retained, và quản trị tài khoản/vai trò người dùng.

---

## 6. Cấu trúc thư mục & Biến môi trường (`frontend-app/`)

```text
frontend-app/
├── Dockerfile                        # Multi-stage build (Node 24 + Nginx 1.27)
├── nginx.conf                        # Reverse proxy /api/* -> backend:8080 & SPA fallback
├── .env.example
├── index.html                        # Nạp phông chữ Google Font "Lexend"
├── public/
│   └── firebase-messaging-sw.js      # Service Worker nhận Web Push nền & điều hướng sâu
└── src/
    ├── api/                          # axiosClient.ts (auto-refresh 401), fireApi.ts
    ├── context/                      # AuthContext.tsx, StatusContext.tsx
    ├── components/                   # AppShell, Sidebar, PageContainer, StatusBadge, SensorChart, RemoteControlPanel, PaginationBar
    ├── pages/                        # Login, Dashboard, Charts, Incidents, IncidentDetail, Commands, Devices, Users, Profile
    └── utils/firebase.ts             # Khởi tạo Firebase an toàn (bỏ qua nếu chưa cấu hình env)
```
