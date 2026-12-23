# Fire Detector v2 — Hệ thống Cảnh báo Cháy & Rò rỉ Khí Gas Thông minh

Đồ án học phần **IT4735 — IoT và Ứng dụng**.  
Hệ thống giám sát cháy (cảm biến lửa hồng ngoại), rò rỉ khí gas (`MQ-6`) và môi trường (`DHT11`) theo kiến trúc **Edge-first (an toàn cục bộ trên ESP32-DevKit)** kết hợp **MQTTS (TLS 1.2 + mTLS)**, **NestJS + PostgreSQL**, **FCM HTTP v1 Web Push**, và **React PWA**.

---

## 1. Kiến trúc tổng thể

```mermaid
flowchart LR
    subgraph EDGE ["Lớp Thiết bị (ESP32-DevKit)"]
        SEN["IR Flame + MQ-6 + DHT11 + Nút nhấn"] --> DK["ESP32-DevKit (FSM 4 trạng thái & Bơm 3 chế độ)"]
        DK --> ACT["Relay Máy bơm, Còi, LED trạng thái"]
    end

    subgraph SERVER ["Lớp Máy chủ (Docker Compose)"]
        MQ["Mosquitto MQTTS (:8883 mTLS / :1883 nội bộ)"] <--> BE["NestJS Backend (:8080)"]
        BE <--> DB[("PostgreSQL 17 (:5432)")]
        FE["React PWA + Nginx (:3000, proxy /api/*)"] <--> BE
    end

    subgraph CLIENT ["Lớp Ứng dụng & Push"]
        FCM["FCM HTTP v1 API"] -->|"Web Push"| USER["Trình duyệt / Mobile PWA"]
    end

    DK <-->|"MQTTS TLS 1.2 + mTLS"| MQ
    USER <-->|"HTTP/HTTPS"| FE
    BE -->|"Firebase Admin SDK"| FCM
```

### Nguyên tắc an toàn cốt lõi

- **Edge-first:** Toàn bộ đọc cảm biến (1s/chu kỳ), chống báo giả (`confirm_cycles_n`), bật còi/LED/bơm tự động (`ALARM_FIRE`), và khóa cứng máy bơm khi rò rỉ gas (`ALARM_GAS`) chạy **hoàn toàn cục bộ trên ESP32-DevKit**, hoạt động bình thường cả khi mất Wi-Fi/Server.
- **No Optimistic UI:** Giao diện chỉ cập nhật trạng thái máy bơm theo `latest_reading.pump_on` thực tế do ESP32 gửi về qua MQTT, tách biệt với trạng thái lệnh (`PENDING` / `EXECUTED` / `REJECTED` / `TIMEOUT`).
- **Bảo mật đa tầng:** MQTTS TLS 1.2 + xác thực hai chiều mTLS (`CN = device_id`) + Mosquitto ACL (`fire/%u/...`); JWT Access Token (RAM) + Rotating `HttpOnly` Refresh Cookie; RBAC (`ADMIN` / `OPERATOR`), Helmet, và Rate Limiting.

---

## 2. Cấu trúc kho mã nguồn

```text
fire-detector-v2/
├── docker-compose.yml              # Dựng toàn bộ 4 service server (postgres, mosquitto, backend, frontend)
├── .env.example                    # Mẫu biến môi trường cho Docker Compose
├── .dockerignore
├── package.json                    # pnpm workspace root
├── pnpm-workspace.yaml
├── esp32-firmware/
│   └── esp32-devkit/               # Firmware PlatformIO/Arduino cho ESP32-DevKit + unit test mô phỏng
├── backend-app/                    # NestJS REST API, MQTT Ingest, TypeORM migrations, FCM, Dockerfile
├── frontend-app/                   # React 19 + Vite 8 PWA, Nginx config, Dockerfile
├── infra/
│   └── mosquitto/                  # mosquitto.conf, acl_file, init-certs.sh (mTLS), init-passwords.sh
└── docs/                           # Tài liệu thiết kế chi tiết, tiến độ & bộ kiểm thử Postman
    ├── 00_OVERVIEW.md
    ├── 01_CONTRACTS_MQTT_AND_FCM.md
    ├── 02_FIRMWARE_ESP32_DEVKIT.md
    ├── 04_DATABASE_SCHEMA.md
    ├── 05_BACKEND_API_AND_JOBS.md
    ├── 06_FRONTEND_REACT_PWA.md
    ├── 07_OPS_SECURITY_AND_QA.md
    ├── 08_BOM_WIRING_AND_HANDOVER.md
    ├── 09_PROJECT_MANAGEMENT_AND_LOGS.md
    ├── PROGRESS.md
    └── postman/
        ├── fire-detector-v2.postman_collection.json
        └── fire-detector-v2.postman_environment.json
```

---

## 3. Hướng dẫn dựng toàn bộ hệ thống phía Server (Docker Compose)

### Yêu cầu môi trường

- **Docker** và **Docker Compose v2** (`docker compose`)
- **OpenSSL** (để sinh chứng thư CA/mTLS cho Mosquitto)

### Bước 1: Tạo mật khẩu & chứng thư mTLS cho Mosquitto (chạy lần đầu)

```bash
# 1. Tạo password_file cho tài khoản nội bộ `backend`
./infra/mosquitto/init-passwords.sh

# 2. Sinh CA nội bộ, chứng thư broker và chứng thư thiết bị đầu tiên `dk-01`
# Thay <IP_LAN> bằng địa chỉ IP LAN máy chủ (ví dụ: 192.168.1.100)
./infra/mosquitto/init-certs.sh <IP_LAN> dk-01
```

### Bước 2: Cấu hình biến môi trường

```bash
cp .env.example .env
```

Mở `.env` và điều chỉnh các giá trị quan trọng:

- `POSTGRES_PASSWORD`, `MQTT_PASSWORD` (phải khớp mật khẩu tài khoản `backend` vừa tạo ở Bước 1), `JWT_SECRET` (chuỗi ngẫu nhiên ≥ 32 ký tự).
- _(Tùy chọn FCM Web Push)_ Điền các biến `VITE_FIREBASE_*` trong `.env` và đặt tệp Firebase Service Account JSON tại `backend-app/secrets/firebase-service-account.json`. Nếu chưa cấu hình, hệ thống vẫn chạy bình thường ở chế độ dry-run.
- _(Nếu chạy qua HTTPS Tunnel như Tailscale Funnel / Cloudflare Tunnel)_ Đặt `COOKIE_SECURE=true` và thêm domain HTTPS vào `CORS_ORIGINS`.

### Bước 3: Khởi chạy toàn bộ 4 dịch vụ

```bash
docker compose up -d --build
```

Kiểm tra trạng thái dịch vụ:

```bash
docker compose ps
curl http://127.0.0.1:8080/api/health
# Kỳ vọng: {"db":"ok","mqtt":"ok"}
```

Truy cập giao diện quản trị React PWA tại: **`http://localhost:3000`**

- Tài khoản quản trị mặc định (theo `.env.example`): `admin` / `admin123` _(nên đổi ngay mật khẩu sau lần đăng nhập đầu tiên)_.

---

## 4. Nạp firmware `ESP32-DevKit`

```bash
cd esp32-firmware/esp32-devkit
cp include/secrets.h.example include/secrets.h
```

Cập nhật `MQTT_HOST` (IP LAN của máy chủ), `DEVICE_ID` (`dk-01`), cùng nội dung `CA_CERT`, `DEVICE_CERT`, `DEVICE_KEY` từ `infra/mosquitto/certs/` vào `include/secrets.h`, sau đó nạp bằng PlatformIO:

```bash
pio run -t upload
pio device monitor -b 115200
```

Lần đầu khởi động, kết nối điện thoại vào Wi-Fi AP **`FireDetector-Setup`** (`192.168.4.1`) để cấu hình Wi-Fi 2.4 GHz (hoặc giữ nút `GPIO33` 5 giây ở trạng thái `NORMAL` để mở lại cổng cấu hình).

---

## 5. Kiểm thử (Unit Tests & Postman Collection)

### Chạy kiểm thử tự động & build cục bộ

```bash
# Backend unit tests & build
cd backend-app && npm run build && npm test

# Frontend lint & production build
cd frontend-app && npm run lint && npm run build

# Firmware host simulation tests (g++)
g++ -std=c++17 esp32-firmware/esp32-devkit/test/sim_phase1_tests.cpp -o /tmp/sim_test && /tmp/sim_test
```

### Chạy bộ sưu tập kiểm thử Postman

1. Mở **Postman** → **Import** hai tệp trong `docs/postman/`:
   - `fire-detector-v2.postman_collection.json`
   - `fire-detector-v2.postman_environment.json`
2. Chọn environment **`Fire Detector v2 - Local`**, kiểm tra biến `base_url` (mặc định `http://localhost:3000`, hoặc `http://127.0.0.1:8080`).
3. Chạy tuần tự qua **Collection Runner** hoặc từng request:
   - Request `Login (ADMIN)` tự động lưu `access_token` vào environment để các request sau dùng ngay.
   - Bao gồm đủ 22 endpoint API cùng các test case xác thực (`401`), phân quyền RBAC (`403`), và kiểm tra validation (`400`).

---

## 6. Tài liệu đặc tả kỹ thuật (`docs/`)

| Tài liệu                                                                           | Nội dung                                                                                                   |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| [`docs/00_OVERVIEW.md`](docs/00_OVERVIEW.md)                                       | Tổng quan hệ thống, yêu cầu chức năng (`FR-01`..`FR-12`), kiến trúc và lộ trình                            |
| [`docs/01_CONTRACTS_MQTT_AND_FCM.md`](docs/01_CONTRACTS_MQTT_AND_FCM.md)           | Ma trận giao thức, Mosquitto ACL, topic/payload MQTT (`v: 1`), luồng FCM Push                              |
| [`docs/02_FIRMWARE_ESP32_DEVKIT.md`](docs/02_FIRMWARE_ESP32_DEVKIT.md)             | Quy tắc chống báo giả, FSM 4 trạng thái, bơm 3 chế độ, sơ đồ chân GPIO                                     |
| [`docs/04_DATABASE_SCHEMA.md`](docs/04_DATABASE_SCHEMA.md)                         | Sơ đồ ER và lược đồ PostgreSQL (8 bảng, khóa ngoại, ràng buộc & chỉ số)                                    |
| [`docs/05_BACKEND_API_AND_JOBS.md`](docs/05_BACKEND_API_AND_JOBS.md)               | Vòng đời lệnh điều khiển từ xa, danh sách REST API và các tác vụ định kỳ                                   |
| [`docs/06_FRONTEND_REACT_PWA.md`](docs/06_FRONTEND_REACT_PWA.md)                   | Thiết kế React PWA, quy tắc No-Optimistic-UI, Service Worker deep-linking                                  |
| [`docs/07_OPS_SECURITY_AND_QA.md`](docs/07_OPS_SECURITY_AND_QA.md)                 | Kiến trúc bảo mật (mTLS, JWT, OWASP IoT Top 10), checklist 12 mục & kịch bản kiểm thử (`TC`, `SEC`, `ADV`) |
| [`docs/08_BOM_WIRING_AND_HANDOVER.md`](docs/08_BOM_WIRING_AND_HANDOVER.md)         | Danh mục vật tư (BOM), sơ đồ đấu nối mạch điện                                                             |
| [`docs/09_PROJECT_MANAGEMENT_AND_LOGS.md`](docs/09_PROJECT_MANAGEMENT_AND_LOGS.md) | Nhật ký lỗi & bài học                                                                                      |
| [`docs/PROGRESS.md`](docs/PROGRESS.md)                                             | Theo dõi tiến độ triển khai dự án                                                                          |
