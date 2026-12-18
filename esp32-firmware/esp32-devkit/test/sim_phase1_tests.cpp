#ifndef ARDUINO

#include <assert.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// Mock Arduino, WiFi, WiFiManager & PubSubClient environment so we test src/main.cpp directly!
#define OUTPUT       1
#define INPUT        0
#define INPUT_PULLUP 2
#define HIGH         1
#define LOW          0
#define ADC_11db     3
#define ESP_OK       0
#define WIFI_STA     1
#define WL_CONNECTED    3
#define WL_DISCONNECTED 6
#define portNUM_PROCESSORS 2
#define ESP_IDF_VERSION_VAL(maj, min, pat) ((maj << 16) | (min << 8) | (pat))
#define ESP_IDF_VERSION ESP_IDF_VERSION_VAL(4, 4, 7)

static unsigned long g_mock_millis = 0;
static int g_pin_out[40] = {0};
static int g_adc_in[40]  = {0};
static int g_btn_pin     = HIGH;
static char g_last_log[512] = {0};

static int  g_wifi_status = WL_DISCONNECTED;
static int  g_wifi_rssi   = -58;
static bool g_wm_blocking = true;
static bool g_wm_portal_active = false;
static int  g_wm_start_portal_calls = 0;
static int  g_wm_process_calls = 0;
static char g_wm_last_ap[64] = {0};

static bool g_mqtt_allow_connect = false;
static bool g_mqtt_is_connected  = false;
static int  g_mqtt_connect_calls = 0;
static char g_last_lwt_topic[128]   = {0};
static char g_last_lwt_payload[128] = {0};
static uint8_t g_last_lwt_qos       = 0;
static bool g_last_lwt_retain       = false;
static bool g_last_clean_session    = false;

static int  g_pub_count = 0;
static char g_last_pub_topic[128]   = {0};
static char g_last_pub_payload[512] = {0};
static bool g_last_pub_retained     = false;

inline unsigned long millis() { return g_mock_millis; }
inline void pinMode(uint8_t, uint8_t) {}
inline void digitalWrite(uint8_t pin, uint8_t val) { if (pin < 40) g_pin_out[pin] = val; }
inline int  digitalRead(uint8_t pin) { return (pin == 33) ? g_btn_pin : HIGH; }
inline int  analogRead(uint8_t pin)  { return (pin < 40) ? g_adc_in[pin] : 0; }
inline void analogReadResolution(uint8_t) {}
inline void analogSetPinAttenuation(uint8_t, int) {}
inline int  esp_task_wdt_init(uint32_t, bool) { return ESP_OK; }
inline int  esp_task_wdt_add(void*) { return ESP_OK; }
inline int  esp_task_wdt_reset() { return ESP_OK; }

struct MockString {
  const char* s;
  const char* c_str() const { return s; }
};

struct IPAddressMock {
  MockString toString() const { return {"192.168.1.50"}; }
};

struct WiFiMock {
  void mode(int) {}
  void setAutoReconnect(bool) {}
  void reconnect() {}
  int  status() const { return g_wifi_status; }
  int  RSSI() const { return g_wifi_rssi; }
  IPAddressMock localIP() const { return {}; }
} WiFi;

struct WiFiManager {
  void setConfigPortalBlocking(bool b) { g_wm_blocking = b; }
  void setConnectTimeout(uint16_t) {}
  void setConfigPortalTimeout(uint16_t) {}
  bool autoConnect(const char* apName) {
    strncpy(g_wm_last_ap, apName, sizeof(g_wm_last_ap) - 1);
    if (g_wifi_status == WL_CONNECTED) {
      g_wm_portal_active = false;
      return true;
    }
    g_wm_portal_active = true;
    return false;
  }
  bool startConfigPortal(const char* apName) {
    g_wm_start_portal_calls++;
    strncpy(g_wm_last_ap, apName, sizeof(g_wm_last_ap) - 1);
    g_wm_portal_active = true;
    return false;
  }
  bool getConfigPortalActive() const { return g_wm_portal_active; }
  void process() { g_wm_process_calls++; }
};

struct WiFiClient {};

struct PubSubClient {
  explicit PubSubClient(WiFiClient&) {}
  void setServer(const char*, uint16_t) {}
  void setKeepAlive(uint16_t) {}
  void setSocketTimeout(uint16_t) {}
  bool setBufferSize(uint16_t) { return true; }
  bool connected() const { return g_mqtt_is_connected; }
  int  state() const { return g_mqtt_is_connected ? 0 : -2; }
  bool loop() { return g_mqtt_is_connected; }

  bool connect(const char*, const char*, const char*,
               const char* willTopic, uint8_t willQos, bool willRetain,
               const char* willMessage, bool cleanSession) {
    g_mqtt_connect_calls++;
    strncpy(g_last_lwt_topic, willTopic, sizeof(g_last_lwt_topic) - 1);
    strncpy(g_last_lwt_payload, willMessage, sizeof(g_last_lwt_payload) - 1);
    g_last_lwt_qos       = willQos;
    g_last_lwt_retain    = willRetain;
    g_last_clean_session = cleanSession;
    g_mqtt_is_connected  = g_mqtt_allow_connect;
    return g_mqtt_is_connected;
  }

  bool publish(const char* topic, const char* payload, bool retained) {
    g_pub_count++;
    strncpy(g_last_pub_topic, topic, sizeof(g_last_pub_topic) - 1);
    strncpy(g_last_pub_payload, payload, sizeof(g_last_pub_payload) - 1);
    g_last_pub_retained = retained;
    return true;
  }
};

struct SerialMock {
  void begin(unsigned long) {}
  void print(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
  void println(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
  void println(int v) { snprintf(g_last_log, sizeof(g_last_log), "%d", v); }
} Serial;

// Include main.cpp directly (skipping missing Arduino/WiFi/WiFiManager/PubSubClient headers via temp include dir)
#include "../src/main.cpp"

static void setNormalizedSensors(int flameNorm, int smokeNorm, int gasNorm) {
  g_adc_in[PIN_FLAME] = 4095 - flameNorm; // Active-low IR flame module
  g_adc_in[PIN_SMOKE] = smokeNorm;
  g_adc_in[PIN_GAS]   = gasNorm;
}

static void resetMcu(bool online = false) {
  g_mock_millis           = 0;
  g_btn_pin               = HIGH;
  g_wifi_status           = online ? WL_CONNECTED : WL_DISCONNECTED;
  g_wm_blocking           = true;
  g_wm_portal_active      = false;
  g_wm_start_portal_calls = 0;
  g_wm_process_calls      = 0;
  g_mqtt_allow_connect    = online;
  g_mqtt_is_connected     = false;
  g_mqtt_connect_calls    = 0;
  g_pub_count             = 0;
  wifiConnected           = false;
  btnLongPressHandled     = false;
  lastMqttAttemptMs       = 0;
  lastStatusMs            = 0;
  lastWifiRetryMs         = 0;
  systemState             = STATE_NORMAL;
  pumpMode                = PUMP_OFF;
  flameBreach             = smokeBreach = gasBreach = 0;
  flameClear              = smokeClear  = gasClear  = CLEAR_CYCLES;
  mqWarmup                = true;
  alarmSilenced           = false;
  pumpLimitReached        = false;
  manualPumpStopped       = false;
  postFireHolding         = false;
  postFireHoldSec         = 0;
  autoPumpRunSec          = 0;
  lastTelemetryMs         = 0;
  setNormalizedSensors(100, 400, 300);
  setup();
}

static void stepSeconds(int seconds) {
  for (int i = 0; i < seconds; i++) {
    g_mock_millis += 1000UL;
    loop();
  }
}

int main() {
  // TC-01 & mq_warmup: Ngay cả khi đang mở AP WiFiManager (chưa có WiFi), báo cháy cục bộ vẫn chạy 100%
  resetMcu(false);
  assert(!g_wm_blocking && g_wm_portal_active);
  assert(g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL && g_pin_out[PIN_BUZZER] == LOW);
  setNormalizedSensors(100, 3500, 3500);
  stepSeconds(10);
  assert(mqWarmup && systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  assert(g_wm_process_calls >= 10);

  setNormalizedSensors(3200, 3500, 3500);
  stepSeconds(4);
  assert(systemState == STATE_NORMAL && !isPumpOn());
  stepSeconds(1); // Đủ 5s liên tiếp -> ALARM_FIRE
  assert(systemState == STATE_ALARM_FIRE && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL && g_pin_out[PIN_BUZZER] == HIGH);
  printf("[PASS] TC-01 & Non-blocking WiFiManager: Bao chay + bom van hoat dong khi AP cau hinh dang mo\n");

  // TC-02: Lửa thoáng qua 2 giây (< 5s) -> Không báo giả
  resetMcu(false);
  stepSeconds(60);
  setNormalizedSensors(3500, 400, 300);
  stepSeconds(2);
  setNormalizedSensors(100, 400, 300);
  stepSeconds(1);
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] TC-02: Chong bao gia khi tia lua thoang qua 1-2s\n");

  // TC-03: Dập lửa -> CLEAR_CYCLES (5s) + giữ bơm cfgPumpHoldSec (5s) -> tắt bơm & về NORMAL
  setNormalizedSensors(3100, 400, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  setNormalizedSensors(100, 400, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(4);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(1);
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] TC-03: Giu bom them 5s sau khi tat lua roi tu dong tat ve NORMAL\n");

  // TC-04, TC-08 & nút tắt còi (nhấn giữ khi báo động KHÔNG được mở cổng WiFi)
  setNormalizedSensors(100, 400, 2900);
  stepSeconds(3);
  assert(systemState == STATE_WARNING && !isPumpOn() && !isAlarmOn());
  stepSeconds(2);
  assert(systemState == STATE_ALARM_GAS && isAlarmOn() && !isPumpOn());
  assert(strcmp(executeRemoteCommand("PUMP_ON", 15, g_mock_millis), "GAS_HAZARD") == 0);

  g_wm_portal_active = false;
  g_wm_start_portal_calls = 0;
  g_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  assert(!isAlarmOn() && systemState == STATE_ALARM_GAS);
  g_mock_millis += 5500; loop(); // Giữ 5.5s trong lúc báo động vẫn KHÔNG mở AP
  assert(g_wm_start_portal_calls == 0);
  g_btn_pin = HIGH;
  g_mock_millis += 100; loop();

  setNormalizedSensors(3200, 400, 2900);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isAlarmOn() && isPumpOn());
  printf("[PASS] TC-04, TC-08 & Nut tat coi: Ro gas khoa cung bom, giu nut khi bao dong khong mo AP\n");

  // TC-05: Bơm tự động chạy quá 60s -> tự ngắt bảo vệ (pump_limit = true)
  resetMcu(false);
  setNormalizedSensors(3300, 400, 300);
  stepSeconds(5);
  stepSeconds(59);
  assert(isPumpOn() && !pumpLimitReached);
  stepSeconds(1);
  assert(!isPumpOn() && pumpLimitReached && isAlarmOn());
  printf("[PASS] TC-05: Tu ngat bao ve mo-to bom sau 60s chay lien tuc\n");

  // TC-07: Bơm tay từ xa 15s -> tự tắt bằng millis()
  resetMcu(false);
  assert(executeRemoteCommand("PUMP_ON", 15, 1200UL) == nullptr);
  assert(isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL);
  g_mock_millis = 16199UL; loop();
  assert(isPumpOn());
  g_mock_millis = 16200UL; loop();
  assert(!isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL);
  printf("[PASS] TC-07: Bom tay tu xa hen gio 15s tu ngat chinh xac theo millis()\n");

  // Phase 2 MQTT + Giữ nút 5s ở NORMAL mở lại WiFiManager Portal
  resetMcu(true);
  stepSeconds(1);
  assert(!g_wm_portal_active && g_mqtt_is_connected);
  assert(strcmp(g_last_lwt_topic, "fire/" DEVICE_ID "/status") == 0);
  assert(strcmp(g_last_lwt_payload, "{\"v\":1,\"online\":false}") == 0);
  assert(g_last_lwt_qos == 1 && g_last_lwt_retain && g_last_clean_session);

  // Nhịp tim 30s
  g_last_pub_topic[0] = '\0';
  stepSeconds(30);
  assert(strcmp(g_last_pub_topic, "fire/" DEVICE_ID "/status") == 0);
  assert(g_last_pub_retained == true);

  // Giữ nút 5s ở trạng thái NORMAL -> mở lại AP "FireDetector-Setup"
  g_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop(); // qua debounce 50ms
  assert(g_wm_start_portal_calls == 0);
  g_mock_millis += 4900; loop(); // chưa đủ 5s
  assert(g_wm_start_portal_calls == 0);
  g_mock_millis += 150; loop(); // đủ 5s -> mở cổng cấu hình!
  assert(g_wm_start_portal_calls == 1 && g_wm_portal_active);
  assert(strcmp(g_wm_last_ap, "FireDetector-Setup") == 0);
  printf("[PASS] Phase 2 MQTT + WiFiManager: LWT, heartbeat 30s & giu nut 5s (NORMAL) mo AP cau hinh\n");

  printf("\nALL PHASE 1 + PHASE 2 (WIFIMANAGER) FIRMWARE TESTS PASSED!\n");
  return 0;
}

#endif
