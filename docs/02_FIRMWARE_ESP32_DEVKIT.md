# 02. ESP32-DEVKIT FIRMWARE, STATE MACHINES & HARDWARE SAFETY

_(Extracted verbatim in logic from `SYSTEM_DESIGN.md` — Section 7, Sections 8.1–8.2, Section 13.1, Appendix B; see MQTT/JSON contracts in `docs/01_CONTRACTS_MQTT_AND_FCM.md` and Camera UART protocol in `docs/03_FIRMWARE_ESP32_CAM_P2.md`)_

---

## 7. Fire Detection Workflow

All detection, confirmation, and protective actuation logic specified in this section executes locally on **`ESP32-DevKit`**.

### 7.1. Six Distinct Conceptual and Data State Levels

The architecture strictly separates 6 conceptual levels so transient sensor noise, confirmed physical hazards, and push delivery states are never conflated:

| Level / Concept                                           | Exact System Definition                                                                                                                  | System Consequence                                                                                                                                            |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Invalid Sensor Reading (Sensor Fault)**              | ADC reading stuck at dead-band rails (`0` or `4095`) continuously for `>= FAULT_CYCLES` (10 cycles = 10s) due to open/shorted wiring     | Exclude that sensor from threshold evaluation, reset its consecutive counter to `0`, emit `null` in `telemetry`, and append its fault code to `faults`        |
| **2. Abnormal Sensor Reading**                            | A single valid filtered sample exceeding the configured threshold. **A single threshold breach is NOT a fire**                           | Do NOT change FSM state, trigger alarms, or publish `event`; ONLY increment that sensor's consecutive-breach counter                                          |
| **3. Developing Hazard (`WARNING`)**                      | Smoke or gas stays above threshold continuously for `WARN_CYCLES` (3 cycles = 3s), while flame and gas have not yet reached alarm confirm| Open new incident (`status = OPEN`, `severity = WARNING`), slow-blink warning LED, publish `event` for early warning; **buzzer OFF, water pump OFF**          |
| **4. Confirmed Hazard (`ALARM_FIRE` / `ALARM_GAS`)**      | Flame sensor (or gas sensor) stays above threshold continuously for **`confirm_cycles_n` cycles** (default 5 cycles = 5s)                | Confirm alarm (`severity = ALARM`): turn buzzer ON + LED pattern active, send UART capture command; **activate water pump ONLY in `ALARM_FIRE`**              |
| **5. Notification Delivery (`Notification Status`)**      | Per-user FCM delivery state (`PENDING` → `SENT` / `FAILED`) stored in the `notifications` outbox table                                   | Completely decoupled from physical suppression: even if `FAILED`, local buzzer and water pump continue operating normally                                     |
| **6. Incident Lifecycle (`Incident Lifecycle`)**          | Incident record state from the moment the FSM leaves `NORMAL` (`OPEN`) until safe readings hold through cooldown (`CLOSED`)              | Tracked by `event_id` on ESP32 and synchronized to the `incidents` table in PostgreSQL                                                                        |

### 7.2. Anti-False-Alarm Mechanisms

1. **Input Signal Noise Filtering (Trimmed Mean):** Every 1-second cycle, ESP32 reads 5 back-to-back ADC samples spaced 10 ms apart per sensor, discards the single highest and single lowest values, and averages the middle 3 samples (trimmed mean) to reject electromagnetic spikes (especially during pump relay switching).
2. **Gas Sensor Heater Warm-up (`mq_warmup`):** During the first `MQ_WARMUP_SEC` (60 seconds after power-on), MQ-2 and MQ-6 semiconductor heaters have unstable resistance and output false high spikes. ESP32 MUST set `mq_warmup = true` to **bypass smoke and gas threshold checks**, while **continuing normal infrared flame sensor monitoring** (guaranteeing immediate detection and suppression if real fire occurs right after boot).
3. **Multi-Cycle Consecutive Confirmation (`confirm_cycles_n`):** Transient sunlight glints, brief lighter flicks, or noise bursts shorter than `N` seconds immediately reset the consecutive counter to `0` on the very first cycle that drops below threshold, preventing false alarms or accidental pumping.
4. **Recovery Hysteresis (`0.9 × threshold` + `CLEAR_CYCLES`):** To prevent state chattering when readings hover near threshold, a sensor channel is considered "returned to safe level" ONLY after staying **strictly below `90%` of its trigger threshold** continuously for `CLEAR_CYCLES` (5 cycles = 5 seconds).

### 7.3. Fire Detection Finite State Machine and Hazard Recovery

```mermaid
stateDiagram-v2
    [*] --> NORMAL: Boot (Pump relay, buzzer, LED all OFF)

    NORMAL --> WARNING: Smoke or gas >= threshold for WARN_CYCLES (3s)
    WARNING --> NORMAL: All channels < 0.9 * threshold for CLEAR_CYCLES (5s)

    NORMAL --> ALARM_FIRE: Flame >= threshold for N cycles (5s)
    WARNING --> ALARM_FIRE: Flame >= threshold for N cycles (5s)
    NORMAL --> ALARM_GAS: Gas >= threshold for N cycles (5s), no flame
    WARNING --> ALARM_GAS: Gas >= threshold for N cycles (5s), no flame

    ALARM_GAS --> ALARM_FIRE: Flame >= threshold for N cycles (5s)

    ALARM_FIRE --> ALARM_GAS: Flame safe + pump_hold_sec elapsed, gas still high
    ALARM_FIRE --> WARNING: Flame safe + pump_hold_sec elapsed, smoke still high (gas low)
    ALARM_FIRE --> COOLDOWN: Flame safe + pump_hold_sec elapsed, all channels safe

    ALARM_GAS --> COOLDOWN: Gas < 0.9 * threshold for CLEAR_CYCLES (5s), smoke/flame safe

    COOLDOWN --> ALARM_FIRE: Flame re-ignites >= threshold for N cycles
    COOLDOWN --> ALARM_GAS: Gas re-escalates >= threshold for N cycles (no flame)
    COOLDOWN --> WARNING: COOLDOWN_SEC elapsed while smoke still >= threshold
    COOLDOWN --> NORMAL: COOLDOWN_SEC (60s) elapsed with all channels safe (Close incident)
```

**Per-State Behavior Matrix:**

| FSM State        | Warning LED | Audible Buzzer              | Automatic Pump                | Camera UART Command (`P2`)                           | `incident_type` & Incident Lifecycle Rules                                           |
| :--------------- | :---------- | :-------------------------- | :---------------------------- | :--------------------------------------------------- | :----------------------------------------------------------------------------------- |
| **`NORMAL`**     | OFF         | OFF                         | OFF                           | Idle                                                 | No open incident                                                                     |
| **`WARNING`**    | Slow blink  | OFF                         | OFF                           | Idle _(send `STOP` if stepping down from `ALARM_FIRE`)_ | Open incident (`WARNING`); `FIRE` if smoke/flame triggered, `GAS_LEAK` if gas-only   |
| **`ALARM_GAS`**  | Fast blink  | **ON** (unless silenced)    | **LOCKED OFF**                | `START:<event_id>`                                   | Escalate `severity = ALARM`                                                          |
| **`ALARM_FIRE`** | Solid ON    | **ON** (unless silenced)    | **ACTIVE** (per Section 8.2)  | `START:<event_id>`                                   | Escalate `severity = ALARM`, force `incident_type = FIRE` (NEVER downgrade to `GAS_LEAK`) |
| **`COOLDOWN`**   | OFF         | OFF                         | OFF                           | `STOP`                                               | Keep same `event_id` open for 60s to group flare-ups into a single incident          |

**Hazard Clearance & Post-Fire Sequence:**

1. While in `ALARM_FIRE`, once the flame sensor drops below `0.9 × flame_trigger_level` continuously for `CLEAR_CYCLES` (5 seconds), firmware **MUST NOT shut off the pump immediately**; it MUST keep pumping for an additional `pump_hold_sec` (default 10 seconds) to extinguish embers and compensate for water mist obscuring the IR sensor.
2. Once `pump_hold_sec` elapses:
   - If all sensor channels are below `0.9 × threshold`, ESP32 turns off the pump, turns off buzzer/LED, sends `UART: STOP` to `ESP32-CAM`, and enters `COOLDOWN` (publishing `event` with `last_state = COOLDOWN`).
   - If flame is clear and gas is safe, but smoke remains above threshold, ESP32 turns off the pump and buzzer (switching LED to slow blink), **MUST also send `UART: STOP` to `ESP32-CAM`** to halt burst capture, and transitions to `WARNING`.
3. During `COOLDOWN_SEC` (60 seconds), if flame or gas breaches threshold again for `N` consecutive cycles, the FSM re-enters `ALARM_FIRE` / `ALARM_GAS` under the **same `event_id`** and increments `alarm_seq` by 1. If all readings remain safe throughout the 60-second cooldown (or drop directly from `WARNING` to safe for `CLEAR_CYCLES`), the FSM returns to `NORMAL` and publishes a closing `event` (`closed = true`, `close_reason = "RECOVERED"`).

### 7.4. Configurable Parameters and Hardcoded Safety Constants

**Remotely Configurable Parameters (`ADMIN` only)** — strictly validated/clamped on BOTH Backend and ESP32:

| Parameter               | Default | Valid Range  | Description                                                                |
| :---------------------- | :-----: | :----------: | :------------------------------------------------------------------------- |
| `flame_trigger_level`   | `2500`  | `500 – 4000` | Flame sensor trigger threshold (normalized 12-bit ADC)                     |
| `smoke_threshold`       | `2000`  | `300 – 4000` | MQ-2 smoke sensor trigger threshold                                        |
| `gas_threshold`         | `2200`  | `300 – 4000` | MQ-6 gas sensor trigger threshold                                          |
| `confirm_cycles_n`      |   `5`   |   `3 – 20`   | Consecutive 1-second cycles required to confirm `ALARM_*`                  |
| `max_pump_duration_sec` |  `60`   |  `5 – 300`   | Maximum continuous runtime per automatic pump cycle (seconds)              |
| `pump_hold_sec`         |  `10`   |   `0 – 60`   | Post-fire hold pump duration after flame clears (seconds)                  |

**Immutable Firmware Safety Constants** (MUST NOT be remotely modifiable):

- `SAMPLE_PERIOD_SEC = 1` (sensor polling interval), `WARN_CYCLES = 3`, `CLEAR_CYCLES = 5`, `FAULT_CYCLES = 10`.
- `MQ_WARMUP_SEC = 60` (MQ-2/MQ-6 heater warm-up window), `COOLDOWN_SEC = 60` (re-ignition watch window).
- `PUMP_REST_SEC = 10` (pump cooling rest interval between cycles), `PUMP_MAX_CYCLES = 3` (maximum 3 automatic pump cycles per incident before entering `LOCKOUT`).
- `MANUAL_PUMP_MAX_SEC = 60` (max duration for a single manual `PUMP_ON` command), `OVERRIDE_HOLD_SEC = 60` (automatic-pump suppression window after manual `PUMP_OFF`), `CMD_TTL_SEC = 10`.

### 7.5. Fire Detection and Suppression Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant S as Sensors
    participant E as ESP32-DevKit
    participant A as Buzzer / LED / Pump
    participant C as ESP32-CAM (P2)
    participant M as Mosquitto
    participant B as Backend
    participant DB as PostgreSQL
    participant F as FCM HTTP v1 API

    loop Every 1 second
        S->>E: Read 5 ADC samples, trimmed-mean filter, check stuck-at-rail fault
        E->>E: Compare thresholds and update consecutive breach counters
    end
    Note over E: Cycles 1..N-1 above threshold only increment counter (NO alarm yet)
    E->>E: Cycle N confirms ALARM_FIRE, opens incident (event_id, rev=1, alarm_seq=1)
    E->>A: Turn ON Buzzer + Solid LED + Activate Pump Relay
    E->>C: UART START:{event_id} (non-blocking)
    E->>M: Publish event (rev=1, QoS 1) & telemetry (STATE_CHANGE)
    Note over E,A: Network loss after this point has ZERO impact on local Buzzer & Pump
    M->>B: Forward event (rev=1)
    B->>DB: Transaction: Upsert incidents + Insert notifications (PENDING)
    B->>F: Background job sends Web Push to React PWA (decoupled from MQTT loop)
    loop While incident remains active
        E->>M: Publish telemetry every 1s (live readings & actuator state)
        Note over E: Sustained high readings do NOT increment alarm_seq -> NO duplicate FCM
    end
    E->>E: Flame < 0.9*threshold for CLEAR_CYCLES (5s) -> hold pump for pump_hold_sec (10s)
    E->>A: Turn OFF Pump, turn OFF Buzzer/LED -> enter COOLDOWN (60s)
    E->>C: UART STOP
    E->>M: Publish event (rev=2, last_state=COOLDOWN)
    E->>E: 60s safe COOLDOWN completes -> return to NORMAL, close incident
    E->>M: Publish event (rev=3, closed=true, close_reason=RECOVERED)
    M->>B: Forward closing event
    B->>DB: Transaction: Update incidents (CLOSED) + Insert INCIDENT_CLOSED notification
    B->>F: Background job sends incident resolved Web Push
```

---

## 8. Pump and Actuator Control Workflow (Sections 8.1 & 8.2)

### 8.1. Authorization and Edge Preconditions

| Action                              | `OPERATOR` | `ADMIN` | Mandatory Preconditions for Execution on `ESP32-DevKit`                                                                                |
| :---------------------------------- | :--------: | :-----: | :------------------------------------------------------------------------------------------------------------------------------------- |
| **Manual Pump On (`PUMP_ON`)**      |  Allowed   | Allowed | Device is `ONLINE`; `system_state != ALARM_GAS`; pump FSM is NOT in `LOCKOUT`; `1 <= duration_sec <= 60`; command is not expired       |
| **Manual Pump Off (`PUMP_OFF`)**    |  Allowed   | Allowed | **Always accepted** (stopping water discharge is a fail-safe action when personnel are on-site)                                        |
| **Silence Buzzer (`SILENCE_ALARM`)**|  Allowed   | Allowed | Device is currently in `ALARM_FIRE` or `ALARM_GAS` (otherwise rejected with `NOT_IN_ALARM`)                                            |
| **Physical Silence Button**         | On-device  |On-device| Direct GPIO interrupt/poll on ESP32 during `ALARM_*`, zero network dependency                                                          |
| **Update Thresholds / Pump Config** |   Denied   | Allowed | All fields fall within the valid numeric bounds specified in Section 7.4                                                               |

**Hard Remote-Control Safety Boundaries:** Remote users **CANNOT** disable the local fire detection state machine, **CANNOT** force the water pump ON during a gas leak (`ALARM_GAS`), and **CANNOT** turn the pump ON indefinitely (every `PUMP_ON` command MUST carry `duration_sec <= 60` enforced locally via ESP32 `millis()` countdown).

> [!IMPORTANT]
> **Command Expiration (`expires_at`) Check on ESP32 (from Section 8.3):** Backend sets `expires_at = issued_at + 10s`. If ESP32 has a valid NTP clock (`epoch > 1700000000`), ESP32 MUST reject any command where `now > expires_at` (`EXPIRED`). If ESP32 is running in an isolated lab LAN without Internet/NTP (`epoch <= 1700000000`), ESP32 MUST skip the `expires_at` timestamp comparison (because `clean_session = true` plus Backend's `ONLINE` check already prevent stale queued commands), ensuring manual control remains fully demonstrable offline.

### 8.2. Unified 7-State Pump Finite State Machine (Automatic & Manual)

To eliminate race conditions between automatic fire suppression and manual remote commands, firmware MUST govern the pump relay through **one unified 7-state FSM**:

```mermaid
stateDiagram-v2
    [*] --> IDLE: Boot (Relay OFF)

    IDLE --> MANUAL_RUNNING: Valid PUMP_ON received (runs for duration_sec)
    MANUAL_RUNNING --> IDLE: duration_sec elapsed OR PUMP_OFF received OR entered ALARM_GAS
    MANUAL_RUNNING --> AUTO_RUNNING: ALARM_FIRE confirmed (auto suppression takes over)

    IDLE --> AUTO_RUNNING: Entered ALARM_FIRE (cycle_count = 1)
    AUTO_RUNNING --> AUTO_HOLD: Flame safe (hold for pump_hold_sec)
    AUTO_HOLD --> AUTO_RUNNING: Flame re-ignites during hold
    AUTO_HOLD --> IDLE: pump_hold_sec elapsed (flame out)

    AUTO_RUNNING --> AUTO_REST: Reached max_pump_duration_sec while flame persists
    AUTO_REST --> AUTO_RUNNING: PUMP_REST_SEC (10s) elapsed, flame persists, cycle_count < 3
    AUTO_REST --> LOCKOUT: Completed all 3 max cycles while flame persists (emit PUMP_LIMIT)
    AUTO_REST --> IDLE: Flame cleared during rest

    AUTO_RUNNING --> IDLE: Transitioned to ALARM_GAS or NORMAL
    AUTO_HOLD --> IDLE: Transitioned to ALARM_GAS or NORMAL

    AUTO_RUNNING --> OVERRIDE_HOLD: User sent PUMP_OFF command
    AUTO_HOLD --> OVERRIDE_HOLD: User sent PUMP_OFF command
    AUTO_REST --> OVERRIDE_HOLD: User sent PUMP_OFF command
    OVERRIDE_HOLD --> AUTO_RUNNING: OVERRIDE_HOLD_SEC (60s) elapsed while still in ALARM_FIRE (or PUMP_ON received)
    OVERRIDE_HOLD --> IDLE: Flame cleared or incident closed

    LOCKOUT --> IDLE: Current incident closed (returned to NORMAL)
```

- **Relay Energized States (`pump_on = true`):** Strictly `MANUAL_RUNNING`, `AUTO_RUNNING`, and `AUTO_HOLD`. All other states MUST de-energize the relay (`pump_on = false`).
- **`OVERRIDE_HOLD` Semantics:** If an on-site operator sends `PUMP_OFF` from React PWA during active fire (e.g., spotting an electrical short or false trigger), ESP32 immediately de-energizes the pump and pauses automatic pumping for `OVERRIDE_HOLD_SEC` (`60 seconds`). If the user sends `PUMP_ON` earlier, or if the flame sensor still confirms `ALARM_FIRE` once 60 seconds expire, automatic suppression resumes so a real fire is never abandoned indefinitely.
- **`LOCKOUT` Semantics:** If the pump completes `3 cycles × max_pump_duration_sec` and flame still persists (e.g., empty water tank or broken pump), ESP32 transitions to `LOCKOUT`, cuts off the relay, and adds `"PUMP_LIMIT"` to `faults` so Backend sends an urgent `DEVICE_FAULT` alert to `ADMIN`s, preventing dry-run motor burnout.
- **Alarm Silence Behavior (`SILENCE_ALARM` & Physical Button):** Sets internal `alarm_silenced = true`, turning off the audible buzzer (`alarm_on = false`) and immediately emitting `telemetry` (`reason = OUTPUT_CHANGE`); warning LEDs and pump state **remain untouched**. The buzzer automatically un-silences (`alarm_silenced = false`) if the incident escalates (`ALARM_GAS` → `ALARM_FIRE`), re-triggers from `COOLDOWN` (`alarm_seq` increments), or a new incident opens.

---

## 13.1. Mandatory Hardware & Firmware Safety Rules

1. **Fail-Safe Boot & Reset Pin State:**
   - During the first few hundred milliseconds of ESP32 power-up or flashing, GPIOs float or emit boot glitches. Hardware MUST use a glitch-free boot pin (`GPIO26`) for the pump relay and fit an external pull-down/pull-up resistor (`10kΩ`) matching the relay module's inactive logic level so **the water pump remains strictly OFF while the MCU resets or boots**.
2. **Zero Unintended Post-Reboot Pump Activation:**
   - Relay output state MUST NEVER be persisted to NVS. MQTT `clean_session = true` discards any stale queued broker commands. After reboot, the pump can ONLY turn on if live flame readings confirm `N` consecutive cycles or a fresh valid `PUMP_ON` arrives.
3. **Hard Runtime Bounds on Every Pump Activation Path:**
   - Automatic pumping is bounded by `max_pump_duration_sec`, `PUMP_REST_SEC` cooling pauses, and hard `LOCKOUT` after 3 cycles.
   - Manual pumping MUST enforce `duration_sec <= 60s` counted down locally via `millis()` on ESP32 (even if WiFi or Backend dies 1 ms after `PUMP_ON`, ESP32 turns the pump off on schedule).
4. **Strict Water-Pump Inhibit on Gas Leaks:**
   - Water cannot extinguish leaking LPG/butane and risks causing electrical shorts/sparks. Whenever in `ALARM_GAS`, both automatic pumping and manual `PUMP_ON` commands MUST be hard-blocked in firmware (`GAS_HAZARD`) and cross-enforced by a PostgreSQL `CHECK` constraint.
5. **Electrical–Water Isolation in Physical Prototype:**
   - Power the DC pump from a dedicated low-voltage DC supply (`5–12V`), **NEVER from the ESP32 `5V`/`3.3V` pins** (share common `GND` only). Install a **flyback diode (`1N4007`)** across pump motor terminals, an **inline overcurrent fuse**, and an external **physical emergency cutoff toggle switch** in series with pump power. Keep the water spray test chamber physically partitioned from electronics enclosures.

---

## Appendix B. Reference Bill of Materials (BOM) & GPIO Pinout

> Verify actual module pinouts and active-high/active-low relay logic with a multimeter before applying power.

### B.1. Reference Bill of Materials (BOM)

| Subsystem             | Recommended Component                                                                               | Mandatory Wiring & Engineering Notes                                                                                                                                             |
| :-------------------- | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Main Controller**   | `ESP32-DevKit-V1` (30-pin or 38-pin)                                                                | Use a high-quality data USB cable or regulated `5V` supply into `VIN`                                                                                                            |
| **Flame Sensor**      | IR Flame Sensor Module (760–1100 nm) with analog `AO` pin                                           | Power from `3.3V` so `AO` stays safely within `0–3.3V` ESP32 ADC range; invert `4095 - raw` in firmware if module outputs active-low voltage near flame                          |
| **Smoke Sensor**      | `MQ-2` Gas/Smoke Module (Analog `AO`)                                                               | Requires stable `5V` heater current; MUST place a **resistive voltage divider** (e.g., `10kΩ` + `20kΩ`) on `AO` to step `5V` peak down to `<= 3.3V` before ESP32 ADC pin         |
| **Gas Sensor**        | `MQ-6` or `MQ-5` Module (LPG/butane selective, Analog `AO`)                                         | **Dedicated gas sensor separate from MQ-2** to distinguish gas-only leaks from smoke/fire; step `AO` down to `<= 3.3V` with a voltage divider just like MQ-2                     |
| **Suppression Pump**  | Mini `5V` or `12V DC` submersible/diaphragm pump + Optocoupler-isolated 1-channel Relay Module      | **Separate DC power rail** from ESP32 `3.3V` (common `GND`); wire `1N4007` flyback diode across motor leads, inline fuse, and physical emergency cutoff switch                   |
| **Local Alarm & UI**  | Active Buzzer (`3.3V/5V` driven via NPN/MOSFET transistor) + Red LED + Momentary Pushbutton         | Wire button between GPIO and `GND` (use internal `INPUT_PULLUP` and 50 ms software debounce)                                                                                     |
| **Camera Node (`P2`)**| `ESP32-CAM` (AI-Thinker OV2640) + `<= 16 GB` MicroSD card (FAT32)                                   | Provide dedicated regulated `5V >= 2A` power to `ESP32-CAM` to prevent brown-out resets during simultaneous WiFi TX and MicroSD writes                                           |

### B.2. ESP32-DevKit GPIO Pin Assignment

All analog sensor inputs **MUST be wired exclusively to `ADC1` (`GPIO32 – GPIO39`)**. **NEVER use `ADC2` pins** because ESP32 `ADC2` hardware conflicts with the WiFi driver.

| Function                        |         ESP32-DevKit Pin           | Mode               | Hardware Safety Notes                                                                              |
| :------------------------------ | :--------------------------------: | :----------------- | :------------------------------------------------------------------------------------------------- |
| Flame Sensor (`AO`)             |              `GPIO34`              | `INPUT` (ADC1_CH6) | Input-only pin; no internal pull-up/pull-down                                                      |
| MQ-2 Smoke Sensor (`AO`)        |              `GPIO35`              | `INPUT` (ADC1_CH7) | Input-only pin; feed through `<= 3.3V` voltage divider                                             |
| MQ-6 Gas Sensor (`AO`)          |              `GPIO32`              | `INPUT` (ADC1_CH4) | Feed through `<= 3.3V` voltage divider                                                             |
| Water Pump Relay Control        |              `GPIO26`              | `OUTPUT`           | Glitch-free at boot; add external `10kΩ` pull resistor holding relay OFF during MCU reset          |
| Audible Buzzer Control          |              `GPIO27`              | `OUTPUT`           | Drive via NPN/MOSFET transistor if buzzer draws `> 15 mA`                                          |
| Warning Status LED              |              `GPIO25`              | `OUTPUT`           | Wire in series with `220Ω – 330Ω` current-limiting resistor                                        |
| Physical Silence Pushbutton     |              `GPIO33`              | `INPUT_PULLUP`     | Active `LOW` when pressed; apply 50 ms software debounce                                           |
| UART2 to `ESP32-CAM` (`P2`)     | `GPIO17` (`TX2`), `GPIO16` (`RX2`) | `UART2`            | Wire `GPIO17` → CAM `GPIO13 (RX)`, `GPIO16` → CAM `GPIO4 (TX)`, and connect common `GND`           |
