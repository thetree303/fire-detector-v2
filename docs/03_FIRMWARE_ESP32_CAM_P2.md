# 03. ESP32-CAM FIRMWARE: SCENE PHOTO CAPTURE & HTTP UPLOAD (OPTIONAL P2)

_(Optional Phase 5 Enhancement - Strictly decoupled from core fire detection & suppression)_

---

## 1. Simplified UART Trigger & LAN HTTP Upload Flow

If implemented in Phase 5, `ESP32-CAM` provides visual scene snapshots during active alarms without adding complexity to `ESP32-DevKit`:

1. **3-Wire UART Connection (`115200 8N1`, shared `GND`):**
   - `ESP32-DevKit GPIO17 (TX2)` → `ESP32-CAM GPIO13 (RX)` (optional `GPIO4 TX` → `GPIO16 RX2`).
   - Avoid `GPIO12` on `ESP32-CAM` (boot flash strapping pin). If using MicroSD buffering, initialize `SD_MMC` in **1-bit mode** (`CLK=14`, `CMD=15`, `D0=2`).
2. **Fire-and-Forget ASCII Commands (`\n`-terminated):**
   - `ESP32-DevKit` sends `START\n` when entering `ALARM_FIRE` or `ALARM_GAS`, and `STOP\n` when leaving alarm back to `NORMAL`. No blocking ACK wait is required on DevKit.
3. **Capture & Direct LAN HTTP Upload on `ESP32-CAM`:**
   - While active after `START`, `ESP32-CAM` captures **1 VGA JPEG (`640×480`, `<= 200 KB`) every 2 seconds** (capped at **20 frames** per alarm burst) and uploads directly to Backend over internal LAN:
     - `POST http://<backend-lan-ip>:8080/device-api/zones/{zone_code}/images`
     - Headers: `Authorization: Bearer <device_token>`, `Content-Type: image/jpeg`
     - Body: Raw JPEG binary bytes.
   - Backend matches the `CAMERA`'s `zone_code` to the currently `OPEN` (or most recently opened within 2 minutes) `incidents` row for that zone, saves the file under `./data/images/<incident_id>/<seq>.jpg`, and inserts a row into `incident_media`.
4. **Power Supply Note:** Power `ESP32-CAM` from a dedicated `5V >= 2A` rail to prevent brown-out resets during WiFi transmission.
