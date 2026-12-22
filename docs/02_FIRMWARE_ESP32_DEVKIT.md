# 02. ESP32-DEVKIT FIRMWARE, STATE MACHINES & HARDWARE SAFETY

_(Streamlined Single-File Arduino Firmware Specification - see MQTT contracts in `docs/01_CONTRACTS_MQTT_AND_FCM.md`)_

---

## 1. Local Safety & Anti-False-Alarm Mechanisms

All sensor reading, hazard confirmation, and buzzer/LED/pump actuation runs locally on **`ESP32-DevKit`** every **1 second** inside a single flat `src/main.cpp` file (zero WiFi/Backend dependency):

1. **5-Sample Averaging & Active-Low Normalization:** Every 1-second tick, ESP32 reads 5 quick `analogRead()` samples per hazard channel (`flame` on `GPIO34` and `gas` MQ-6 on `GPIO32`) and averages them (`0..4095`). Because standard IR flame modules pull `AO` voltage LOW near flame, firmware inverts the flame channel (`4095 - raw`) so **higher value = higher hazard**. Additionally, a **DHT11** on `GPIO4` is sampled every **2 seconds** for ambient `temperature` (°C) and `humidity` (%RH) strictly for environmental monitoring (never triggers alarms).
2. **Gas Heater Warm-up (`mq_warmup` = 60s):** During the first `60 seconds` after boot, the MQ-6 gas heater is unstable. Firmware sets `mq_warmup = true` to **ignore the gas threshold**, while **monitoring the IR flame sensor immediately from second zero**.
3. **Consecutive Cycle Confirmation (`confirm_cycles_n` = 5s default):** A single spike is NOT an alarm. Flame or gas must stay `>= threshold` for `confirm_cycles_n` consecutive seconds to trigger `ALARM_*` (gas `>= gas_threshold` for `WARN_CYCLES = 3s` triggers early `WARNING`). Dropping below threshold immediately resets that channel's breach counter to `0`.
4. **Clear Recovery Hysteresis (`< 0.9 × threshold` for `CLEAR_CYCLES` = 5s):** An active warning or alarm clears back to `NORMAL` only after all channels stay below `90%` of their trigger threshold (`val * 10 < threshold * 9`) continuously for `5 seconds`.

---

## 2. Four-State Fire Detection FSM

```mermaid
stateDiagram-v2
    [*] --> NORMAL: Boot (Pump, Buzzer, LED all OFF)

    NORMAL --> WARNING: Gas >= threshold for 3s
    WARNING --> NORMAL: All channels < 0.9 * threshold for 5s

    NORMAL --> ALARM_FIRE: Flame >= threshold for N cycles (5s)
    WARNING --> ALARM_FIRE: Flame >= threshold for N cycles (5s)

    NORMAL --> ALARM_GAS: Gas >= threshold for N cycles (5s), no flame
    WARNING --> ALARM_GAS: Gas >= threshold for N cycles (5s), no flame

    ALARM_GAS --> ALARM_FIRE: Flame >= threshold for N cycles (5s)
    ALARM_GAS --> NORMAL: All channels < 0.9 * threshold for 5s

    ALARM_FIRE --> NORMAL: All channels < 0.9 * threshold for 5s + pump_hold_sec elapsed
    ALARM_FIRE --> ALARM_GAS: Flame safe + pump_hold_sec elapsed, gas still >= threshold
```

| `system_state`   | Status LED (`GPIO25`) | Buzzer (`GPIO27`)        | Water Pump (`GPIO26`)         | UART2 to `ESP32-CAM` (`P2`) |
| :--------------- | :-------------------- | :----------------------- | :---------------------------- | :-------------------------- |
| **`NORMAL`**     | OFF                   | OFF                      | OFF (unless manual run)       | `STOP` (when leaving alarm) |
| **`WARNING`**    | Slow blink (1 Hz)     | OFF                      | OFF (unless manual run)       | Idle                        |
| **`ALARM_GAS`**  | Fast blink (4 Hz)     | **ON** (unless silenced) | **STRICTLY LOCKED OFF**       | `START`                     |
| **`ALARM_FIRE`** | Solid ON              | **ON** (unless silenced) | **AUTO ON** (with hold/limit) | `START`                     |

---

## 3. Three-Mode Water Pump & Buzzer Control

Instead of a complex multi-cycle rest/lockout state machine, the water pump operates across **3 intuitive modes**:

1. **`PUMP_OFF` (Default at boot):** Relay de-energized (`pump_on = false`).
2. **`PUMP_AUTO` (Automatic Fire Suppression in `ALARM_FIRE`):**
   - Automatically turns ON when entering `ALARM_FIRE` (taking over if a manual run was active).
   - **Post-Fire Hold (`pump_hold_sec`, default `5s`):** Once flame drops `< 0.9 × flame_trigger_level` for `5s`, keeps pumping an extra `pump_hold_sec` seconds to extinguish embers before returning to `PUMP_OFF` and `NORMAL`.
   - **Max Continuous Runtime Cutoff (`max_pump_duration_sec`, default `60s`):** If auto-pump runs continuously for `max_pump_duration_sec` in a single fire without extinguishing it (e.g., empty water tank), firmware cuts off the pump (`pump_limit = true`) to prevent dry-run motor burnout while keeping the buzzer ON. Resets automatically once the fire clears to `NORMAL`.
   - **Operator Manual Stop (`PUMP_OFF` command):** Immediately turns off the pump (`manual_pump_stop = true` for the current alarm; resets if a new alarm occurs or operator sends `PUMP_ON`).
3. **`PUMP_MANUAL` (Timed Remote Test/Control):**
   - Activated by remote `PUMP_ON` with `1 <= duration_sec <= 60` (rejected with `GAS_HAZARD` during `ALARM_GAS`, or `PUMP_LIMIT` if `pump_limit == true`).
   - Counts down locally via `millis()` and shuts off automatically when `duration_sec` expires (even if WiFi disconnects 1 ms later) or immediately if `PUMP_OFF` / `ALARM_GAS` occurs.

**Remote Buzzer Silence (`SILENCE_ALARM`) & Physical Buttons (`GPIO14` / `GPIO33`):**

- **Manual Fire Alarm & Local Stop (`GPIO14`, `PIN_ALARM_BTN`):** Active `LOW` to `GND`, 50 ms debounce, **5-second continuous hold** (fast 8 Hz LED blink while holding):
  - In `NORMAL` / `WARNING`: latches `manual_alarm = true`, enters `ALARM_FIRE` (buzzer + LED + `PUMP_AUTO` ON), publishes `event` with `"trigger_source": "MANUAL_BUTTON"`. Auto-pump `max_pump_duration_sec` motor cutoff still applies.
  - While `manual_alarm == true`: holding 5s clears the latch; if no real flame is present, turns OFF pump & buzzer and returns immediately to `NORMAL` (or `ALARM_GAS` if gas >= threshold) with `"trigger_source": "MANUAL_BUTTON"`.
  - During sensor-triggered `ALARM_FIRE` (or if real flame remains): holding 5s stops **both** pump and buzzer simultaneously (`manualPumpStopped = true`, `alarmSilenced = true`).
  - During `ALARM_GAS`: holding 5s mutes buzzer while keeping water pump strictly OFF.
- **WiFi Config Button (`GPIO33`, `PIN_WIFI_BTN`):** Active `LOW` to `GND`, 50 ms debounce; **hold 5s in `NORMAL` only** to re-open the non-blocking `WiFiManager` AP (`FireDetector-Setup`). No longer silences the buzzer.
- **Remote `SILENCE_ALARM`:** Sets `alarm_silenced = true` (mutes buzzer only; LED and pump continue normally). Auto-unsilences on escalation or return to `NORMAL`.

---

## 4. Configurable Parameters & Hardware Safety

### 4.1. Parameters & Safe Validation Ranges

| Parameter               | Default | Valid Range  | Description                                               |
| :---------------------- | :-----: | :----------: | :-------------------------------------------------------- |
| `flame_trigger_level`   | `2500`  | `500 – 4000` | Flame ADC threshold (`4095 - raw` normalized)             |
| `gas_threshold`         | `2200`  | `300 – 4000` | MQ-6 gas ADC threshold                                    |
| `confirm_cycles_n`      |   `5`   |   `3 – 20`   | Consecutive seconds required to confirm `ALARM_*`         |
| `max_pump_duration_sec` |  `60`   |  `5 – 300`   | Max continuous auto-pump runtime before protective cutoff |
| `pump_hold_sec`         |   `5`   |   `0 – 60`   | Extra seconds to keep pumping after flame clears          |

Fixed constants: `SAMPLE_INTERVAL_MS = 1000`, `WARN_CYCLES = 3`, `CLEAR_CYCLES = 5`, `MQ_WARMUP_SEC = 60`, `BUTTON_DEBOUNCE_MS = 50`, `WATCHDOG_TIMEOUT_SEC = 10`.

### 4.2. Mandatory Hardware Safety Rules & GPIO Pinout

1. **Fail-Safe Boot:** Very first lines of `setup()` MUST drive `GPIO26` (Pump), `GPIO27` (Buzzer), and `GPIO25` (LED) to `OFF` before doing anything else. Never restore pump-ON state from NVS after reboot.
2. **Hardware Watchdog:** Enable 10-second ESP32 Task Watchdog Timer so any firmware hang resets cleanly into safe OFF state.
3. **ADC1 Only & Power Isolation:** Wire all analog sensors exclusively to `ADC1` (`GPIO32–GPIO39`, never `ADC2` which conflicts with WiFi). Step `5V` MQ-6 `AO` pin down to `<= 3.3V` via resistive divider (`10kΩ + 20kΩ`). Power the DC water pump from a **separate 5–12V supply** (common `GND` only, with `1N4007` flyback diode across pump terminals).

| Function                    | ESP32-DevKit Pin  | Mode           | Notes                                                       |
| :-------------------------- | :---------------: | :------------- | :---------------------------------------------------------- |
| Flame Sensor (`AO`)         |     `GPIO34`      | `INPUT` (ADC1) | Input-only; powered at `3.3V`, active-low inverted in code  |
| MQ-6 Gas Sensor (`AO`)      |     `GPIO32`      | `INPUT` (ADC1) | Feed via `<= 3.3V` voltage divider                          |
| DHT11 Temp & Humidity       |     `GPIO4`       | 1-Wire Digital | Powered at `3.3V`; sampled every `2s` (ambient monitoring only) |
| Water Pump Relay            |     `GPIO26`      | `OUTPUT`       | Glitch-free boot pin + external `10kΩ` pull resistor to OFF |
| Audible Buzzer              |     `GPIO27`      | `OUTPUT`       | Drive via NPN/MOSFET transistor                             |
| Warning Status LED          |     `GPIO25`      | `OUTPUT`       | Series `220Ω–330Ω` resistor                                 |
| System / Network LED        |     `GPIO2`       | `OUTPUT`       | Built-in blue LED (AP / Warmup / Offline / Online indicator)|
| WiFi Setup Pushbutton       |     `GPIO33`      | `INPUT_PULLUP` | Active `LOW` to `GND`; hold 5s in `NORMAL` to open AP       |
| Manual Fire / Stop Button   |     `GPIO14`      | `INPUT_PULLUP` | Active `LOW` to `GND`; hold 5s to activate/stop alarm+pump  |
| UART2 to `ESP32-CAM` (`P2`) | `GPIO17`/`GPIO16` | `TX2` / `RX2`  | Optional Phase 5 (`115200 8N1`, common `GND`)               |
