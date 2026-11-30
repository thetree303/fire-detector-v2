# 03. ESP32-CAM FIRMWARE: SCENE PHOTO CAPTURE & HTTP SYNC (OPTIONAL P2)

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Section 6.7, `ESP32-CAM` specs in Appendix B, and cross-referenced rules from Sections 6.1–6.6, 11.4; see system overview in `docs/00_OVERVIEW.md`)_

---

## 6.7. Internal `ESP32-DevKit` ↔ `ESP32-CAM` UART Protocol & Photo Sync Flow (Optional P2)

Both boards connect directly over 3.3V UART (shared `GND`, `115200 8N1`):

- **Pin Wiring:** `ESP32-DevKit GPIO17 (TX2)` → `ESP32-CAM GPIO13 (RX)`; `ESP32-DevKit GPIO16 (RX2)` ← `ESP32-CAM GPIO4 (TX)`. The MicroSD slot on `ESP32-CAM` MUST operate in **1-bit SD_MMC mode** (`CLK=GPIO14`, `CMD=GPIO15`, `D0=GPIO2`) to free `GPIO4` and `GPIO13` (avoid `GPIO12` because it is a boot flash-voltage strapping pin).
- **ASCII Command Set (`\n`-terminated):**
  - DevKit → CAM: `START:<event_id>` (begin burst capture), `STOP` (stop burst capture).
  - CAM → DevKit: `ACK:START:<event_id>`, `ACK:STOP`, or `ERR:<error_code>` (`SD_FAIL`, `CAM_FAIL`).
- **Strict Non-blocking Rule:** If DevKit does not receive `ACK` within 500 ms, its UART task retries up to 3 times using asynchronous `millis()` timers (**NEVER use blocking `delay()` inside or blocking the sensor loop**). After 3 failed attempts, DevKit appends `"CAMERA"` to its `faults` array and continues buzzer/pump operation unimpeded. (If a zone has no `CAMERA` registered in PostgreSQL, Backend silently ignores `"CAMERA"` fault codes for that zone.)
- **Capture, Storage, and Upload Rules on `ESP32-CAM`:**
  1. Upon receiving `START:<event_id>`, the camera captures **1 JPEG frame per second** (VGA `640×480`, ~20–40 KB/frame), writes each frame to MicroSD at `/events/<event_id>/<seq>.jpg` (`seq` starting at `0`), and logs sync state in `/events/<event_id>/index.txt`.
  2. To prevent MicroSD exhaustion and LAN saturation if `STOP` is missed, each incident burst is hard-capped at **60 frames or 120 seconds** (whichever comes first). When MicroSD occupancy exceeds `85%`, firmware evicts the oldest incident directory **whose upload is already completed** (MUST NEVER delete unsynced photos).
  3. A background upload task reads unsynced frames from MicroSD and sends `POST /device-api/events/{event_id}/images` over internal LAN. If Backend returns `404 EVENT_NOT_FOUND` (because DevKit's MQTT `event` packet has not arrived yet), the camera retains the photo and retries after 5 seconds. Once `STOP` has been received (or burst cap reached) AND all frames for that incident have been uploaded, the camera calls `POST /device-api/events/{event_id}/images/complete` passing `total`.

---

## Retry Backoff, Timestamp, MQTT Heartbeat & HTTP Auth Rules for `ESP32-CAM`

_(Consolidated verbatim in logic from Sections 6.1, 6.2, 6.3, 6.5, 6.6, and 11.4)_

### 1. Photo Upload Retry Backoff & Idempotency (Section 6.6)

| Stream                | Offline Buffering & Retry Mechanism                                                                       | Deduplication / Idempotency Guarantee                                                                                                      |
| :-------------------- | :-------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| **Photo Upload (P2)** | Persist JPEG files and sync manifest on MicroSD; retry HTTP POST with backoff `2s → 5s → 15s → 60s`       | PostgreSQL `UNIQUE (event_id, sequence_no)`; on duplicate upload, Backend returns `200 OK {"duplicate": true}` so camera marks frame synced |

### 2. HTTP Authentication & Media Upload Endpoints (Sections 6.1 & 11.4)

- **HTTP Device Token Authentication:** When an `ADMIN` creates a `CAMERA` device (`POST /api/devices`), Backend generates a random 32-byte `api_token` (64-char hex string), returns it **once only** for flashing into `ESP32-CAM` firmware, and stores only its `SHA-256` hash in `devices.api_token_hash`. The camera MUST send `Authorization: Bearer <device_token>` over internal LAN.
- **`/device-api` Endpoint Contracts (Internal LAN Only):**

| Method | Endpoint                                        | Auth                             | Purpose                                  | Request Contract                                                                                               | Response Contract                                                                                                                                                                   |
| :----- | :---------------------------------------------- | :------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/device-api/events/{event_id}/images`          | Device Token (`CAMERA`, LAN only)| Upload 1 raw JPEG frame from `ESP32-CAM` | Headers `Content-Type: image/jpeg`, `X-Seq: 0`, `X-Captured-At: 1764470002`; Raw JPEG binary body (`<= 200 KB`) | `201 {"stored": true}`; `200 {"duplicate": true}` if `(event_id, seq)` exists; `403` mismatched `zone_code` or non-LAN source; `404 EVENT_NOT_FOUND` (camera retains & retries in 5s)|
| `POST` | `/device-api/events/{event_id}/images/complete` | Device Token (`CAMERA`, LAN only)| Signal completion of incident burst      | `{"total": 18}`                                                                                                | `200 {"image_sync_status": "SYNCED"}` if all frames present; `200 {"image_sync_status": "PENDING", "missing_seq": [4, 5]}` if frames are still missing                               |

### 3. NTP Time Synchronization for `X-Captured-At` (Section 6.5)

- When network access is available, `ESP32-CAM` syncs UTC time via NTP (`pool.ntp.org` or LAN NTP server). Firmware considers its RTC valid iff `epoch > 1700000000`.
- If the camera cold-boots in an isolated network without NTP, it MUST send an empty `X-Captured-At` header; Backend substitutes server reception time and sets `is_time_estimated = TRUE`. If `X-Captured-At` is more than 5 minutes in the future relative to server UTC time, Backend also replaces it with server time and sets `is_time_estimated = TRUE`.

### 4. MQTT Status Heartbeat & LWT on `ESP32-CAM` (Sections 6.2 & 6.3)

- `ESP32-CAM` connects to Mosquitto (`:1883` on LAN) using `username` = `device_id` (e.g., `cam-01`), `clean_session = true`, `keepalive = 30s`, and non-blocking reconnect backoff `1s → 2s → 4s → 8s → ... → max 60s` (+ `0–500 ms` jitter).
- Configure LWT on `fire/{id}/status` (QoS 1, `retain = true`):
  ```json
  { "v": 1, "online": false }
  ```
- Publish heartbeat immediately upon connect and every **30 seconds** thereafter on `fire/{id}/status` (QoS 1, `retain = true`), optionally including MicroSD health and unsynced frame count:
  ```json
  { "v": 1, "online": true, "uptime_ms": 987654, "fw": "1.0.0", "rssi": -62, "sd_ok": true, "pending_images": 0 }
  ```

---

## `ESP32-CAM` Hardware Specifications & Pin Assignment (Appendix B)

> Verify actual module pinouts before applying power.

### 1. Camera Subsystem BOM (from Table B.1)

| Subsystem             | Recommended Component                                             | Mandatory Power & Assembly Notes                                                                                           |
| :-------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| **Camera Node (`P2`)**| `ESP32-CAM` (AI-Thinker OV2640) + `<= 16 GB` MicroSD card (FAT32) | Supply dedicated regulated `5V >= 2A` power to `ESP32-CAM` to prevent brown-out resets during concurrent WiFi TX & SD I/O  |

### 2. `ESP32-CAM` GPIO Pin Allocation (from Section 6.7 & Table B.2)

| `ESP32-CAM` Function                    | `ESP32-CAM` Pin | Connection / Mode                     | Hardware Safety Notes                                                                                      |
| :-------------------------------------- | :-------------: | :------------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| UART RX (receives `START`/`STOP`)       |    `GPIO13`     | Wired to DevKit `GPIO17` (`TX2`)      | `3.3V` UART, `115200 8N1`; MUST share common `GND` between both boards                                     |
| UART TX (sends `ACK`/`ERR`)             |     `GPIO4`     | Wired to DevKit `GPIO16` (`RX2`)      | Freed by running MicroSD in 1-bit mode (note: `GPIO4` on AI-Thinker is also wired to the onboard Flash LED)|
| MicroSD Clock (`CLK`)                   |    `GPIO14`     | SD_MMC **1-bit mode**                 | Run SD card in 1-bit mode to free `GPIO4` and `GPIO13`                                                     |
| MicroSD Command (`CMD`)                 |    `GPIO15`     | SD_MMC **1-bit mode**                 | —                                                                                                          |
| MicroSD Data 0 (`D0`)                   |     `GPIO2`     | SD_MMC **1-bit mode**                 | —                                                                                                          |
| Reserved / Prohibited Strapping Pin     |    `GPIO12`     | Leave unconnected (floating)          | **MUST NOT use `GPIO12`** — boot strapping pin selecting internal flash voltage (`VDD_SDIO`) on ESP32      |
