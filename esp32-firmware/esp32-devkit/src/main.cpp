#include <Arduino.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <esp_idf_version.h>
#include <esp_task_wdt.h>
#include "secrets.h"

// ============== 1. CẤU HÌNH CHÂN GPIO (CHỈ DÙNG ADC1 CHO CẢM BIẾN) ==============
#define PIN_FLAME         34  // ADC1_CH6: Cảm biến lửa hồng ngoại (active-low)
#define PIN_SMOKE         35  // ADC1_CH7: Cảm biến khói MQ-2 (qua cầu phân áp <= 3.3V)
#define PIN_GAS           32  // ADC1_CH4: Cảm biến khí gas MQ-6 (qua cầu phân áp <= 3.3V)

#define PIN_PUMP          26  // Điều khiển Relay máy bơm nước (active-HIGH)
#define PIN_BUZZER        27  // Điều khiển còi báo động
#define PIN_LED           25  // Đèn LED báo trạng thái
#define PIN_SILENCE_BTN   33  // Nút nhấn vật lý: nhấn nhanh tắt còi / giữ 5s (NORMAL) mở cấu hình WiFi

#define FLAME_ACTIVE_LOW  1   // Đảo 4095 - raw để quy ước chung: số càng cao = càng nguy hiểm
#define PUMP_ON_LEVEL     HIGH
#define PUMP_OFF_LEVEL    LOW

// ============== 2. HẰNG SỐ AN TOÀN, MẠNG & THAM SỐ NGƯỠNG ==============
const char* const FW_VERSION          = "1.0.0";
const char* const WIFI_AP_NAME        = "FireDetector-Setup";
const char* const TOPIC_TELEMETRY     = "fire/" DEVICE_ID "/telemetry";
const char* const TOPIC_EVENT         = "fire/" DEVICE_ID "/event";
const char* const TOPIC_STATUS        = "fire/" DEVICE_ID "/status";
const char* const LWT_OFFLINE_PAYLOAD = "{\"v\":1,\"online\":false}";

const unsigned long SAMPLE_INTERVAL_MS  = 1000;   // Chu kỳ đọc cảm biến 1 giây
const unsigned long MQ_WARMUP_MS        = 60000;  // 60s làm nóng MQ-2 / MQ-6 lúc mới cấp nguồn
const unsigned long BTN_DEBOUNCE_MS     = 50;     // Chống dội nút nhấn 50 ms
const unsigned long BTN_WIFI_HOLD_MS    = 5000;   // Giữ nút 5s ở trạng thái NORMAL -> mở AP cấu hình WiFi
const unsigned long WIFI_RETRY_MS       = 10000;  // Thử nối lại WiFi mỗi 10s (non-blocking)
const unsigned long MQTT_RECONNECT_MS   = 5000;   // Thử nối lại MQTT mỗi 5s (non-blocking)
const unsigned long STATUS_HEARTBEAT_MS = 30000;  // Gửi nhịp tim status mỗi 30s
const uint32_t      WDT_TIMEOUT_SEC     = 10;     // Watchdog phần cứng 10 giây
const uint16_t      WIFI_CONNECT_TO_SEC = 5;      // Timeout kết nối WiFi lúc boot (< WDT 10s)
const uint16_t      WIFI_PORTAL_TO_SEC  = 180;    // Tự đóng AP cấu hình sau 3 phút nếu không thao tác
const uint16_t      MQTT_KEEPALIVE_SEC  = 30;     // MQTT keepalive 30s
const uint16_t      MQTT_SOCK_TO_SEC    = 2;      // Socket timeout 2s (< WDT 10s để không bị reset)
const int           WARN_CYCLES         = 3;      // 3 giây khói/gas vượt ngưỡng -> WARNING
const int           CLEAR_CYCLES        = 5;      // 5 giây dưới 90% ngưỡng -> an toàn trở lại

// Ngưỡng cấu hình (sẵn sàng đồng bộ qua MQTT retained topic fire/{id}/config ở Phase 4)
int cfgFlameThreshold = 2500;
int cfgSmokeThreshold = 2000;
int cfgGasThreshold   = 2200;
int cfgConfirmCycles  = 5;   // 5 giây liên tiếp -> ALARM_FIRE / ALARM_GAS
int cfgMaxPumpSec     = 60;  // Bơm tự động chạy tối đa 60s liên tục thì tự ngắt bảo vệ
int cfgPumpHoldSec    = 5;   // Giữ bơm thêm 5s sau khi tắt lửa để dập tàn lửa

// ============== 3. BIẾN TRẠNG THÁI TOÀN CỤC ==============
enum SystemState { STATE_NORMAL = 0, STATE_WARNING, STATE_ALARM_GAS, STATE_ALARM_FIRE };
enum PumpMode    { PUMP_OFF = 0, PUMP_AUTO, PUMP_MANUAL };

WiFiManager  wm;
WiFiClient   wifiClient;
PubSubClient mqttClient(wifiClient);

SystemState systemState = STATE_NORMAL;
PumpMode    pumpMode    = PUMP_OFF;

int  flameVal = 0, smokeVal = 0, gasVal = 0;
int  flameBreach = 0, smokeBreach = 0, gasBreach = 0;
int  flameClear = CLEAR_CYCLES, smokeClear = CLEAR_CYCLES, gasClear = CLEAR_CYCLES;

bool mqWarmup          = true;
bool alarmSilenced     = false;
bool pumpLimitReached  = false;
bool manualPumpStopped = false;
bool postFireHolding   = false;
int  postFireHoldSec   = 0;
int  autoPumpRunSec    = 0;

unsigned long bootMs            = 0;
unsigned long lastSampleMs      = 0;
unsigned long lastTelemetryMs   = 0;
unsigned long lastStatusMs      = 0;
unsigned long lastWifiRetryMs   = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long manualPumpStartMs = 0;
unsigned long manualPumpDurMs   = 0;

bool          wifiConnected       = false;
bool          btnLastRaw          = true;
bool          btnStable           = true;
bool          btnLongPressHandled = false;
unsigned long btnChangeMs         = 0;
unsigned long btnPressedMs        = 0;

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
  char buf[256];
  snprintf(buf, sizeof(buf),
           "{\"v\":1,\"flame\":%d,\"smoke\":%d,\"gas\":%d,\"system_state\":\"%s\","
           "\"pump_on\":%s,\"alarm_on\":%s,\"mq_warmup\":%s,\"pump_limit\":%s}",
           flameVal, smokeVal, gasVal, stateToStr(systemState),
           isPumpOn() ? "true" : "false", isAlarmOn() ? "true" : "false",
           mqWarmup ? "true" : "false", pumpLimitReached ? "true" : "false");

  if (mqttClient.connected()) {
    mqttClient.publish(TOPIC_TELEMETRY, buf, false);
  }
  Serial.print("[TELEMETRY] ");
  Serial.println(buf);
}

void sendEvent() {
  char buf[192];
  snprintf(buf, sizeof(buf),
           "{\"v\":1,\"system_state\":\"%s\",\"flame\":%d,\"smoke\":%d,\"gas\":%d,\"pump_on\":%s}",
           stateToStr(systemState), flameVal, smokeVal, gasVal, isPumpOn() ? "true" : "false");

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

  if (!mqttClient.connected()) {
    if (lastMqttAttemptMs == 0 || (now - lastMqttAttemptMs) >= MQTT_RECONNECT_MS) {
      lastMqttAttemptMs = now;
      esp_task_wdt_reset();

      // cleanSession = true, LWT retained trên fire/{id}/status (QoS 1)
      bool ok = mqttClient.connect(
        DEVICE_ID,
        MQTT_USER,
        MQTT_PASS,
        TOPIC_STATUS,
        1,
        true,
        LWT_OFFLINE_PAYLOAD,
        true
      );

      if (ok) {
        Serial.println("[MQTT] Da ket noi Mosquitto broker");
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

  // 1. Đọc trung bình 5 mẫu trên 3 kênh ADC1
  flameVal = readSensorAvg(PIN_FLAME, FLAME_ACTIVE_LOW != 0);
  smokeVal = readSensorAvg(PIN_SMOKE, false);
  gasVal   = readSensorAvg(PIN_GAS,   false);
  mqWarmup = ((now - bootMs) < MQ_WARMUP_MS);

  // 2. Cập nhật bộ đếm vượt ngưỡng & hồi phục (< 90% ngưỡng)
  updateCounter(flameVal, cfgFlameThreshold, false,    flameBreach, flameClear);
  updateCounter(smokeVal, cfgSmokeThreshold, mqWarmup, smokeBreach, smokeClear);
  updateCounter(gasVal,   cfgGasThreshold,   mqWarmup, gasBreach,   gasClear);

  const bool flameConfirmed = (flameBreach >= cfgConfirmCycles);
  const bool gasConfirmed   = (!mqWarmup && gasBreach >= cfgConfirmCycles);
  const bool earlyWarn      = (!mqWarmup && (smokeBreach >= WARN_CYCLES || gasBreach >= WARN_CYCLES));
  const bool flameSafe      = (flameClear >= CLEAR_CYCLES);
  const bool allSafe        = flameSafe && (mqWarmup || (smokeClear >= CLEAR_CYCLES && gasClear >= CLEAR_CYCLES));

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
    sendEvent();
    sendTelemetry(now);
  } else if (isPumpOn() != prevPump || isAlarmOn() != prevAlarm ||
             lastTelemetryMs == 0 || (now - lastTelemetryMs) >= (systemState == STATE_NORMAL ? 5000UL : 1000UL)) {
    sendTelemetry(now);
  }
}

// ============== 6. CẬP NHẬT ĐẦU RA GPIO, LỆNH TỪ XA & NÚT NHẤN ==============
void updateOutputs(unsigned long now) {
  // Tự ngắt bơm tay chính xác bằng millis() kể cả khi mất WiFi
  if (pumpMode == PUMP_MANUAL && (now - manualPumpStartMs) >= manualPumpDurMs) {
    pumpMode = PUMP_OFF;
    sendTelemetry(now);
  }

  digitalWrite(PIN_PUMP,   isPumpOn()  ? PUMP_ON_LEVEL : PUMP_OFF_LEVEL);
  digitalWrite(PIN_BUZZER, isAlarmOn() ? HIGH : LOW);

  bool ledOn = false;
  if (systemState == STATE_ALARM_FIRE)     ledOn = true;
  else if (systemState == STATE_ALARM_GAS) ledOn = ((now / 125UL) % 2UL) == 0; // Nháy nhanh 4 Hz
  else if (systemState == STATE_WARNING)   ledOn = ((now / 500UL) % 2UL) == 0; // Nháy chậm 1 Hz
  digitalWrite(PIN_LED, ledOn ? HIGH : LOW);
}

const char* executeRemoteCommand(const char* cmdType, int durationSec, unsigned long now) {
  const bool prevPump  = isPumpOn();
  const bool prevAlarm = isAlarmOn();
  const char* rejectReason = nullptr;

  if (strcmp(cmdType, "PUMP_ON") == 0) {
    if (durationSec < 1 || durationSec > 60)       rejectReason = "INVALID";
    else if (systemState == STATE_ALARM_GAS)       rejectReason = "GAS_HAZARD";
    else if (pumpLimitReached)                     rejectReason = "PUMP_LIMIT";
    else if (systemState == STATE_ALARM_FIRE)      { manualPumpStopped = false; pumpMode = PUMP_AUTO; }
    else {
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

void checkSilenceButton(unsigned long now) {
  const bool rawHigh = (digitalRead(PIN_SILENCE_BTN) == HIGH);
  if (rawHigh != btnLastRaw) {
    btnLastRaw  = rawHigh;
    btnChangeMs = now;
  }
  if ((now - btnChangeMs) >= BTN_DEBOUNCE_MS && rawHigh != btnStable) {
    btnStable = rawHigh;
    if (!btnStable) {
      btnPressedMs        = now;
      btnLongPressHandled = false;
      if (isAlarmOn()) {
        alarmSilenced = true;
        Serial.println("[BTN] Da nhan nut tat coi vat ly -> Tat coi Buzzer");
        updateOutputs(now);
        sendTelemetry(now);
      }
    }
  }

  // Giữ nút 5 giây khi hệ thống ở trạng thái NORMAL -> mở lại cổng cấu hình WiFiManager
  if (!btnStable && !btnLongPressHandled && systemState == STATE_NORMAL &&
      (now - btnPressedMs) >= BTN_WIFI_HOLD_MS) {
    btnLongPressHandled = true;
    openWifiConfigPortal();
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

  pinMode(PIN_SILENCE_BTN, INPUT_PULLUP);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_FLAME, ADC_11db);
  analogSetPinAttenuation(PIN_SMOKE, ADC_11db);
  analogSetPinAttenuation(PIN_GAS,   ADC_11db);

  Serial.begin(115200);
  bootMs       = millis();
  lastSampleMs = bootMs;
  btnLastRaw   = btnStable = (digitalRead(PIN_SILENCE_BTN) == HIGH);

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

  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setKeepAlive(MQTT_KEEPALIVE_SEC);
  mqttClient.setSocketTimeout(MQTT_SOCK_TO_SEC);
  mqttClient.setBufferSize(512);

  Serial.println("[BOOT] ESP32-DevKit Fire Controller khoi dong an toan (Pump OFF, mq_warmup=60s)");
}

void loop() {
  esp_task_wdt_reset();
  const unsigned long now = millis();

  checkSilenceButton(now);

  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs += SAMPLE_INTERVAL_MS;
    if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) lastSampleMs = now;
    checkSensorsAndSafety(now);
  }

  updateOutputs(now);
  maintainNetwork(now);
}
