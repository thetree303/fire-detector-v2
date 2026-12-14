#ifndef ARDUINO

#include <assert.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// Mock Arduino & ESP-IDF environment so we test src/main.cpp directly end-to-end!
#define OUTPUT       1
#define INPUT        0
#define INPUT_PULLUP 2
#define HIGH         1
#define LOW          0
#define ADC_11db     3
#define ESP_OK       0
#define portNUM_PROCESSORS 2
#define ESP_IDF_VERSION_VAL(maj, min, pat) ((maj << 16) | (min << 8) | (pat))
#define ESP_IDF_VERSION ESP_IDF_VERSION_VAL(4, 4, 7)

static unsigned long g_mock_millis = 0;
static int g_pin_out[40] = {0};
static int g_adc_in[40]  = {0};
static int g_btn_pin     = HIGH;
static char g_last_log[512] = {0};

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

struct SerialMock {
  void begin(unsigned long) {}
  void print(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
  void println(const char* s) { strncpy(g_last_log, s, sizeof(g_last_log) - 1); }
} Serial;

// Include main.cpp directly (skipping missing <Arduino.h> headers via temp include dir)
#include "../src/main.cpp"

static void setNormalizedSensors(int flameNorm, int smokeNorm, int gasNorm) {
  g_adc_in[PIN_FLAME] = 4095 - flameNorm; // Active-low IR flame module
  g_adc_in[PIN_SMOKE] = smokeNorm;
  g_adc_in[PIN_GAS]   = gasNorm;
}

static void resetMcu() {
  g_mock_millis       = 0;
  g_btn_pin           = HIGH;
  systemState         = STATE_NORMAL;
  pumpMode            = PUMP_OFF;
  flameBreach         = smokeBreach = gasBreach = 0;
  flameClear          = smokeClear  = gasClear  = CLEAR_CYCLES;
  mqWarmup            = true;
  alarmSilenced       = false;
  pumpLimitReached    = false;
  manualPumpStopped   = false;
  postFireHolding     = false;
  postFireHoldSec     = 0;
  autoPumpRunSec      = 0;
  lastTelemetryMs     = 0;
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
  // TC-01 & mq_warmup: Trong 60s đầu bỏ qua khói/gas cao nhưng lửa phát hiện ngay từ giây 0
  resetMcu();
  assert(g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL && g_pin_out[PIN_BUZZER] == LOW);
  setNormalizedSensors(100, 3500, 3500);
  stepSeconds(10);
  assert(mqWarmup && systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());

  setNormalizedSensors(3200, 3500, 3500);
  stepSeconds(4);
  assert(systemState == STATE_NORMAL && !isPumpOn());
  stepSeconds(1); // Đủ 5s liên tiếp -> ALARM_FIRE
  assert(systemState == STATE_ALARM_FIRE && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL && g_pin_out[PIN_BUZZER] == HIGH);
  printf("[PASS] TC-01 & mq_warmup: Tu dong bat coi + bom khi chay, bo qua MQ trong 60s dau\n");

  // TC-02: Lửa thoáng qua 2 giây (< 5s) -> Không báo giả
  resetMcu();
  stepSeconds(60); // Qua thời gian warmup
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
  stepSeconds(5); // 5s clear
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(4); // 4s hold đầu vẫn bơm
  assert(systemState == STATE_ALARM_FIRE && isPumpOn());
  stepSeconds(1); // Đủ 5s hold -> tắt bơm, về NORMAL
  assert(systemState == STATE_NORMAL && !isPumpOn() && !isAlarmOn());
  printf("[PASS] TC-03: Giu bom them 5s sau khi tat lua roi tu dong tat ve NORMAL\n");

  // TC-04 & TC-08: Rò rỉ gas -> ALARM_GAS, còi kêu nhưng BƠM KHÓA CỨNG (cả tự động lẫn lệnh từ xa)
  setNormalizedSensors(100, 400, 2900);
  stepSeconds(3);
  assert(systemState == STATE_WARNING && !isPumpOn() && !isAlarmOn());
  stepSeconds(2);
  assert(systemState == STATE_ALARM_GAS && isAlarmOn() && !isPumpOn());
  assert(strcmp(executeRemoteCommand("PUMP_ON", 15, g_mock_millis), "GAS_HAZARD") == 0);
  assert(!isPumpOn());

  // Nhấn nút vật lý tắt còi 60ms -> còi tắt, nếu leo thang sang ALARM_FIRE -> còi tự kêu lại & bật bơm
  g_btn_pin = LOW;
  g_mock_millis += 10; loop();
  g_mock_millis += 60; loop();
  assert(!isAlarmOn() && systemState == STATE_ALARM_GAS);
  g_btn_pin = HIGH;
  setNormalizedSensors(3200, 400, 2900);
  stepSeconds(5);
  assert(systemState == STATE_ALARM_FIRE && isAlarmOn() && isPumpOn());
  printf("[PASS] TC-04, TC-08 & Nut tat coi: Ro gas khoa cung bom, leo thang chay tu bat lai coi & bom\n");

  // TC-05: Bơm tự động chạy quá 60s liên tục -> tự ngắt bảo vệ mô-tơ (pump_limit = true), còi vẫn kêu
  resetMcu();
  setNormalizedSensors(3300, 400, 300);
  stepSeconds(5); // Bắt đầu ALARM_FIRE (autoPumpRunSec = 0)
  assert(isPumpOn() && !pumpLimitReached);
  stepSeconds(59);
  assert(isPumpOn() && !pumpLimitReached);
  stepSeconds(1); // Đủ 60s chạy bơm liên tục
  assert(!isPumpOn() && pumpLimitReached && isAlarmOn());
  printf("[PASS] TC-05: Tu ngat bao ve mo-to bom sau 60s chay lien tuc (pump_limit = true)\n");

  // TC-07: Bật bơm tay từ xa 15s -> tự tắt chính xác bằng millis()
  resetMcu();
  assert(executeRemoteCommand("PUMP_ON", 15, 1200UL) == nullptr);
  assert(isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_ON_LEVEL);
  g_mock_millis = 16199UL; loop();
  assert(isPumpOn());
  g_mock_millis = 16200UL; loop();
  assert(!isPumpOn() && g_pin_out[PIN_PUMP] == PUMP_OFF_LEVEL);
  printf("[PASS] TC-07: Bom tay tu xa hen gio 15s tu ngat chinh xac theo millis()\n");

  printf("\nALL STREAMLINED FIRMWARE TESTS PASSED!\n");
  return 0;
}

#endif
