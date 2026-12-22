#include <Arduino.h>
#include <DHT.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WiFiManager.h>
#include <esp_idf_version.h>
#include <esp_task_wdt.h>
#include <limits.h>
#include <math.h>
#include <stdint.h>
#include <time.h>
#include "secrets.h"

// ============== 1. CẤU HÌNH CHÂN GPIO (CHỈ DÙNG ADC1 CHO CẢM BIẾN) ==============
#define PIN_FLAME         34  // ADC1_CH6: Cảm biến lửa hồng ngoại (active-low)
#define PIN_GAS           32  // ADC1_CH4: Cảm biến khí gas MQ-6 (qua cầu phân áp <= 3.3V)
#define PIN_DHT           4   // 1-Wire Digital: Cảm biến nhiệt độ & độ ẩm DHT11 (chỉ giám sát môi trường)
#define DHTTYPE           DHT11

#define PIN_PUMP          26  // Điều khiển Relay máy bơm nước (active-HIGH)
#define PIN_BUZZER        27  // Điều khiển còi báo động
#define PIN_LED           25  // Đèn LED báo cảnh báo cháy/gas
#define PIN_SYS_LED       2   // Đèn LED xanh có sẵn trên bo ESP32 báo trạng thái hệ thống & mạng
#define PIN_WIFI_BTN      33  // Nút nhấn vật lý: giữ 5s (NORMAL) mở lại cổng cấu hình WiFi
#define PIN_ALARM_BTN     14  // Nút báo cháy khẩn cấp: giữ 5s để bật báo cháy+bơm / giữ 5s để tắt bơm+còi

#define FLAME_ACTIVE_LOW  1   // Đảo 4095 - raw để quy ước chung: số càng cao = càng nguy hiểm
#define PUMP_ON_LEVEL     HIGH
#define PUMP_OFF_LEVEL    LOW

// ============== 2. HẰNG SỐ AN TOÀN, MẠNG & THAM SỐ NGƯỠNG ==============
const char* const FW_VERSION          = "1.0.0";
const char* const WIFI_AP_NAME        = "FireDetector-Setup";
const char* const TOPIC_TELEMETRY     = "fire/" DEVICE_ID "/telemetry";
const char* const TOPIC_EVENT         = "fire/" DEVICE_ID "/event";
const char* const TOPIC_STATUS        = "fire/" DEVICE_ID "/status";
const char* const TOPIC_CMD           = "fire/" DEVICE_ID "/cmd";
const char* const TOPIC_CMD_ACK       = "fire/" DEVICE_ID "/cmd/ack";
const char* const TOPIC_CONFIG        = "fire/" DEVICE_ID "/config";
const char* const LWT_OFFLINE_PAYLOAD = "{\"v\":1,\"online\":false}";
const char* const NVS_NAMESPACE       = "fire_cfg";

const unsigned long SAMPLE_INTERVAL_MS  = 1000;   // Chu kỳ đọc cảm biến an toàn (lửa/gas) 1 giây
const unsigned long DHT_INTERVAL_MS     = 2000;   // Chu kỳ đọc DHT11 tối thiểu 2 giây (giám sát môi trường)
const unsigned long MQ_WARMUP_MS        = 60000;  // 60s làm nóng MQ-6 lúc mới cấp nguồn
const unsigned long BTN_DEBOUNCE_MS     = 50;     // Chống dội nút nhấn 50 ms
const unsigned long BTN_WIFI_HOLD_MS    = 5000;   // Giữ nút GPIO33 5s ở NORMAL -> mở AP cấu hình WiFi
const unsigned long BTN_ALARM_HOLD_MS   = 5000;   // Giữ nút GPIO14 5s -> bật báo cháy+bơm / tắt bơm+còi
const unsigned long WIFI_RETRY_MS       = 10000;  // Thử nối lại WiFi mỗi 10s (non-blocking)
const unsigned long MQTT_RECONNECT_MS   = 5000;   // Thử nối lại MQTT mỗi 5s (non-blocking)
const unsigned long STATUS_HEARTBEAT_MS = 30000;  // Gửi nhịp tim status mỗi 30s
const uint32_t      WDT_TIMEOUT_SEC     = 10;     // Watchdog phần cứng 10 giây
const uint16_t      WIFI_CONNECT_TO_SEC = 5;      // Timeout kết nối WiFi lúc boot (< WDT 10s)
const uint16_t      WIFI_PORTAL_TO_SEC  = 180;    // Tự đóng AP cấu hình sau 3 phút nếu không thao tác
const uint16_t      MQTT_KEEPALIVE_SEC  = 30;     // MQTT keepalive 30s
const uint16_t      MQTT_SOCK_TO_SEC    = 5;      // Socket/TLS timeout 5s (đủ cho mTLS RSA và vẫn < WDT 10s)
const int           WARN_CYCLES         = 3;      // 3 giây khói/gas vượt ngưỡng -> WARNING
const int           CLEAR_CYCLES        = 5;      // 5 giây dưới 90% ngưỡng -> an toàn trở lại

// Giá trị mặc định & khoảng kiểm tra an toàn cho cấu hình (đồng bộ qua retained MQTT fire/{id}/config & NVS)
const int DEFAULT_FLAME_THRESHOLD = 2500;
const int DEFAULT_GAS_THRESHOLD   = 2200;
const int DEFAULT_CONFIRM_CYCLES  = 5;
const int DEFAULT_MAX_PUMP_SEC    = 60;
const int DEFAULT_PUMP_HOLD_SEC   = 5;

const int MIN_FLAME_THRESHOLD = 500,  MAX_FLAME_THRESHOLD = 4000;
const int MIN_GAS_THRESHOLD   = 300,  MAX_GAS_THRESHOLD   = 4000;
const int MIN_CONFIRM_CYCLES  = 3,    MAX_CONFIRM_CYCLES  = 20;
const int MIN_MAX_PUMP_SEC    = 5,    MAX_MAX_PUMP_SEC    = 300;
const int MIN_PUMP_HOLD_SEC   = 0,    MAX_PUMP_HOLD_SEC   = 60;

int cfgFlameThreshold = DEFAULT_FLAME_THRESHOLD;
int cfgGasThreshold   = DEFAULT_GAS_THRESHOLD;
int cfgConfirmCycles  = DEFAULT_CONFIRM_CYCLES; // 5 giây liên tiếp -> ALARM_FIRE / ALARM_GAS
int cfgMaxPumpSec     = DEFAULT_MAX_PUMP_SEC;   // Bơm tự động chạy tối đa 60s liên tục thì tự ngắt bảo vệ
int cfgPumpHoldSec    = DEFAULT_PUMP_HOLD_SEC;  // Giữ bơm thêm 5s sau khi tắt lửa để dập tàn lửa

// ============== 3. BIẾN TRẠNG THÁI TOÀN CỤC ==============
enum SystemState { STATE_NORMAL = 0, STATE_WARNING, STATE_ALARM_GAS, STATE_ALARM_FIRE };
enum PumpMode    { PUMP_OFF = 0, PUMP_AUTO, PUMP_MANUAL };

DHT              dht(PIN_DHT, DHTTYPE);
Preferences      prefs;
WiFiManager      wm;
WiFiClientSecure secureClient;
PubSubClient     mqttClient(secureClient);

SystemState systemState = STATE_NORMAL;
PumpMode    pumpMode    = PUMP_OFF;

int   flameVal = 0, gasVal = 0;
int   flameBreach = 0, gasBreach = 0;
int   flameClear = CLEAR_CYCLES, gasClear = CLEAR_CYCLES;
float tempVal = 0.0f, humVal = 0.0f;
bool  dhtValid = false;

bool mqWarmup          = true;
bool alarmSilenced     = false;
bool manualFireAlarm   = false;
bool pumpLimitReached  = false;
bool manualPumpStopped = false;
bool postFireHolding   = false;
int  postFireHoldSec   = 0;
int  autoPumpRunSec    = 0;

unsigned long bootMs            = 0;
unsigned long lastSampleMs      = 0;
unsigned long lastDhtMs         = 0;
unsigned long lastTelemetryMs   = 0;
unsigned long lastStatusMs      = 0;
unsigned long lastWifiRetryMs   = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long manualPumpStartMs = 0;
unsigned long manualPumpDurMs   = 0;

bool          wifiConnected            = false;
bool          ntpRequested             = false;
bool          ntpSynced                = false;
bool          wifiBtnLastRaw           = true;
bool          wifiBtnStable            = true;
bool          wifiBtnLongPressHandled  = false;
unsigned long wifiBtnChangeMs          = 0;
unsigned long wifiBtnPressedMs         = 0;
bool          alarmBtnLastRaw          = true;
bool          alarmBtnStable           = true;
bool          alarmBtnLongPressHandled = false;
unsigned long alarmBtnChangeMs         = 0;
unsigned long alarmBtnPressedMs        = 0;

// ============== 4. HÀM TIỆN ÍCH, WIFIMANAGER & PUBLISH MQTT ==============
const char* stateToStr(SystemState s) {
  switch (s) {
    case STATE_WARNING:    return "WARNING";
    case STATE_ALARM_GAS:  return "ALARM_GAS";
    case STATE_ALARM_FIRE: return "ALARM_FIRE";
    default:               return "NORMAL";
  }
}

bool isPumpOn()  { return (pumpMode == PUMP_AUTO || pumpMode == PUMP_MANUAL); }
bool isAlarmOn() { return (systemState == STATE_ALARM_FIRE || systemState == STATE_ALARM_GAS) && !alarmSilenced; }

void sendTelemetry(unsigned long now) {
  lastTelemetryMs = now;
  char tempStr[16];
  char humStr[16];
  if (dhtValid) {
    snprintf(tempStr, sizeof(tempStr), "%.1f", tempVal);
    snprintf(humStr, sizeof(humStr), "%.1f", humVal);
  } else {
    strcpy(tempStr, "null");
    strcpy(humStr, "null");
  }

  char buf[320];
  snprintf(buf, sizeof(buf),
           "{\"v\":1,\"flame\":%d,\"gas\":%d,\"temperature\":%s,\"humidity\":%s,\"system_state\":\"%s\","
           "\"pump_on\":%s,\"alarm_on\":%s,\"mq_warmup\":%s,\"pump_limit\":%s,\"manual_alarm\":%s}",
           flameVal, gasVal, tempStr, humStr, stateToStr(systemState),
           isPumpOn() ? "true" : "false", isAlarmOn() ? "true" : "false",
           mqWarmup ? "true" : "false", pumpLimitReached ? "true" : "false",
           manualFireAlarm ? "true" : "false");

  if (mqttClient.connected()) {
    mqttClient.publish(TOPIC_TELEMETRY, buf, false);
  }
  Serial.print("[TELEMETRY] ");
  Serial.println(buf);
}

void sendEvent(const char* triggerSource = "SENSOR") {
  char buf[256];
  snprintf(buf, sizeof(buf),
           "{\"v\":1,\"system_state\":\"%s\",\"flame\":%d,\"gas\":%d,\"pump_on\":%s,\"trigger_source\":\"%s\"}",
           stateToStr(systemState), flameVal, gasVal, isPumpOn() ? "true" : "false", triggerSource);

  if (mqttClient.connected()) {
    mqttClient.publish(TOPIC_EVENT, buf, false);
  }
  Serial.print("[EVENT] ");
  Serial.println(buf);
}

void sendStatusHeartbeat(unsigned long now) {
  lastStatusMs = now;
  char buf[128];
  snprintf(buf, sizeof(buf),
           "{\"v\":1,\"online\":true,\"fw\":\"%s\",\"rssi\":%d}",
           FW_VERSION, (int)WiFi.RSSI());

  if (mqttClient.connected()) {
    mqttClient.publish(TOPIC_STATUS, buf, true); // Retained = true
  }
  Serial.print("[STATUS] ");
  Serial.println(buf);
}

void sendCmdAck(int64_t commandId, const char* rejectReason) {
  char buf[224];
  if (rejectReason == nullptr) {
    snprintf(buf, sizeof(buf),
             "{\"v\":1,\"command_id\":%lld,\"result\":\"EXECUTED\",\"reject_reason\":null,"
             "\"pump_on\":%s,\"alarm_on\":%s}",
             (long long)commandId,
             isPumpOn() ? "true" : "false",
             isAlarmOn() ? "true" : "false");
  } else {
    snprintf(buf, sizeof(buf),
             "{\"v\":1,\"command_id\":%lld,\"result\":\"REJECTED\",\"reject_reason\":\"%s\","
             "\"pump_on\":%s,\"alarm_on\":%s}",
             (long long)commandId, rejectReason,
             isPumpOn() ? "true" : "false",
             isAlarmOn() ? "true" : "false");
  }

  if (mqttClient.connected()) {
    mqttClient.publish(TOPIC_CMD_ACK, buf, false);
  }
  Serial.print("[CMD_ACK] ");
  Serial.println(buf);
}

void openWifiConfigPortal() {
  if (wm.getConfigPortalActive()) return;
  Serial.print("[WIFI] Mo cong cau hinh AP (non-blocking): ");
  Serial.println(WIFI_AP_NAME);
  wm.startConfigPortal(WIFI_AP_NAME);
}

// Duy trì WiFiManager, WiFi STA & MQTT hoàn toàn non-blocking (không chặn vòng an toàn 1s)
void maintainNetwork(unsigned long now) {
  wm.process();

  // Khi cổng cấu hình AP đang mở, nhường WiFi cho người dùng cấu hình (vòng báo cháy vẫn chạy bình thường)
  if (wm.getConfigPortalActive()) {
    return;
  }

  if (WiFi.status() != WL_CONNECTED) {
    if (wifiConnected) {
      wifiConnected = false;
      Serial.println("[WIFI] Mat ket noi WiFi (vong an toan cuc bo van hoat dong)");
    }
    if (now - lastWifiRetryMs >= WIFI_RETRY_MS) {
      lastWifiRetryMs = now;
      WiFi.reconnect();
    }
    return;
  }

  if (!wifiConnected) {
    wifiConnected = true;
    Serial.print("[WIFI] Da ket noi! IP: ");
    Serial.println(WiFi.localIP().toString().c_str());
  }

  // BẮT BUỘC: đồng bộ thời gian NTP (non-blocking) trước khi bắt tay TLS để kiểm tra hạn chứng thư
  if (!ntpSynced) {
    if (!ntpRequested) {
      ntpRequested = true;
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      Serial.println("[NTP] Dang dong bo thoi gian (non-blocking) truoc khi ket noi MQTTS...");
    }
    if (time(nullptr) < 1700000000L) {
      return;
    }
    ntpSynced = true;
    Serial.println("[NTP] Da dong bo thoi gian -> San sang ket noi MQTTS (mTLS)");
  }

  if (!mqttClient.connected()) {
    if (lastMqttAttemptMs == 0 || (now - lastMqttAttemptMs) >= MQTT_RECONNECT_MS) {
      lastMqttAttemptMs = now;
      esp_task_wdt_reset();

      // Xác thực 2 chiều mTLS (use_identity_as_username = true trên cổng 8883 -> không cần gửi mật khẩu tĩnh)
      bool ok = mqttClient.connect(
        DEVICE_ID,
        nullptr,
        nullptr,
        TOPIC_STATUS,
        1,
        true,
        LWT_OFFLINE_PAYLOAD,
        true
      );

      if (ok) {
        const bool subCmd = mqttClient.subscribe(TOPIC_CMD, 1);
        const bool subCfg = mqttClient.subscribe(TOPIC_CONFIG, 1);
        if (!subCmd || !subCfg) {
          Serial.println("[MQTT] Subscribe cmd/config that bai -> Ngat ket noi de thu lai");
          mqttClient.disconnect();
          return;
        }
        Serial.println("[MQTT] Da ket noi Mosquitto broker & subscribe cmd/config");
        sendStatusHeartbeat(now);
        sendTelemetry(now);
      } else {
        Serial.print("[MQTT] Ket noi that bai, state=");
        Serial.println(mqttClient.state());
      }
    }
    return;
  }

  mqttClient.loop();
  if ((now - lastStatusMs) >= STATUS_HEARTBEAT_MS) {
    sendStatusHeartbeat(now);
  }
}

// ============== 5. HÀM ĐỌC CẢM BIẾN & CẬP NHẬT TRẠNG THÁI AN TOÀN ==============
int readSensorAvg(uint8_t pin, bool invertActiveLow) {
  long sum = 0;
  for (int i = 0; i < 5; i++) {
    int raw = analogRead(pin);
    if (raw < 0) raw = 0;
    if (raw > 4095) raw = 4095;
    sum += invertActiveLow ? (4095 - raw) : raw;
  }
  return (int)(sum / 5);
}

void updateCounter(int val, int threshold, bool bypassBreach, int &breach, int &clearCnt) {
  breach   = (!bypassBreach && val >= threshold) ? (breach + 1) : 0;
  clearCnt = (val * 10 < threshold * 9) ? (clearCnt + 1) : 0;
}

void enterFireAlarm() {
  systemState       = STATE_ALARM_FIRE;
  alarmSilenced     = false;
  pumpLimitReached  = false;
  manualPumpStopped = false;
  postFireHolding   = false;
  postFireHoldSec   = 0;
  autoPumpRunSec    = 0;
}

void checkSensorsAndSafety(unsigned long now) {
  const SystemState prevState = systemState;
  const bool prevPump  = isPumpOn();
  const bool prevAlarm = isAlarmOn();

  // 1. Đọc trung bình 5 mẫu trên 2 kênh an toàn ADC1 (Lửa & Gas)
  flameVal = readSensorAvg(PIN_FLAME, FLAME_ACTIVE_LOW != 0);
  gasVal   = readSensorAvg(PIN_GAS,   false);
  mqWarmup = ((now - bootMs) < MQ_WARMUP_MS);

  // Đọc DHT11 mỗi 2 giây (chỉ bổ trợ giám sát môi trường, không dùng kích hoạt báo động)
  if (lastDhtMs == 0 || (now - lastDhtMs) >= DHT_INTERVAL_MS) {
    lastDhtMs = now;
    const float t = dht.readTemperature();
    const float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) {
      tempVal  = t;
      humVal   = h;
      dhtValid = true;
    } else {
      dhtValid = false;
    }
  }

  // 2. Cập nhật bộ đếm vượt ngưỡng & hồi phục (< 90% ngưỡng)
  updateCounter(flameVal, cfgFlameThreshold, false,    flameBreach, flameClear);
  updateCounter(gasVal,   cfgGasThreshold,   mqWarmup, gasBreach,   gasClear);

  const bool flameConfirmed = (flameBreach >= cfgConfirmCycles);
  const bool gasConfirmed   = (!mqWarmup && gasBreach >= cfgConfirmCycles);
  const bool earlyWarn      = (!mqWarmup && gasBreach >= WARN_CYCLES);
  const bool flameSafe      = (flameClear >= CLEAR_CYCLES);
  const bool allSafe        = flameSafe && (mqWarmup || gasClear >= CLEAR_CYCLES);

  // 3. Máy trạng thái phát hiện cháy 4 trạng thái (NORMAL / WARNING / ALARM_GAS / ALARM_FIRE)
  switch (systemState) {
    case STATE_NORMAL:
      if (flameConfirmed)    enterFireAlarm();
      else if (gasConfirmed) { systemState = STATE_ALARM_GAS; alarmSilenced = false; }
      else if (earlyWarn)    { systemState = STATE_WARNING; }
      break;

    case STATE_WARNING:
      if (flameConfirmed)    enterFireAlarm();
      else if (gasConfirmed) { systemState = STATE_ALARM_GAS; alarmSilenced = false; }
      else if (allSafe)      { systemState = STATE_NORMAL; }
      break;

    case STATE_ALARM_GAS:
      if (flameConfirmed) enterFireAlarm();
      else if (allSafe)   { systemState = STATE_NORMAL; alarmSilenced = false; }
      break;

    case STATE_ALARM_FIRE:
      // Báo cháy thủ công (nút GPIO14) luôn giữ chốt cho đến khi nhấn giữ lại 5s hoặc reset MCU
      if (manualFireAlarm) {
        postFireHolding = false;
        postFireHoldSec = 0;
        break;
      }
      if (!flameSafe) {
        postFireHolding = false;
        postFireHoldSec = 0;
      } else {
        if (!postFireHolding) { postFireHolding = true; postFireHoldSec = 0; }
        else                  { postFireHoldSec++; }

        if (postFireHoldSec >= cfgPumpHoldSec) {
          postFireHolding = false;
          postFireHoldSec = 0;
          pumpLimitReached  = false;
          manualPumpStopped = false;
          if (!mqWarmup && gasVal >= cfgGasThreshold) {
            systemState = STATE_ALARM_GAS;
          } else {
            systemState   = allSafe ? STATE_NORMAL : STATE_WARNING;
            alarmSilenced = false;
          }
        }
      }
      break;
  }

  // 4. Điều khiển máy bơm 3 chế độ (PUMP_OFF / PUMP_AUTO / PUMP_MANUAL)
  if (systemState == STATE_ALARM_GAS) {
    pumpMode = PUMP_OFF; // Khóa cứng bơm nước khi rò rỉ gas!
  } else if (systemState == STATE_ALARM_FIRE) {
    if (pumpLimitReached || manualPumpStopped) {
      pumpMode = PUMP_OFF;
    } else if (pumpMode == PUMP_AUTO) {
      if (++autoPumpRunSec >= cfgMaxPumpSec) {
        pumpLimitReached = true;
        pumpMode         = PUMP_OFF;
      }
    } else {
      pumpMode       = PUMP_AUTO;
      autoPumpRunSec = 0;
    }
  } else if (pumpMode == PUMP_AUTO) {
    pumpMode = PUMP_OFF;
  }

  // 5. Gửi bản tin Event khi đổi trạng thái & gửi Telemetry định kỳ (5s NORMAL / 1s khi có sự cố)
  if (systemState != prevState) {
    sendEvent("SENSOR");
    sendTelemetry(now);
  } else if (isPumpOn() != prevPump || isAlarmOn() != prevAlarm ||
             lastTelemetryMs == 0 || (now - lastTelemetryMs) >= (systemState == STATE_NORMAL ? 5000UL : 1000UL)) {
    sendTelemetry(now);
  }
}

// ============== 6. CẬP NHẬT ĐẦU RA GPIO, LỆNH TỪ XA & NÚT NHẤN ==============
// Tính trạng thái đèn LED hệ thống & mạng (GPIO2) theo thứ tự ưu tiên (non-blocking)
bool computeSystemLedState(unsigned long now) {
  // 1. Đang mở AP cấu hình WiFi (FireDetector-Setup): nháy kép (2 nháy 100ms mỗi 1.5s)
  if (wm.getConfigPortalActive()) {
    const unsigned long phase = now % 1500UL;
    return (phase < 100UL) || (phase >= 220UL && phase < 320UL);
  }
  // 2. Đang làm nóng cảm biến khí MQ-6 (60s đầu): nháy đều chậm (0.5s sáng / 0.5s tắt)
  if (mqWarmup) {
    return ((now / 500UL) % 2UL) == 0;
  }
  // 3. Đã kết nối WiFi + NTP + MQTTS và hết warmup: sáng liên tục (Online)
  if (WiFi.status() == WL_CONNECTED && ntpSynced && mqttClient.connected()) {
    return true;
  }
  // 4. Mất kết nối WiFi hoặc MQTTS (Offline): chớp ngắn 100ms mỗi 1.5s
  return (now % 1500UL) < 100UL;
}

void updateOutputs(unsigned long now) {
  // Tự ngắt bơm tay chính xác bằng millis() kể cả khi mất WiFi
  if (pumpMode == PUMP_MANUAL && (now - manualPumpStartMs) >= manualPumpDurMs) {
    pumpMode = PUMP_OFF;
    sendTelemetry(now);
  }

  digitalWrite(PIN_PUMP,   isPumpOn()  ? PUMP_ON_LEVEL : PUMP_OFF_LEVEL);
  digitalWrite(PIN_BUZZER, isAlarmOn() ? HIGH : LOW);

  bool ledOn = false;
  if (!alarmBtnStable && !alarmBtnLongPressHandled) {
    // Phản hồi trực quan trong lúc đang ấn giữ nút báo cháy khẩn cấp GPIO14 (0–5s)
    ledOn = ((now / 62UL) % 2UL) == 0; // Nháy nhanh ~8 Hz
  } else if (systemState == STATE_ALARM_FIRE) {
    ledOn = true;
  } else if (systemState == STATE_ALARM_GAS) {
    ledOn = ((now / 125UL) % 2UL) == 0; // Nháy nhanh 4 Hz
  } else if (systemState == STATE_WARNING) {
    ledOn = ((now / 500UL) % 2UL) == 0; // Nháy chậm 1 Hz
  }
  digitalWrite(PIN_LED, ledOn ? HIGH : LOW);
  digitalWrite(PIN_SYS_LED, computeSystemLedState(now) ? HIGH : LOW);
}

const char* executeRemoteCommand(const char* cmdType, int durationSec, unsigned long now) {
  const bool prevPump  = isPumpOn();
  const bool prevAlarm = isAlarmOn();
  const char* rejectReason = nullptr;

  if (strcmp(cmdType, "PUMP_ON") == 0) {
    if (durationSec < 1 || durationSec > 60)       rejectReason = "INVALID";
    else if (systemState == STATE_ALARM_GAS)       rejectReason = "GAS_HAZARD";
    else if (pumpLimitReached)                     rejectReason = "PUMP_LIMIT";
    else if (systemState == STATE_ALARM_FIRE) {
      if (autoPumpRunSec >= cfgMaxPumpSec) {
        pumpLimitReached = true;
        rejectReason     = "PUMP_LIMIT";
      } else {
        manualPumpStopped = false;
        pumpMode          = PUMP_AUTO;
      }
    } else {
      pumpMode          = PUMP_MANUAL;
      manualPumpStartMs = now;
      manualPumpDurMs   = (unsigned long)durationSec * 1000UL;
    }
  } else if (strcmp(cmdType, "PUMP_OFF") == 0) {
    if (systemState == STATE_ALARM_FIRE) manualPumpStopped = true;
    pumpMode = PUMP_OFF;
  } else if (strcmp(cmdType, "SILENCE_ALARM") == 0) {
    if (systemState != STATE_ALARM_FIRE && systemState != STATE_ALARM_GAS) rejectReason = "NOT_IN_ALARM";
    else alarmSilenced = true;
  } else {
    rejectReason = "INVALID";
  }

  updateOutputs(now);
  if (isPumpOn() != prevPump || isAlarmOn() != prevAlarm) sendTelemetry(now);
  return rejectReason; // nullptr = EXECUTED
}

// ============== 6B. LƯU TRỮ NVS (PREFERENCES), PARSER JSON & MQTT CALLBACK ==============
bool isInRange(int val, int minVal, int maxVal) {
  return val >= minVal && val <= maxVal;
}

bool isValidConfig(int flame, int gas, int confirm, int maxPump, int pumpHold) {
  return isInRange(flame,   MIN_FLAME_THRESHOLD, MAX_FLAME_THRESHOLD) &&
         isInRange(gas,     MIN_GAS_THRESHOLD,   MAX_GAS_THRESHOLD) &&
         isInRange(confirm, MIN_CONFIRM_CYCLES,  MAX_CONFIRM_CYCLES) &&
         isInRange(maxPump, MIN_MAX_PUMP_SEC,    MAX_MAX_PUMP_SEC) &&
         isInRange(pumpHold, MIN_PUMP_HOLD_SEC,  MAX_PUMP_HOLD_SEC);
}

void loadConfigFromNvs() {
  // Luôn khởi tạo từ mặc định an toàn (KHÔNG BAO GIỜ khôi phục trạng thái pump_on từ NVS)
  cfgFlameThreshold = DEFAULT_FLAME_THRESHOLD;
  cfgGasThreshold   = DEFAULT_GAS_THRESHOLD;
  cfgConfirmCycles  = DEFAULT_CONFIRM_CYCLES;
  cfgMaxPumpSec     = DEFAULT_MAX_PUMP_SEC;
  cfgPumpHoldSec    = DEFAULT_PUMP_HOLD_SEC;

  if (!prefs.begin(NVS_NAMESPACE, true)) {
    Serial.println("[CFG] Chua co cau hinh NVS -> Dung gia tri mac dinh");
    return;
  }

  const int flame   = prefs.getInt("flame_thr", DEFAULT_FLAME_THRESHOLD);
  const int gas     = prefs.getInt("gas_thr",   DEFAULT_GAS_THRESHOLD);
  const int confirm = prefs.getInt("confirm_n", DEFAULT_CONFIRM_CYCLES);
  const int maxPump = prefs.getInt("max_pump",  DEFAULT_MAX_PUMP_SEC);
  const int hold    = prefs.getInt("pump_hold", DEFAULT_PUMP_HOLD_SEC);
  prefs.end();

  if (isInRange(flame,   MIN_FLAME_THRESHOLD, MAX_FLAME_THRESHOLD)) cfgFlameThreshold = flame;
  if (isInRange(gas,     MIN_GAS_THRESHOLD,   MAX_GAS_THRESHOLD))   cfgGasThreshold   = gas;
  if (isInRange(confirm, MIN_CONFIRM_CYCLES,  MAX_CONFIRM_CYCLES))  cfgConfirmCycles  = confirm;
  if (isInRange(maxPump, MIN_MAX_PUMP_SEC,    MAX_MAX_PUMP_SEC))    cfgMaxPumpSec     = maxPump;
  if (isInRange(hold,    MIN_PUMP_HOLD_SEC,   MAX_PUMP_HOLD_SEC))   cfgPumpHoldSec    = hold;

  char logBuf[192];
  snprintf(logBuf, sizeof(logBuf),
           "[CFG] Nap tu NVS: flame=%d gas=%d confirm=%d maxPump=%d hold=%d",
           cfgFlameThreshold, cfgGasThreshold,
           cfgConfirmCycles, cfgMaxPumpSec, cfgPumpHoldSec);
  Serial.println(logBuf);
}

bool saveConfigToNvs() {
  if (!prefs.begin(NVS_NAMESPACE, false)) {
    Serial.println("[CFG] Loi mo NVS de luu cau hinh");
    return false;
  }
  prefs.putInt("flame_thr", cfgFlameThreshold);
  prefs.putInt("gas_thr",   cfgGasThreshold);
  prefs.putInt("confirm_n", cfgConfirmCycles);
  prefs.putInt("max_pump",  cfgMaxPumpSec);
  prefs.putInt("pump_hold", cfgPumpHoldSec);
  prefs.end();
  return true;
}

void skipWs(const char*& p) {
  while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++;
}

bool isJsonDelimiter(char c) {
  return c == '\0' || c == ',' || c == '}' || c == ']' ||
         c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

bool isHexDigit(char c) {
  return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

// Parse chuỗi JSON nghiêm ngặt; nếu trả về false thì con trỏ p giữ nguyên vị trí ban đầu
bool parseJsonString(const char*& p, char* out, size_t outSize) {
  if (out != nullptr && outSize == 0) return false;
  const char* cur = p;
  if (*cur != '"') return false;
  cur++;

  size_t len = 0;
  while (*cur != '\0' && *cur != '"') {
    if ((unsigned char)*cur < 0x20) return false;
    char ch = *cur++;
    if (ch == '\\') {
      const char esc = *cur++;
      switch (esc) {
        case '"':  ch = '"';  break;
        case '\\': ch = '\\'; break;
        case '/':  ch = '/';  break;
        case 'b':  ch = '\b'; break;
        case 'f':  ch = '\f'; break;
        case 'n':  ch = '\n'; break;
        case 'r':  ch = '\r'; break;
        case 't':  ch = '\t'; break;
        case 'u':
          for (int i = 0; i < 4; i++) {
            if (!isHexDigit(cur[i])) return false;
          }
          cur += 4;
          if (out != nullptr) return false;
          continue;
        default:
          return false;
      }
    }
    if (out != nullptr) {
      if (len + 1 >= outSize) return false;
      out[len++] = ch;
    }
  }

  if (*cur != '"') return false;
  cur++;
  if (out != nullptr) out[len] = '\0';
  p = cur;
  return true;
}

// Parse số nguyên 64-bit nghiêm ngặt (từ chối số thực, số mũ, tràn số); thất bại không dịch p
bool parseJsonStrictInt64(const char*& p, int64_t& out) {
  const char* cur = p;
  bool neg = false;
  if (*cur == '-') {
    neg = true;
    cur++;
  }
  if (*cur < '0' || *cur > '9') return false;
  if (*cur == '0' && cur[1] >= '0' && cur[1] <= '9') return false;

  const uint64_t limit = neg ? ((uint64_t)INT64_MAX + 1ULL) : (uint64_t)INT64_MAX;
  uint64_t acc = 0;
  while (*cur >= '0' && *cur <= '9') {
    const uint64_t d = (uint64_t)(*cur - '0');
    if (acc > (limit - d) / 10ULL) return false;
    acc = acc * 10ULL + d;
    cur++;
  }
  if (!isJsonDelimiter(*cur)) return false;

  out = neg
    ? (acc == ((uint64_t)INT64_MAX + 1ULL) ? INT64_MIN : -(int64_t)acc)
    : (int64_t)acc;
  p = cur;
  return true;
}

bool skipJsonNumber(const char*& p) {
  const char* cur = p;
  if (*cur == '-') cur++;
  if (*cur < '0' || *cur > '9') return false;
  if (*cur == '0') {
    cur++;
    if (*cur >= '0' && *cur <= '9') return false;
  } else {
    while (*cur >= '0' && *cur <= '9') cur++;
  }
  if (*cur == '.') {
    cur++;
    if (*cur < '0' || *cur > '9') return false;
    while (*cur >= '0' && *cur <= '9') cur++;
  }
  if (*cur == 'e' || *cur == 'E') {
    cur++;
    if (*cur == '+' || *cur == '-') cur++;
    if (*cur < '0' || *cur > '9') return false;
    while (*cur >= '0' && *cur <= '9') cur++;
  }
  if (!isJsonDelimiter(*cur)) return false;
  p = cur;
  return true;
}

bool skipJsonValue(const char*& p, int depth) {
  if (depth > 8) return false;
  skipWs(p);
  if (*p == '"') return parseJsonString(p, nullptr, 0);
  if (*p == '{') {
    p++;
    skipWs(p);
    if (*p == '}') { p++; return true; }
    while (true) {
      if (!parseJsonString(p, nullptr, 0)) return false;
      skipWs(p);
      if (*p != ':') return false;
      p++;
      if (!skipJsonValue(p, depth + 1)) return false;
      skipWs(p);
      if (*p == ',') { p++; skipWs(p); continue; }
      if (*p == '}') { p++; return true; }
      return false;
    }
  }
  if (*p == '[') {
    p++;
    skipWs(p);
    if (*p == ']') { p++; return true; }
    while (true) {
      if (!skipJsonValue(p, depth + 1)) return false;
      skipWs(p);
      if (*p == ',') { p++; continue; }
      if (*p == ']') { p++; return true; }
      return false;
    }
  }
  if (strncmp(p, "true", 4) == 0 && isJsonDelimiter(p[4]))  { p += 4; return true; }
  if (strncmp(p, "false", 5) == 0 && isJsonDelimiter(p[5])) { p += 5; return true; }
  if (strncmp(p, "null", 4) == 0 && isJsonDelimiter(p[4]))  { p += 4; return true; }
  if (*p == '-' || (*p >= '0' && *p <= '9')) return skipJsonNumber(p);
  return false;
}

bool parseJsonObject(const char* raw, bool (*onField)(const char* key, const char*& p, void* ctx), void* ctx) {
  if (raw == nullptr) return false;
  const char* p = raw;
  skipWs(p);
  if (*p != '{') return false;
  p++;
  skipWs(p);
  if (*p == '}') {
    p++;
    skipWs(p);
    return (*p == '\0');
  }
  while (true) {
    char key[64];
    if (!parseJsonString(p, key, sizeof(key))) return false;
    skipWs(p);
    if (*p != ':') return false;
    p++;
    skipWs(p);
    if (!onField(key, p, ctx)) return false;
    skipWs(p);
    if (*p == ',') { p++; skipWs(p); continue; }
    if (*p == '}') { p++; break; }
    return false;
  }
  skipWs(p);
  return (*p == '\0');
}

struct ParsedCommand {
  bool    vPresent    = false;
  bool    vValid      = false;
  bool    idPresent   = false;
  bool    idValid     = false;
  int64_t commandId   = 0;
  bool    typePresent = false;
  bool    typeValid   = false;
  char    commandType[32] = {0};
  bool    durPresent  = false;
  bool    durValid    = false;
  int64_t durationVal = 0;
};

bool onCommandField(const char* key, const char*& p, void* ctx) {
  ParsedCommand* c = (ParsedCommand*)ctx;
  int64_t val = 0;
  if (strcmp(key, "v") == 0) {
    c->vPresent = true;
    if (parseJsonStrictInt64(p, val)) { c->vValid = (val == 1); return true; }
    c->vValid = false;
    return skipJsonValue(p, 0);
  }
  if (strcmp(key, "command_id") == 0) {
    c->idPresent = true;
    if (parseJsonStrictInt64(p, val)) { c->idValid = (val >= 1); c->commandId = val; return true; }
    c->idValid = false;
    return skipJsonValue(p, 0);
  }
  if (strcmp(key, "command_type") == 0) {
    c->typePresent = true;
    if (parseJsonString(p, c->commandType, sizeof(c->commandType))) { c->typeValid = true; return true; }
    c->typeValid = false;
    return skipJsonValue(p, 0);
  }
  if (strcmp(key, "duration_sec") == 0) {
    c->durPresent = true;
    if (parseJsonStrictInt64(p, val)) { c->durValid = true; c->durationVal = val; return true; }
    c->durValid = false;
    return skipJsonValue(p, 0);
  }
  return skipJsonValue(p, 0);
}

void handleCommandMessage(const char* payload, unsigned long now) {
  ParsedCommand cmd;
  if (!parseJsonObject(payload, onCommandField, &cmd)) {
    Serial.println("[CMD] Bo qua ban tin JSON khong hop le");
    return;
  }
  if (!cmd.vPresent || !cmd.vValid || !cmd.idPresent || !cmd.idValid) {
    Serial.println("[CMD] Bo qua lenh thieu v=1 hoac command_id hop le");
    return;
  }
  if (!cmd.typePresent || !cmd.typeValid) {
    sendCmdAck(cmd.commandId, "INVALID");
    return;
  }

  int durationArg = 0;
  if (strcmp(cmd.commandType, "PUMP_ON") == 0) {
    if (!cmd.durPresent || !cmd.durValid || cmd.durationVal < 1 || cmd.durationVal > 60) {
      sendCmdAck(cmd.commandId, "INVALID");
      return;
    }
    durationArg = (int)cmd.durationVal;
  }

  const char* rejectReason = executeRemoteCommand(cmd.commandType, durationArg, now);
  sendCmdAck(cmd.commandId, rejectReason);
}

struct ParsedConfig {
  bool typeError  = false;
  bool hasV       = false; int v       = 0;
  bool hasFlame   = false; int flame   = 0;
  bool hasGas     = false; int gas     = 0;
  bool hasConfirm = false; int confirm = 0;
  bool hasMaxPump = false; int maxPump = 0;
  bool hasHold    = false; int hold    = 0;
};

bool parseConfigIntField(const char*& p, bool& present, int& outVal, bool& typeError) {
  int64_t val = 0;
  present = true;
  if (parseJsonStrictInt64(p, val) && val >= INT_MIN && val <= INT_MAX) {
    outVal = (int)val;
    return true;
  }
  typeError = true;
  return skipJsonValue(p, 0);
}

bool onConfigField(const char* key, const char*& p, void* ctx) {
  ParsedConfig* c = (ParsedConfig*)ctx;
  if (strcmp(key, "v") == 0)                     return parseConfigIntField(p, c->hasV,       c->v,       c->typeError);
  if (strcmp(key, "flame_trigger_level") == 0)   return parseConfigIntField(p, c->hasFlame,   c->flame,   c->typeError);
  if (strcmp(key, "gas_threshold") == 0)         return parseConfigIntField(p, c->hasGas,     c->gas,     c->typeError);
  if (strcmp(key, "confirm_cycles_n") == 0)      return parseConfigIntField(p, c->hasConfirm, c->confirm, c->typeError);
  if (strcmp(key, "max_pump_duration_sec") == 0) return parseConfigIntField(p, c->hasMaxPump, c->maxPump, c->typeError);
  if (strcmp(key, "pump_hold_sec") == 0)         return parseConfigIntField(p, c->hasHold,    c->hold,    c->typeError);
  return skipJsonValue(p, 0);
}

void handleConfigMessage(const char* payload) {
  ParsedConfig cfg;
  if (!parseJsonObject(payload, onConfigField, &cfg) ||
      cfg.typeError || !cfg.hasV || cfg.v != 1 ||
      !cfg.hasFlame || !cfg.hasGas ||
      !cfg.hasConfirm || !cfg.hasMaxPump || !cfg.hasHold ||
      !isValidConfig(cfg.flame, cfg.gas, cfg.confirm, cfg.maxPump, cfg.hold)) {
    Serial.println("[CFG] Bo qua cau hinh MQTT khong hop le hoac ngoai nguong an toan");
    return;
  }

  const bool changed =
    cfg.flame   != cfgFlameThreshold ||
    cfg.gas     != cfgGasThreshold ||
    cfg.confirm != cfgConfirmCycles ||
    cfg.maxPump != cfgMaxPumpSec ||
    cfg.hold    != cfgPumpHoldSec;

  if (!changed) {
    Serial.println("[CFG] Cau hinh MQTT khop NVS hien tai (bo qua ghi flash)");
    return;
  }

  cfgFlameThreshold = cfg.flame;
  cfgGasThreshold   = cfg.gas;
  cfgConfirmCycles  = cfg.confirm;
  cfgMaxPumpSec     = cfg.maxPump;
  cfgPumpHoldSec    = cfg.hold;

  const bool saved = saveConfigToNvs();
  char logBuf[224];
  snprintf(logBuf, sizeof(logBuf),
           "[CFG] Cap nhat%s: flame=%d gas=%d confirm=%d maxPump=%d hold=%d",
           saved ? " & luu NVS" : " (RAM only)",
           cfgFlameThreshold, cfgGasThreshold,
           cfgConfirmCycles, cfgMaxPumpSec, cfgPumpHoldSec);
  Serial.println(logBuf);
}

void onMqttMessage(char* topic, uint8_t* payload, unsigned int length) {
  if (topic == nullptr || (payload == nullptr && length > 0)) return;

  // Sao chép ngay topic & payload ra buffer cục bộ trước khi gọi mqttClient.publish() bên trong handler
  char topicBuf[128];
  const size_t topicLen = strlen(topic);
  if (topicLen >= sizeof(topicBuf)) return;
  memcpy(topicBuf, topic, topicLen + 1);

  char payloadBuf[512];
  if (length >= sizeof(payloadBuf)) {
    Serial.println("[MQTT] Bo qua payload vuot qua kich thuoc buffer");
    return;
  }
  if (length > 0) {
    memcpy(payloadBuf, payload, length);
    if (memchr(payloadBuf, '\0', length) != nullptr) {
      Serial.println("[MQTT] Bo qua payload chua byte NULL");
      return;
    }
  }
  payloadBuf[length] = '\0';

  if (strcmp(topicBuf, TOPIC_CMD) == 0) {
    handleCommandMessage(payloadBuf, millis());
  } else if (strcmp(topicBuf, TOPIC_CONFIG) == 0) {
    handleConfigMessage(payloadBuf);
  }
}

void handleAlarmButtonHold(unsigned long now) {
  if (systemState == STATE_NORMAL || systemState == STATE_WARNING) {
    manualFireAlarm = true;
    enterFireAlarm();
    pumpMode = PUMP_AUTO;
    Serial.println("[BTN] Giu nut khan cap GPIO14 (5s) -> BAT bao chay & bom thu cong");
    updateOutputs(now);
    sendEvent("MANUAL_BUTTON");
    sendTelemetry(now);
    return;
  }

  if (systemState == STATE_ALARM_FIRE && manualFireAlarm) {
    manualFireAlarm = false;
    const bool noRealFlame = (flameVal * 10 < cfgFlameThreshold * 9);
    if (noRealFlame) {
      postFireHolding   = false;
      postFireHoldSec   = 0;
      pumpLimitReached  = false;
      manualPumpStopped = false;
      pumpMode          = PUMP_OFF;
      if (!mqWarmup && gasVal >= cfgGasThreshold) {
        systemState   = STATE_ALARM_GAS;
        alarmSilenced = true;
      } else {
        systemState   = (mqWarmup || gasVal * 10 < cfgGasThreshold * 9) ? STATE_NORMAL : STATE_WARNING;
        alarmSilenced = false;
      }
      Serial.println("[BTN] Giu nut khan cap GPIO14 (5s) -> TAT bao chay thu cong, bom & coi");
      updateOutputs(now);
      sendEvent("MANUAL_BUTTON");
      sendTelemetry(now);
    } else {
      alarmSilenced     = true;
      manualPumpStopped = true;
      pumpMode          = PUMP_OFF;
      Serial.println("[BTN] Giu nut GPIO14 (5s) -> Tat bom & coi (giu ALARM_FIRE vi van con lua that)");
      updateOutputs(now);
      sendTelemetry(now);
    }
    return;
  }

  if (systemState == STATE_ALARM_FIRE) {
    alarmSilenced     = true;
    manualPumpStopped = true;
    pumpMode          = PUMP_OFF;
    Serial.println("[BTN] Giu nut GPIO14 (5s) -> Tat dong thoi bom & coi bao chay");
    updateOutputs(now);
    sendTelemetry(now);
    return;
  }

  // STATE_ALARM_GAS: tắt còi báo gas, bơm vẫn khóa cứng OFF
  alarmSilenced = true;
  pumpMode      = PUMP_OFF;
  Serial.println("[BTN] Giu nut GPIO14 (5s) -> Tat coi bao gas (bom van khoa OFF)");
  updateOutputs(now);
  sendTelemetry(now);
}

void checkButtons(unsigned long now) {
  // 1. Nút cấu hình WiFi (GPIO33): CHỈ giữ 5s ở trạng thái NORMAL để mở WiFiManager AP
  const bool wifiRawHigh = (digitalRead(PIN_WIFI_BTN) == HIGH);
  if (wifiRawHigh != wifiBtnLastRaw) {
    wifiBtnLastRaw  = wifiRawHigh;
    wifiBtnChangeMs = now;
  }
  if ((now - wifiBtnChangeMs) >= BTN_DEBOUNCE_MS && wifiRawHigh != wifiBtnStable) {
    wifiBtnStable = wifiRawHigh;
    if (!wifiBtnStable) {
      wifiBtnPressedMs        = now;
      wifiBtnLongPressHandled = false;
    }
  }
  if (!wifiBtnStable && !wifiBtnLongPressHandled && systemState == STATE_NORMAL &&
      (now - wifiBtnPressedMs) >= BTN_WIFI_HOLD_MS) {
    wifiBtnLongPressHandled = true;
    openWifiConfigPortal();
  }

  // 2. Nút báo cháy khẩn cấp & tắt bơm/còi tại chỗ (GPIO14): bắt buộc giữ 5s
  const bool alarmRawHigh = (digitalRead(PIN_ALARM_BTN) == HIGH);
  if (alarmRawHigh != alarmBtnLastRaw) {
    alarmBtnLastRaw  = alarmRawHigh;
    alarmBtnChangeMs = now;
  }
  if ((now - alarmBtnChangeMs) >= BTN_DEBOUNCE_MS && alarmRawHigh != alarmBtnStable) {
    alarmBtnStable = alarmRawHigh;
    if (!alarmBtnStable) {
      alarmBtnPressedMs        = now;
      alarmBtnLongPressHandled = false;
    }
  }
  if (!alarmBtnStable && !alarmBtnLongPressHandled &&
      (now - alarmBtnPressedMs) >= BTN_ALARM_HOLD_MS) {
    alarmBtnLongPressHandled = true;
    handleAlarmButtonHold(now);
  }
}

// ============== 7. SETUP & LOOP ==============
void setup() {
  // QUY TẮC AN TOÀN BẮT BUỘC: Tắt ngay Bơm, Còi và LED ở dòng đầu tiên khi khởi động
  digitalWrite(PIN_PUMP, PUMP_OFF_LEVEL);
  pinMode(PIN_PUMP, OUTPUT);
  digitalWrite(PIN_PUMP, PUMP_OFF_LEVEL);

  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);

  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);

  pinMode(PIN_SYS_LED, OUTPUT);
  digitalWrite(PIN_SYS_LED, LOW);

  pinMode(PIN_WIFI_BTN, INPUT_PULLUP);
  pinMode(PIN_ALARM_BTN, INPUT_PULLUP);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_FLAME, ADC_11db);
  analogSetPinAttenuation(PIN_GAS,   ADC_11db);
  dht.begin();

  Serial.begin(115200);
  loadConfigFromNvs();
  bootMs           = millis();
  lastSampleMs     = bootMs;
  wifiBtnLastRaw   = wifiBtnStable  = (digitalRead(PIN_WIFI_BTN) == HIGH);
  alarmBtnLastRaw  = alarmBtnStable = (digitalRead(PIN_ALARM_BTN) == HIGH);

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_task_wdt_config_t wdtCfg = {WDT_TIMEOUT_SEC * 1000U, (1U << portNUM_PROCESSORS) - 1U, true};
  if (esp_task_wdt_reconfigure(&wdtCfg) != ESP_OK) esp_task_wdt_init(&wdtCfg);
#else
  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
#endif
  esp_task_wdt_add(NULL);

  // Khởi tạo WiFiManager chế độ Non-Blocking (tự nối WiFi đã lưu hoặc mở AP FireDetector-Setup)
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  wm.setConfigPortalBlocking(false);
  wm.setConnectTimeout(WIFI_CONNECT_TO_SEC);
  wm.setConfigPortalTimeout(WIFI_PORTAL_TO_SEC);

  esp_task_wdt_reset();
  if (wm.autoConnect(WIFI_AP_NAME)) {
    Serial.println("[WIFI] Da ket noi WiFi da luu trong Flash");
  } else {
    Serial.print("[WIFI] Chua co WiFi -> Dang mo AP cau hinh (non-blocking): ");
    Serial.println(WIFI_AP_NAME);
  }
  esp_task_wdt_reset();

  // Cấu hình TLS xác thực 2 chiều (mTLS) - TUYỆT ĐỐI không gọi setInsecure()
  secureClient.setCACert(CA_CERT);
  secureClient.setCertificate(DEVICE_CERT);
  secureClient.setPrivateKey(DEVICE_KEY);
  secureClient.setTimeout(MQTT_SOCK_TO_SEC);

  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setKeepAlive(MQTT_KEEPALIVE_SEC);
  mqttClient.setSocketTimeout(MQTT_SOCK_TO_SEC);
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(onMqttMessage);

  Serial.println("[BOOT] ESP32-DevKit Fire Controller khoi dong an toan (Pump OFF, mq_warmup=60s)");
}

void loop() {
  esp_task_wdt_reset();
  const unsigned long now = millis();

  checkButtons(now);

  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs += SAMPLE_INTERVAL_MS;
    if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) lastSampleMs = now;
    checkSensorsAndSafety(now);
  }

  updateOutputs(now);
  maintainNetwork(now);
}
