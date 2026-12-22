#ifndef ARDUINO

#include <assert.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

// Mock Arduino, DHT, Preferences, WiFi, WiFiManager & PubSubClient environment so we test src/main.cpp directly!
#define DHT11        11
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
static int g_wifi_btn_pin  = HIGH;
static int g_alarm_btn_pin = HIGH;
static char g_last_log[512] = {0};

static int  g_wifi_status = WL_DISCONNECTED;
static int  g_wifi_rssi   = -58;
static bool g_wm_blocking = true;
static bool g_wm_portal_active = false;
static int  g_wm_start_portal_calls = 0;
static int  g_wm_process_calls = 0;
static char g_wm_last_ap[64] = {0};

static bool g_tls_ca_set = false;
static bool g_tls_cert_set = false;
static bool g_tls_key_set = false;
static bool g_ntp_config_called = false;
static long g_mock_epoch = 1750000000L;

struct PublishedMsg {
  char topic[128];
  char payload[512];
  bool retained;
};

static bool g_mqtt_allow_connect = false;
static bool g_mqtt_is_connected  = false;
static bool g_mqtt_fail_sub      = false;
static int  g_mqtt_connect_calls = 0;
static int  g_mqtt_disconnect_calls = 0;
static char g_last_lwt_topic[128]   = {0};
static char g_last_lwt_payload[128] = {0};
static uint8_t g_last_lwt_qos       = 0;
static bool g_last_lwt_retain       = false;
static bool g_last_clean_session    = false;

static int  g_sub_count = 0;
static char g_sub_topics[8][128] = {{0}};
static uint8_t g_sub_qos[8]      = {0};
static void (*g_mqtt_callback)(char*, uint8_t*, unsigned int) = nullptr;

// Giả lập bộ đệm dùng chung của PubSubClient (publish() sẽ ghi đè vào bộ đệm nhận!)
static char g_mqtt_shared_topic[128]   = {0};
static uint8_t g_mqtt_shared_buf[512]  = {0};

static int  g_pub_count = 0;
static int  g_pub_hist_count = 0;
static PublishedMsg g_pub_hist[32];
static char g_last_pub_topic[128]   = {0};
static char g_last_pub_payload[512] = {0};
static bool g_last_pub_retained     = false;

// Mock NVS (Preferences)
struct NvsEntry {
  char ns[24];
  char key[24];
  int32_t value;
};
static NvsEntry g_nvs_entries[32];
static int  g_nvs_count       = 0;
static int  g_nvs_write_count = 0;

static void clearMockNvs() {
  g_nvs_count       = 0;
  g_nvs_write_count = 0;
}

static void setMockNvsInt(const char* ns, const char* key, int32_t val) {
  for (int i = 0; i < g_nvs_count; i++) {
    if (strcmp(g_nvs_entries[i].ns, ns) == 0 && strcmp(g_nvs_entries[i].key, key) == 0) {
      g_nvs_entries[i].value = val;
      return;
    }
  }
  assert(g_nvs_count < 32);
  strncpy(g_nvs_entries[g_nvs_count].ns, ns, sizeof(g_nvs_entries[0].ns) - 1);
  g_nvs_entries[g_nvs_count].ns[sizeof(g_nvs_entries[0].ns) - 1] = '\0';
  strncpy(g_nvs_entries[g_nvs_count].key, key, sizeof(g_nvs_entries[0].key) - 1);
  g_nvs_entries[g_nvs_count].key[sizeof(g_nvs_entries[0].key) - 1] = '\0';
  g_nvs_entries[g_nvs_count].value = val;
  g_nvs_count++;
}

struct Preferences {
  char activeNs[24] = {0};
  bool opened       = false;
  bool readOnly     = false;

  bool begin(const char* name, bool ro = false) {
    if (ro) {
      bool found = false;
      for (int i = 0; i < g_nvs_count; i++) {
        if (strcmp(g_nvs_entries[i].ns, name) == 0) { found = true; break; }
      }
      if (!found) return false;
    }
    strncpy(activeNs, name, sizeof(activeNs) - 1);
    activeNs[sizeof(activeNs) - 1] = '\0';
    opened   = true;
    readOnly = ro;
    return true;
  }

  void end() {
    opened = false;
    activeNs[0] = '\0';
  }

  int32_t getInt(const char* key, int32_t defaultValue = 0) const {
    if (!opened) return defaultValue;
    for (int i = 0; i < g_nvs_count; i++) {
      if (strcmp(g_nvs_entries[i].ns, activeNs) == 0 && strcmp(g_nvs_entries[i].key, key) == 0) {
        return g_nvs_entries[i].value;
      }
    }
    return defaultValue;
  }

  size_t putInt(const char* key, int32_t value) {
    if (!opened || readOnly) return 0;
    setMockNvsInt(activeNs, key, value);
    g_nvs_write_count++;
    return sizeof(int32_t);
  }
};

inline unsigned long millis() { return g_mock_millis; }
inline void pinMode(uint8_t, uint8_t) {}
inline void digitalWrite(uint8_t pin, uint8_t val) { if (pin < 40) g_pin_out[pin] = val; }
inline int  digitalRead(uint8_t pin) {
  if (pin == 33) return g_wifi_btn_pin;
  if (pin == 14) return g_alarm_btn_pin;
  return HIGH;
}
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

static float g_mock_dht_temp = 28.5f;
static float g_mock_dht_hum  = 65.0f;

struct DHT {
  DHT(uint8_t, uint8_t) {}
  void  begin() {}
  float readTemperature() const { return g_mock_dht_temp; }
  float readHumidity() const { return g_mock_dht_hum; }
};

struct WiFiClientSecure {
  void setCACert(const char* p) { g_tls_ca_set = (p != nullptr && strlen(p) > 0); }
  void setCertificate(const char* p) { g_tls_cert_set = (p != nullptr && strlen(p) > 0); }
  void setPrivateKey(const char* p) { g_tls_key_set = (p != nullptr && strlen(p) > 0); }
  void setTimeout(uint16_t) {}
};

inline void configTime(long, int, const char*, const char* = nullptr) {
  g_ntp_config_called = true;
}
inline time_t mockEpochTime(time_t*) { return (time_t)g_mock_epoch; }

struct PubSubClient {
  explicit PubSubClient(WiFiClientSecure&) {}
  void setServer(const char*, uint16_t) {}
  void setKeepAlive(uint16_t) {}
  void setSocketTimeout(uint16_t) {}
  bool setBufferSize(uint16_t) { return true; }
  void setCallback(void (*cb)(char*, uint8_t*, unsigned int)) { g_mqtt_callback = cb; }
  bool connected() const { return g_mqtt_is_connected; }
  int  state() const { return g_mqtt_is_connected ? 0 : -2; }
  bool loop() { return g_mqtt_is_connected; }

  void disconnect() {
    g_mqtt_disconnect_calls++;
    g_mqtt_is_connected = false;
  }

  bool subscribe(const char* topic, uint8_t qos = 0) {
    if (!g_mqtt_is_connected || g_mqtt_fail_sub) return false;
    if (g_sub_count < 8) {
      strncpy(g_sub_topics[g_sub_count], topic, sizeof(g_sub_topics[0]) - 1);
      g_sub_topics[g_sub_count][sizeof(g_sub_topics[0]) - 1] = '\0';
      g_sub_qos[g_sub_count] = qos;
      g_sub_count++;
    }
    return true;
  }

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
    // Cố ý ghi đè buffer nhận chung để chứng minh onMqttMessage đã copy an toàn trước khi publish!
    memset(g_mqtt_shared_topic, 'X', sizeof(g_mqtt_shared_topic) - 1);
    g_mqtt_shared_topic[sizeof(g_mqtt_shared_topic) - 1] = '\0';
    memset(g_mqtt_shared_buf, 'Y', sizeof(g_mqtt_shared_buf));

    g_pub_count++;
    strncpy(g_last_pub_topic, topic, sizeof(g_last_pub_topic) - 1);
    g_last_pub_topic[sizeof(g_last_pub_topic) - 1] = '\0';
    strncpy(g_last_pub_payload, payload, sizeof(g_last_pub_payload) - 1);
    g_last_pub_payload[sizeof(g_last_pub_payload) - 1] = '\0';
    g_last_pub_retained = retained;

    if (g_pub_hist_count < 32) {
      strncpy(g_pub_hist[g_pub_hist_count].topic, topic, sizeof(g_pub_hist[0].topic) - 1);
      g_pub_hist[g_pub_hist_count].topic[sizeof(g_pub_hist[0].topic) - 1] = '\0';
      strncpy(g_pub_hist[g_pub_hist_count].payload, payload, sizeof(g_pub_hist[0].payload) - 1);
      g_pub_hist[g_pub_hist_count].payload[sizeof(g_pub_hist[0].payload) - 1] = '\0';
      g_pub_hist[g_pub_hist_count].retained = retained;
      g_pub_hist_count++;
    }
    return true;
  }
};

struct SerialMock {
  void begin(unsigned long) {}
  void print(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
  void println(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
  void println(int v) { snprintf(g_last_log, sizeof(g_last_log), "%d", v); }
} Serial;

// Include main.cpp directly (skipping missing Arduino/Preferences/WiFi/WiFiManager/PubSubClient headers via temp include dir)
#define time(p) mockEpochTime(p)
#include "../src/main.cpp"
#undef time

static void clearPubHistory() {
  g_pub_hist_count = 0;
  g_last_pub_topic[0] = '\0';
  g_last_pub_payload[0] = '\0';
}

static void deliverMqtt(const char* topic, const char* payload, size_t explicitLen = (size_t)-1) {
  assert(g_mqtt_callback != nullptr);
  const size_t len = (explicitLen == (size_t)-1) ? strlen(payload) : explicitLen;
  strncpy(g_mqtt_shared_topic, topic, sizeof(g_mqtt_shared_topic) - 1);
  g_mqtt_shared_topic[sizeof(g_mqtt_shared_topic) - 1] = '\0';
  assert(len <= sizeof(g_mqtt_shared_buf));
  if (len > 0) memcpy(g_mqtt_shared_buf, payload, len);
  g_mqtt_callback(g_mqtt_shared_topic, g_mqtt_shared_buf, (unsigned int)len);
}

static void setNormalizedSensors(int flameNorm, int gasNorm) {
  g_adc_in[PIN_FLAME] = 4095 - flameNorm; // Active-low IR flame module
  g_adc_in[PIN_GAS]   = gasNorm;
}

static void resetMcu(bool online = false, bool wipeNvs = true) {
  if (wipeNvs) clearMockNvs();
  g_mock_millis           = 0;
  g_wifi_btn_pin          = HIGH;
  g_alarm_btn_pin         = HIGH;
  g_wifi_status           = online ? WL_CONNECTED : WL_DISCONNECTED;
  g_wm_blocking           = true;
  g_wm_portal_active      = false;
  g_wm_start_portal_calls = 0;
  g_wm_process_calls      = 0;
  g_mqtt_allow_connect    = online;
  g_mqtt_is_connected     = false;
  g_mqtt_fail_sub         = false;
  g_mqtt_connect_calls    = 0;
  g_mqtt_disconnect_calls = 0;
  g_sub_count             = 0;
  g_pub_count             = 0;
  clearPubHistory();
  wifiConnected           = false;
  ntpRequested            = false;
  ntpSynced               = false;
  g_ntp_config_called     = false;
  g_mock_epoch            = 1750000000L;
  g_tls_ca_set            = false;
  g_tls_cert_set          = false;
  g_tls_key_set           = false;
  wifiBtnLongPressHandled  = false;
  alarmBtnLongPressHandled = false;
  lastMqttAttemptMs       = 0;
  lastStatusMs            = 0;
  lastWifiRetryMs         = 0;
  systemState             = STATE_NORMAL;
  pumpMode                = PUMP_OFF;
  flameBreach             = gasBreach = 0;
  flameClear              = gasClear  = CLEAR_CYCLES;
  lastDhtMs               = 0;
  dhtValid                = false;
  g_mock_dht_temp         = 28.5f;
  g_mock_dht_hum          = 65.0f;
  mqWarmup                = true;
  alarmSilenced           = false;
  manualFireAlarm         = false;
  pumpLimitReached        = false;
  manualPumpStopped       = false;
  postFireHolding         = false;
  postFireHoldSec         = 0;
  autoPumpRunSec          = 0;
  lastTelemetryMs         = 0;
  setNormalizedSensors(100, 300);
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
  setNormalizedSensors(100, 3500);
  stepSeconds(10);
  assert(mqWarmup && systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  assert(g_wm_process_calls >= 10);

  setNormalizedSensors(3200, 3500);
  stepSeconds(4);
  assert(systemState == STATE_NORMAL && !isPumpOn());
  stepSeconds(1); // Đủ 5s liên tiếp -> ALARM_FIRE
  assert(systemState == STATE_ALARM_FIRE && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL && g_pin_out[PIN_BUZZER] == HIGH);
  printf("[PASS] TC-01 & Non-blocking WiFiManager: Bao chay + bom van hoat dong khi AP cau hinh dang mo\n");

  // TC-02: Lửa thoáng qua 2 giây (< 5s) -> Không báo giả
  resetMcu(false);
  stepSeconds(60);
  setNormalizedSensors(3500, 300);
  stepSeconds(2);
  setNormalizedSensors(100, 300);
  stepSeconds(1);
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] TC-02: Chong bao gia khi tia lua thoang qua 1-2s\n");

  // TC-03: Dập lửa -> CLEAR_CYCLES (5s) + giữ bơm cfgPumpHoldSec (5s) -> tắt bơm & về NORMAL
  setNormalizedSensors(3100, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  setNormalizedSensors(100, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(4);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(1);
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] TC-03: Giu bom them 5s sau khi tat lua roi tu dong tat ve NORMAL\n");

  // TC-04, TC-08 & nút tắt còi (nhấn giữ khi báo động KHÔNG được mở cổng WiFi)
  setNormalizedSensors(100, 2900);
  stepSeconds(3);
  assert(systemState == STATE_WARNING && !isPumpOn() && !isAlarmOn());
  stepSeconds(2);
  assert(systemState == STATE_ALARM_GAS && isAlarmOn() && !isPumpOn());
  assert(strcmp(executeRemoteCommand("PUMP_ON", 15, g_mock_millis), "GAS_HAZARD") == 0);

  // TC-04, TC-08 & tách nút: GPIO33 không tắt còi và không mở AP khi báo động; giữ GPIO14 5s tắt còi báo gas (bơm vẫn khóa OFF)
  g_wm_portal_active = false;
  g_wm_start_portal_calls = 0;
  g_wifi_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  assert(isAlarmOn() && systemState == STATE_ALARM_GAS);
  g_mock_millis += 5500; loop(); // Giữ GPIO33 5.5s trong lúc báo động vẫn KHÔNG mở AP và KHÔNG tắt còi
  assert(g_wm_start_portal_calls == 0 && isAlarmOn());
  g_wifi_btn_pin = HIGH;
  g_mock_millis += 100; loop();

  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  assert(isAlarmOn()); // Nhấn nhanh chưa đủ 5s chưa tắt
  g_mock_millis += 5000; loop();
  assert(!isAlarmOn() && !isPumpOn() && systemState == STATE_ALARM_GAS);
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();

  setNormalizedSensors(3200, 2900);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isAlarmOn() && isPumpOn());
  printf("[PASS] TC-04, TC-08 & Tach nut GPIO33/GPIO14: Ro gas khoa cung bom, GPIO14 giu 5s tat coi\n");

  // TC-05: Bơm tự động chạy quá 60s -> tự ngắt bảo vệ (pump_limit = true)
  resetMcu(false);
  setNormalizedSensors(3300, 300);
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

  // Phase 2 MQTT + Phase 4 Subscribe + Giữ nút 5s ở NORMAL mở lại WiFiManager Portal
  resetMcu(true);
  stepSeconds(1);
  assert(!g_wm_portal_active && g_mqtt_is_connected);
  assert(strcmp(g_last_lwt_topic, "fire/" DEVICE_ID "/status") == 0);
  assert(strcmp(g_last_lwt_payload, "{\"v\":1,\"online\":false}") == 0);
  assert(g_last_lwt_qos == 1 && g_last_lwt_retain && g_last_clean_session);
  assert(g_sub_count == 2);
  assert(strcmp(g_sub_topics[0], TOPIC_CMD) == 0 && g_sub_qos[0] == 1);
  assert(strcmp(g_sub_topics[1], TOPIC_CONFIG) == 0 && g_sub_qos[1] == 1);

  // Nhịp tim 30s
  g_last_pub_topic[0] = '\0';
  stepSeconds(30);
  assert(strcmp(g_last_pub_topic, "fire/" DEVICE_ID "/status") == 0);
  assert(g_last_pub_retained == true);

  // Giữ nút GPIO33 5s ở trạng thái NORMAL -> mở lại AP "FireDetector-Setup"
  g_wifi_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  assert(g_wm_start_portal_calls == 0);
  g_mock_millis += 4900; loop();
  assert(g_wm_start_portal_calls == 0);
  g_mock_millis += 150; loop();
  assert(g_wm_start_portal_calls == 1 && g_wm_portal_active);
  assert(strcmp(g_wm_last_ap, "FireDetector-Setup") == 0);
  printf("[PASS] Phase 2 MQTT + WiFiManager: LWT, subscribe cmd/config, heartbeat 30s & giu nut 5s\n");

  // ============== PHASE 4 TESTS ==============

  // P4-01: Nếu subscribe cmd/config thất bại thì phải ngắt kết nối MQTT (không báo ONLINE khi bị điếc lệnh)
  resetMcu(true);
  g_mqtt_fail_sub = true;
  clearPubHistory();
  stepSeconds(1);
  assert(!g_mqtt_is_connected && g_mqtt_disconnect_calls == 1 && g_pub_hist_count == 0);
  printf("[PASS] P4-01: Subscribe that bai -> tu ngat MQTT, khong bao online ao\n");

  // P4-02: MQTT cmd PUMP_ON (15s) -> telemetry pump_on=true + cmd/ack EXECUTED -> tự tắt sau 15s kể cả khi rớt WiFi
  resetMcu(true);
  stepSeconds(1);
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":42,\"command_type\":\"PUMP_ON\",\"duration_sec\":15}");
  assert(isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL);
  assert(g_pub_hist_count == 2);
  assert(strcmp(g_pub_hist[0].topic, TOPIC_TELEMETRY) == 0);
  assert(strstr(g_pub_hist[0].payload, "\"pump_on\":true") != nullptr);
  assert(strcmp(g_pub_hist[1].topic, TOPIC_CMD_ACK) == 0 && !g_pub_hist[1].retained);
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":42,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":true,\"alarm_on\":false}") == 0);

  // Giả lập mất WiFi ngay sau khi bật bơm -> vẫn tự tắt đúng 15s
  g_wifi_status = WL_DISCONNECTED;
  g_mqtt_is_connected = false;
  g_mock_millis += 14999UL; loop();
  assert(isPumpOn());
  g_mock_millis += 1UL; loop();
  assert(!isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL);
  printf("[PASS] P4-02: MQTT PUMP_ON -> telemetry + cmd/ack EXECUTED & tu tat 15s khi mat WiFi\n");

  // P4-03: MQTT cmd PUMP_OFF (duration_sec: null theo đúng format Backend) & SILENCE_ALARM
  resetMcu(true);
  stepSeconds(1);
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":43,\"command_type\":\"PUMP_ON\",\"duration_sec\":30}");
  assert(isPumpOn());
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":44,\"command_type\":\"PUMP_OFF\",\"duration_sec\":null}");
  assert(!isPumpOn());
  assert(g_pub_hist_count == 2);
  assert(strcmp(g_pub_hist[1].topic, TOPIC_CMD_ACK) == 0);
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":44,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":false,\"alarm_on\":false}") == 0);

  // SILENCE_ALARM lúc NORMAL -> REJECTED (NOT_IN_ALARM)
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":45,\"command_type\":\"SILENCE_ALARM\",\"duration_sec\":null}");
  assert(g_pub_hist_count == 1);
  assert(strcmp(g_pub_hist[0].topic, TOPIC_CMD_ACK) == 0);
  assert(strcmp(g_pub_hist[0].payload,
                "{\"v\":1,\"command_id\":45,\"result\":\"REJECTED\",\"reject_reason\":\"NOT_IN_ALARM\",\"pump_on\":false,\"alarm_on\":false}") == 0);

  // SILENCE_ALARM lúc ALARM_FIRE -> EXECUTED, tắt còi nhưng giữ nguyên bơm & LED
  setNormalizedSensors(3200, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn() && isAlarmOn());
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":46,\"command_type\":\"SILENCE_ALARM\",\"duration_sec\":null}");
  assert(isPumpOn() && !isAlarmOn() && g_pin_out[PIN_BUZZER] == LOW && g_pin_out[PIN_LED] == HIGH);
  assert(g_pub_hist_count == 2);
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":46,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":true,\"alarm_on\":false}") == 0);

  // PUMP_OFF rồi PUMP_ON lại trong cùng ALARM_FIRE -> dừng bơm rồi chạy lại PUMP_AUTO
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":47,\"command_type\":\"PUMP_OFF\",\"duration_sec\":null}");
  assert(!isPumpOn() && manualPumpStopped);
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":47,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":false,\"alarm_on\":false}") == 0);
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":48,\"command_type\":\"PUMP_ON\",\"duration_sec\":10}");
  assert(isPumpOn() && pumpMode == PUMP_AUTO && !manualPumpStopped);
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":48,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":true,\"alarm_on\":false}") == 0);
  printf("[PASS] P4-03: MQTT PUMP_OFF, SILENCE_ALARM & phuc hoi bom trong ALARM_FIRE\n");

  // P4-04: MQTT PUMP_ON khi ALARM_GAS -> GAS_HAZARD; khi pump_limit -> PUMP_LIMIT
  resetMcu(true);
  stepSeconds(60); // Hết mq_warmup
  setNormalizedSensors(100, 2800);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_GAS && isAlarmOn() && !isPumpOn());
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":50,\"command_type\":\"PUMP_ON\",\"duration_sec\":15}");
  assert(!isPumpOn());
  assert(g_pub_hist_count == 1);
  assert(strcmp(g_pub_hist[0].payload,
                "{\"v\":1,\"command_id\":50,\"result\":\"REJECTED\",\"reject_reason\":\"GAS_HAZARD\",\"pump_on\":false,\"alarm_on\":true}") == 0);

  resetMcu(true);
  stepSeconds(1);
  setNormalizedSensors(3300, 300);
  stepSeconds(65); // 5s confirm + 60s max pump
  assert(systemState == STATE_ALARM_FIRE && pumpLimitReached && !isPumpOn());
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":51,\"command_type\":\"PUMP_ON\",\"duration_sec\":10}");
  assert(!isPumpOn());
  assert(g_pub_hist_count == 1);
  assert(strcmp(g_pub_hist[0].payload,
                "{\"v\":1,\"command_id\":51,\"result\":\"REJECTED\",\"reject_reason\":\"PUMP_LIMIT\",\"pump_on\":false,\"alarm_on\":true}") == 0);
  printf("[PASS] P4-04: MQTT PUMP_ON bi tu choi dung ly do GAS_HAZARD va PUMP_LIMIT\n");

  // P4-05: Kiểm tra biên & payload độc hại/sai định dạng trên fire/{id}/cmd
  resetMcu(true);
  stepSeconds(1);
  clearPubHistory();
  // JSON hỏng, sai v, thiếu hoặc command_id <= 0, payload có byte NULL -> bỏ qua an toàn, không gửi ack
  deliverMqtt(TOPIC_CMD, "{bad json");
  deliverMqtt(TOPIC_CMD, "{\"v\":2,\"command_id\":60,\"command_type\":\"PUMP_OFF\"}");
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_type\":\"PUMP_OFF\"}");
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":0,\"command_type\":\"PUMP_OFF\"}");
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":-3,\"command_type\":\"PUMP_OFF\"}");
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":60,\"command_type\":\"PUMP_OFF\",}");
  const char nulPayload[] = "{\"v\":1,\"command_id\":60}\0extra";
  deliverMqtt(TOPIC_CMD, nulPayload, sizeof(nulPayload) - 1);
  assert(g_pub_hist_count == 0);

  // Có v=1 & command_id hợp lệ nhưng command_type/duration_sec sai -> REJECTED (INVALID)
  const char* invalidCmds[] = {
    "{\"v\":1,\"command_id\":61,\"command_type\":\"REBOOT\"}",
    "{\"v\":1,\"command_id\":62,\"command_type\":123}",
    "{\"v\":1,\"command_id\":63,\"command_type\":\"PUMP_ON\",\"duration_sec\":0}",
    "{\"v\":1,\"command_id\":64,\"command_type\":\"PUMP_ON\",\"duration_sec\":61}",
    "{\"v\":1,\"command_id\":65,\"command_type\":\"PUMP_ON\",\"duration_sec\":null}",
    "{\"v\":1,\"command_id\":66,\"command_type\":\"PUMP_ON\",\"duration_sec\":\"15\"}",
    "{\"v\":1,\"command_id\":67,\"command_type\":\"PUMP_ON\",\"duration_sec\":15.5}",
    "{\"v\":1,\"command_id\":68,\"command_type\":\"PUMP_ON\"}"
  };
  for (int i = 0; i < 8; i++) {
    clearPubHistory();
    deliverMqtt(TOPIC_CMD, invalidCmds[i]);
    assert(!isPumpOn());
    assert(g_pub_hist_count == 1);
    assert(strcmp(g_pub_hist[0].topic, TOPIC_CMD_ACK) == 0);
    assert(strstr(g_pub_hist[0].payload, "\"result\":\"REJECTED\",\"reject_reason\":\"INVALID\"") != nullptr);
  }

  // Kiểm tra command_id 64-bit, định dạng JSON có khoảng trắng, đổi thứ tự key & field phụ
  clearPubHistory();
  deliverMqtt(TOPIC_CMD,
              " { \"extra\" : { \"nested\": [1, true, null, \"ok\"] } , "
              "\"duration_sec\" : 12 , \"command_type\" : \"PUMP_ON\" , "
              "\"command_id\" : 9000000001 , \"v\" : 1 } ");
  assert(isPumpOn());
  assert(strcmp(g_pub_hist[1].payload,
                "{\"v\":1,\"command_id\":9000000001,\"result\":\"EXECUTED\",\"reject_reason\":null,\"pump_on\":true,\"alarm_on\":false}") == 0);
  printf("[PASS] P4-05: Kiem thu bien JSON parser, command_id 64-bit & phan hoi INVALID\n");

  // P4-06: Retained fire/{id}/config -> validate, áp dụng ngay, lưu NVS, chống ghi mòn flash & giữ sau reboot
  resetMcu(true);
  stepSeconds(1);
  assert(cfgFlameThreshold == 2500 && cfgConfirmCycles == 5 && g_nvs_write_count == 0);

  // Config hợp lệ
  const char* validCfg =
    "{\"v\":1,\"flame_trigger_level\":1800,"
    "\"gas_threshold\":1600,\"confirm_cycles_n\":3,\"max_pump_duration_sec\":20,\"pump_hold_sec\":2}";
  deliverMqtt(TOPIC_CONFIG, validCfg);
  assert(cfgFlameThreshold == 1800 && cfgGasThreshold == 1600);
  assert(cfgConfirmCycles == 3 && cfgMaxPumpSec == 20 && cfgPumpHoldSec == 2);
  const int writesAfterFirstSave = g_nvs_write_count;
  assert(writesAfterFirstSave == 5);

  // Nhận lại chính retained config đó khi reconnect -> KHÔNG ghi thêm vào flash!
  deliverMqtt(TOPIC_CONFIG, validCfg);
  assert(g_nvs_write_count == writesAfterFirstSave);

  // Các config không hợp lệ / ngoài biên an toàn -> bị từ chối toàn phần (atomic), giữ nguyên giá trị cũ
  const char* badCfgs[] = {
    "{\"v\":2,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":499,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":4001,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":299,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":4001,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":2,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":21,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":4,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":301,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":-1}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":61}",
    "{\"v\":1,\"flame_trigger_level\":1800.5,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":\"2000\",\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60,\"pump_hold_sec\":5}",
    "{\"v\":1,\"flame_trigger_level\":2000,\"gas_threshold\":2000,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":60}"
  };
  for (int i = 0; i < 14; i++) {
    deliverMqtt(TOPIC_CONFIG, badCfgs[i]);
    assert(cfgFlameThreshold == 1800 && cfgGasThreshold == 1600);
    assert(cfgConfirmCycles == 3 && cfgMaxPumpSec == 20 && cfgPumpHoldSec == 2);
    assert(g_nvs_write_count == writesAfterFirstSave);
  }

  // Chứng minh ngưỡng mới có tác dụng thực tế trên FSM (flame=1900 >= 1800 chỉ cần 3s -> ALARM_FIRE)
  setNormalizedSensors(1900, 300);
  stepSeconds(2);
  assert(systemState == STATE_NORMAL);
  stepSeconds(1);
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());

  // Giả lập reboot phần cứng ngay khi bơm đang chạy (giữ nguyên NVS):
  // -> Ngưỡng mới được khôi phục từ NVS, nhưng Bơm & Còi BẮT BUỘC phải TẮT lúc khởi động!
  resetMcu(false, false);
  assert(cfgFlameThreshold == 1800 && cfgGasThreshold == 1600);
  assert(cfgConfirmCycles == 3 && cfgMaxPumpSec == 20 && cfgPumpHoldSec == 2);
  assert(!isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL && g_pin_out[PIN_BUZZER] == LOW);

  // Giả lập dữ liệu NVS bị hỏng 1 trường (flame_thr=10 ngoài biên) -> trường lỗi về mặc định, trường đúng giữ nguyên
  setMockNvsInt(NVS_NAMESPACE, "flame_thr", 10);
  resetMcu(false, false);
  assert(cfgFlameThreshold == DEFAULT_FLAME_THRESHOLD);
  assert(cfgGasThreshold == 1600 && cfgConfirmCycles == 3);
  printf("[PASS] P4-06: Retained MQTT config, NVS luu tru, chong ghi mon flash & fail-safe reboot\n");

  // P4-07: Giảm max_pump_duration_sec xuống thấp hơn thời gian đã bơm khi đang tạm dừng PUMP_OFF trong ALARM_FIRE
  resetMcu(true);
  stepSeconds(1);
  setNormalizedSensors(3300, 300);
  stepSeconds(15); // 5s confirm + 10s auto pump (autoPumpRunSec == 10)
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":70,\"command_type\":\"PUMP_OFF\",\"duration_sec\":null}");
  assert(!isPumpOn() && manualPumpStopped);
  deliverMqtt(TOPIC_CONFIG,
              "{\"v\":1,\"flame_trigger_level\":2500,"
              "\"gas_threshold\":2200,\"confirm_cycles_n\":5,\"max_pump_duration_sec\":5,\"pump_hold_sec\":5}");
  clearPubHistory();
  deliverMqtt(TOPIC_CMD, "{\"v\":1,\"command_id\":71,\"command_type\":\"PUMP_ON\",\"duration_sec\":10}");
  assert(!isPumpOn() && pumpLimitReached);
  assert(strcmp(g_pub_hist[0].payload,
                "{\"v\":1,\"command_id\":71,\"result\":\"REJECTED\",\"reject_reason\":\"PUMP_LIMIT\",\"pump_on\":false,\"alarm_on\":true}") == 0);
  printf("[PASS] P4-07: Giam max_pump_duration_sec giua dam chay chan PUMP_ON bang PUMP_LIMIT\n");

  // SEC-01: Kiểm tra mTLS (CA + Client Cert + Key) và chờ đồng bộ NTP non-blocking trước khi bắt tay TLS
  resetMcu(true);
  assert(g_tls_ca_set && g_tls_cert_set && g_tls_key_set);
  g_mock_epoch = 1000L; // Chưa đồng bộ NTP
  stepSeconds(2);
  assert(g_ntp_config_called && !ntpSynced && !g_mqtt_is_connected && g_mqtt_connect_calls == 0);
  g_mock_epoch = 1750000000L; // NTP vừa đồng bộ xong
  stepSeconds(1);
  assert(ntpSynced && g_mqtt_is_connected && g_mqtt_connect_calls == 1);
  printf("[PASS] SEC-01: Nap du CA/Cert/Key mTLS va cho dong bo NTP non-blocking truoc khi ket noi MQTTS\n");

  // LED-01: Kiểm tra LED trạng thái hệ thống/mạng trên GPIO2 (4 chế độ ưu tiên)
  resetMcu(false); // AP WiFiManager đang mở -> nháy kép trong chu kỳ 1500ms
  assert(g_wm_portal_active);
  updateOutputs(50UL);   assert(g_pin_out[PIN_SYS_LED] == HIGH);
  updateOutputs(150UL);  assert(g_pin_out[PIN_SYS_LED] == LOW);
  updateOutputs(250UL);  assert(g_pin_out[PIN_SYS_LED] == HIGH);
  updateOutputs(600UL);  assert(g_pin_out[PIN_SYS_LED] == LOW);

  // Tắt AP, đang trong 60s warmup -> nháy đều 0.5s sáng / 0.5s tắt
  g_wm_portal_active = false;
  mqWarmup = true;
  updateOutputs(100UL);  assert(g_pin_out[PIN_SYS_LED] == HIGH);
  updateOutputs(600UL);  assert(g_pin_out[PIN_SYS_LED] == LOW);

  // Hết warmup nhưng vẫn Offline -> chớp ngắn 100ms mỗi 1.5s
  mqWarmup = false;
  updateOutputs(50UL);   assert(g_pin_out[PIN_SYS_LED] == HIGH);
  updateOutputs(250UL);  assert(g_pin_out[PIN_SYS_LED] == LOW);

  // Online đầy đủ (WiFi + NTP + MQTTS) và hết warmup -> Sáng liên tục
  resetMcu(true);
  stepSeconds(61);
  assert(!mqWarmup && g_mqtt_is_connected && ntpSynced);
  updateOutputs(61250UL); assert(g_pin_out[PIN_SYS_LED] == HIGH);
  updateOutputs(61800UL); assert(g_pin_out[PIN_SYS_LED] == HIGH);
  printf("[PASS] LED-01: Den LED he thong GPIO2 hien thi dung 4 trang thai (AP / Warmup / Offline / Online)\n");

  // DHT-01: DHT11 gửi temperature/humidity hợp lệ hoặc null khi NaN, KHÔNG bao giờ kích hoạt báo động
  resetMcu(true);
  g_mock_dht_temp = 49.5f;
  g_mock_dht_hum  = 80.0f;
  stepSeconds(6);
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  assert(strstr(g_last_pub_payload, "\"temperature\":49.5,\"humidity\":80.0") != nullptr);
  g_mock_dht_temp = NAN;
  stepSeconds(5);
  assert(strstr(g_last_pub_payload, "\"temperature\":null,\"humidity\":null") != nullptr);
  printf("[PASS] DHT-01: DHT11 (GPIO4) gui nhiet do/do am (hoac null khi loi), khong kich hoat canh bao\n");

  // MAN-01: Nhấn giữ GPIO14 < 5s không kích hoạt; giữ đủ 5s kích hoạt ALARM_FIRE + bơm + còi, phát MANUAL_BUTTON và chốt giữ
  resetMcu(true);
  stepSeconds(1);
  clearPubHistory();
  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_mock_millis += 4000; loop(); // Mới giữ 4.06s -> chưa kích hoạt
  assert(systemState == STATE_NORMAL && !manualFireAlarm && !isPumpOn() && !isAlarmOn());
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();
  assert(systemState == STATE_NORMAL && !manualFireAlarm);

  // Giữ đủ 5s liên tiếp
  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_mock_millis += 4950; loop();
  assert(systemState == STATE_ALARM_FIRE && manualFireAlarm && isPumpOn() && isAlarmOn());
  assert(g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL && g_pin_out[PIN_BUZZER] == HIGH);
  assert(g_pub_hist_count == 2);
  assert(strcmp(g_pub_hist[0].topic, TOPIC_EVENT) == 0);
  assert(strstr(g_pub_hist[0].payload, "\"system_state\":\"ALARM_FIRE\"") != nullptr);
  assert(strstr(g_pub_hist[0].payload, "\"trigger_source\":\"MANUAL_BUTTON\"") != nullptr);
  assert(strcmp(g_pub_hist[1].topic, TOPIC_TELEMETRY) == 0);
  assert(strstr(g_pub_hist[1].payload, "\"manual_alarm\":true") != nullptr);
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();

  // Dù cảm biến lửa = 100 (an toàn) sau 15s vẫn PHẢI giữ chốt báo cháy thủ công
  stepSeconds(15);
  assert(systemState == STATE_ALARM_FIRE && manualFireAlarm && isPumpOn() && isAlarmOn());
  printf("[PASS] MAN-01: Giu nut GPIO14 5s bat bao chay thu cong + bom + coi, chot giu & gui MANUAL_BUTTON\n");

  // MAN-02: Giữ lại GPIO14 5s khi cảm biến an toàn -> tắt đồng thời bơm & còi, về ngay NORMAL
  clearPubHistory();
  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_mock_millis += 5000; loop();
  assert(systemState == STATE_NORMAL && !manualFireAlarm && !isPumpOn() && !isAlarmOn());
  assert(g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL && g_pin_out[PIN_BUZZER] == LOW);
  assert(strcmp(g_pub_hist[0].topic, TOPIC_EVENT) == 0);
  assert(strstr(g_pub_hist[0].payload, "\"system_state\":\"NORMAL\"") != nullptr);
  assert(strstr(g_pub_hist[0].payload, "\"trigger_source\":\"MANUAL_BUTTON\"") != nullptr);
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();
  printf("[PASS] MAN-02: Giu lai GPIO14 5s tat dong thoi bom & coi, ve ngay NORMAL\n");

  // MAN-03: Khi ALARM_FIRE do cảm biến -> nhấn nhanh GPIO33 không tắt còi; giữ GPIO14 5s tắt đồng thời bơm & còi
  resetMcu(true);
  stepSeconds(1);
  setNormalizedSensors(3300, 300);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && !manualFireAlarm && isPumpOn() && isAlarmOn());
  g_wifi_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_wifi_btn_pin = HIGH;
  g_mock_millis += 100; loop();
  assert(isAlarmOn() && isPumpOn()); // GPIO33 không được tắt còi nữa

  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_mock_millis += 5000; loop();
  assert(systemState == STATE_ALARM_FIRE && !isPumpOn() && !isAlarmOn() && manualPumpStopped && alarmSilenced);
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();
  printf("[PASS] MAN-03: ALARM_FIRE cam bien -> GPIO33 khong tac dung, giu GPIO14 5s tat dong thoi bom & coi\n");

  // MAN-04: Báo cháy thủ công vẫn tự ngắt bơm bảo vệ ở max_pump_duration_sec (60s) và fail-safe sau reset
  resetMcu(true);
  stepSeconds(1);
  g_alarm_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  g_mock_millis += 5000; loop();
  g_alarm_btn_pin = HIGH;
  g_mock_millis += 100; loop();
  assert(manualFireAlarm && isPumpOn());
  stepSeconds(60);
  assert(manualFireAlarm && !isPumpOn() && pumpLimitReached && isAlarmOn());
  resetMcu(false);
  assert(!manualFireAlarm && systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] MAN-04: Bao chay thu cong van ngat bao ve bom 60s & fail-safe OFF khi reset MCU\n");

  printf("\nALL PHASE 1 + PHASE 2 + PHASE 4 + SECURITY + DHT11 + MANUAL BUTTON TESTS PASSED!\n");
  return 0;
}

#endif
