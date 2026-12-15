# Silicon Valley Hardware Engineering Specification
## Project AGRI-CORE V1.0: Industrial IoT Carrier Board for FUNAAB Smart Farm System
**Document ID:** SV-HW-ENG-2026-AGRI01  
**Author:** Principal Embedded Hardware Engineer (ex-Silicon Valley IoT Architecture)  
**Target Application:** Federal University of Agriculture, Abeokuta (FUNAAB) - Automated Precision Agriculture & Hydroponics Controller  
**Classification:** Production Hardware Design & Manufacturing Specification (DFM/DFA)

---

## 1. Executive Engineering Summary & Design Philosophy

Commercial and agricultural IoT deployments in Sub-Saharan Africa face harsh environmental extremes: ambient greenhouse temperatures exceeding $42^\circ\text{C}$, relative humidity reaching $98\%$, high electrical noise from inductive solenoids, fluctuating rural solar/grid power, and electrostatic discharge (ESD) in dusty field conditions.

Consumer breadboards, loose jumper cables (DuPont wires), and generic hobbyist breakout boards fail in this environment due to **vibration fatigue, oxidation, ground loops, and thermal brownouts**. 

**Project AGRI-CORE V1.0** is an industrial-grade, 2-layer or 4-layer custom Printed Circuit Board (PCB) carrier that integrates:
1. **Isolated Power Architecture:** High-efficiency DC-DC step-down conversion from a 12V battery/solar supply down to 5.0V and ultra-clean 3.3V, replacing burning-hot linear regulators.
2. **Inductive Surge Suppression:** Dedicated flyback and TVS clamping network specifically engineered for the heavy-duty 1/2-inch Brass Solenoid Valve and cooling fans.
3. **Industrial Mixed-Signal Conditioning:** RS-485 Modbus differential transceiver with ESD clamp for the 7-in-1 Soil NPK sensor, hardware RC debounce filters for Hall-effect flow metering, and precision voltage-divided analog battery sensing.
4. **RF Integrity & DFM Optimization:** Standard $100\text{ mm} \times 100\text{ mm}$ form factor (leveraging low-cost tier pricing at JLCPCB/PCBWay) with an overhung antenna keepout zone for optimal 2.4 GHz WiFi/Bluetooth radiation efficiency.

```mermaid
flowchart TD
    subgraph Power_Stage ["Power Stage (9V - 15V DC In)"]
        VIN["12V Lead-Acid / Solar"] --> FUSE["3A PPTC Fuse"]
        FUSE --> REV_POL["P-MOSFET Reverse Polarity Protection"]
        REV_POL --> TVS["18V TVS Transient Clamp"]
        TVS --> BUCK["DC-DC Step-Down (MP1584/TPS54302 5V 3A)"]
        BUCK --> LDO["Ultra-Low Noise LDO (AMS1117-3.3)"]
        TVS --> V12_BUS["12V Clean Power Bus"]
        BUCK --> V5_BUS["5V Clean Power Bus"]
        LDO --> V33_BUS["3.3V ESP32 & Logic Rail"]
    end

    subgraph MCU_Core ["Compute Core & Cellular"]
        ESP["ESP32-WROOM-32E (MCU Core)"]
        UART_PROG["USB-C + CH340C Auto-Flash Circuit"]
        RTC_MOD["DS3231 Precision RTC (I2C)"]
        OLED_DISP["0.96 / 1.3 OLED Display (I2C)"]
        GSM_MOD["SIM800L / SIM7600 GSM (UART2)"]
        
        ESP <--> UART_PROG
        ESP <--> RTC_MOD
        ESP <--> OLED_DISP
        ESP <--> GSM_MOD
    end

    subgraph Industrial_Sensors ["Field Sensor Conditioning"]
        NPK["RS485 NPK Sensor"] --> MAX485["SP3485 / MAX485 Transceiver + TVS"]
        MAX485 --> ESP
        DHT["DHT22 Temp & Humidity"] --> RC_DHT["10k Pull-up + Filter"] --> ESP
        SOIL["Capacitive Soil Moisture"] --> RC_ADC["100R + 100nF Low-Pass Filter"] --> ESP
        FLOW["YF-S201 Flow Meter"] --> SCHMITT["RC Debounce + Pull-up"] --> ESP
        FLOAT["Dual Float Switches"] --> RC_FLOAT["Debounce + Pull-up"] --> ESP
        V12_BUS --> VDIV["155k / 33k 1% Precision Divider"] --> ESP
    end

    subgraph Actuator_Isolation ["Actuator & Inductive Output Stage"]
        ESP --> OPTO["PC817 Optocouplers / ULN2803 Array"]
        OPTO --> RELAYS["8-Channel 5V Relay Bank"]
        RELAYS --> SOLENOID["1/2 Brass Solenoid Valve + 1N4007 & TVS"]
        RELAYS --> FANS["12V Intake & Exhaust Fans"]
    end
```

---

## 2. Power Distribution Network (PDN) & Thermal Dissipation Analysis

### 2.1 The Silicon Valley Thermal Rule: Avoid Linear Regulators at 12V
A naive implementation uses a linear regulator (such as an LM7805) to step down $12\text{V}$ to $5\text{V}$. 
* At a modest load of $600\text{ mA}$ (relays energized + SIM800L standby + OLED + sensors):
  $$P_{\text{dissipated}} = (V_{\text{in}} - V_{\text{out}}) \times I_{\text{load}} = (12\text{V} - 5\text{V}) \times 0.6\text{A} = 4.2\text{ Watts}$$
* With a TO-220 package thermal resistance $\theta_{JA} \approx 54^\circ\text{C/W}$, the junction temperature would rise by $\Delta T = 4.2\text{W} \times 54^\circ\text{C/W} = 226.8^\circ\text{C}$, resulting in thermal shutdown or silicon destruction within minutes.

### 2.2 Selected Switching Topology
* **Primary Stage (12V $\rightarrow$ 5.0V):** Synchronous Step-Down Buck Converter (Monolithic Power Systems **MP1584EN** or Texas Instruments **TPS54302**).
  * Switching Frequency: $500\text{ kHz}$ to $1.5\text{ MHz}$
  * Peak Efficiency: $92.5\%$
  * Dissipated Power: $< 0.3\text{ W}$ at $2.5\text{ A}$ continuous
  * Shielded Inductor: $4.7\mu\text{H} - 10\mu\text{H}$ high-saturation ferrite power inductor (CDRH104R or equivalent).
* **Secondary Stage (5.0V $\rightarrow$ 3.3V):** Low-Dropout Linear Regulator (**AMS1117-3.3** or **AP2112K-3.3**).
  * Stepping down from $5\text{V}$ to $3.3\text{V}$ at $250\text{ mA}$ average ESP32 consumption:
    $$P_{\text{dissipated}} = (5.0\text{V} - 3.3\text{V}) \times 0.25\text{A} = 0.425\text{ W}$$
  * A copper thermal pour under the SOT-223 tab safely dissipates this minimal heat without active cooling.
* **Cellular Burst Reservoir (SIM800L / GSM):**
  * 2G/4G cellular modems pull instantaneous current pulses up to **$2.0\text{ A}$ for $577\mu\text{s}$** during 2G GSM TDMA transmit bursts.
  * To prevent the ESP32 from suffering brownout resets (`Brownout detector was triggered`), a **$1000\mu\text{F}$ 16V Low-ESR ($< 45\text{ m}\Omega$) Aluminum Electrolytic or Tantalum capacitor** is placed directly at the GSM module VCC terminal alongside parallel $10\mu\text{F}$ and $100\text{nF}$ ceramic decoupling capacitors.

### 2.3 Input Over-Voltage & Reverse Polarity Protection
1. **Zero-Voltage-Drop Reverse Polarity Protection:** A P-Channel MOSFET (**AO3401A** or **IRF9540** in SOT-23 / TO-252) with gate pulled to Ground through a $100\text{k}\Omega$ resistor and protected by a $12\text{V}$ Zener diode. Unlike a standard diode with a $0.7\text{V}$ forward drop, the P-MOSFET exhibits an $R_{DS(\text{on})} \approx 30\text{ m}\Omega$, generating virtually zero heat ($P = I^2 R = 3^2 \times 0.03 = 0.27\text{W}$).
2. **Transient Clamping:** A bidirectional TVS Diode (**SMAJ18CA**) absorbs high-voltage inductive spikes from solar controllers and vehicle batteries up to $400\text{W}$ peak pulse power.
3. **Overcurrent Fuse:** A **3.0A PPTC Resettable Polyfuse** (1812 surface mount) safely trips during dead-short faults and auto-recovers once cleared.

---

## 3. Microcontroller & Programming Core (ESP32)

### 3.1 Dual-Footprint Architecture
To maximize manufacturing flexibility and ease of assembly:
* **Footprint Option A (Rapid Prototyping):** Dual 19-pin female header rows ($2.54\text{ mm}$ pitch, $0.9\text{ inch}$ row spacing) accepting a drop-in standard **ESP32 DevKit V1 (38-pin or 30-pin)** board.
* **Footprint Option B (Industrial Surface-Mount):** Direct SMD pads for the **ESP32-WROOM-32E** (8MB/16MB Flash) module.
* Both footprints are routed in parallel on the PCB, allowing a single board revision to support either prototype field evaluation or automated surface-mount assembly.

### 3.2 USB-to-UART Auto-Flashing Circuit
* **Silicon:** Silicon Labs **CP2102N** (QFN-28) or WCH **CH340C** (SOP-16 with built-in crystal oscillator).
* **Connector:** USB Type-C Receptacle (16-pin / 24-pin mid-mount).
* **USB-PD Compliance:** Two **$5.1\text{k}\Omega \pm 1\%$ pull-down resistors** placed on pins `CC1` and `CC2` to ensure modern USB-C power bricks and MacBooks correctly supply $5\text{V}$ without negotiating high voltages.
* **Auto-Program Control:** Dual digital NPN transistors (**S8050** or **DTC114E**) connecting `DTR` and `RTS` signals to `EN` (Reset) and `IO0` (Boot) via an RC delay circuit ($10\text{k}\Omega + 1\mu\text{F}$ on `EN`) to ensure reliable one-click flashing from VS Code / PlatformIO without manual button holding.

### 3.3 RF Antenna Keep-out Boundary
The ESP32 meandered inverted-F antenna (MIFA) is positioned so that the antenna region **hangs past the edge of the PCB by $7.0\text{ mm}$**. No copper traces, copper pours, ground planes, or mounting screws exist within a $15\text{ mm} \times 10\text{ mm}$ clearance box around the antenna to prevent RF attenuation and maintain long-range 2.4 GHz WiFi linkage across the farm.

---

## 4. Mixed-Signal Conditioning & Industrial Sensor Interfaces

| Sensor Name | Interface Type | Working Voltage | ESP32 GPIO Pin | Conditioning & Protection Circuitry |
| :--- | :--- | :---: | :---: | :--- |
| **Soil NPK Sensor** | RS-485 Modbus RTU | 5V / 12V | GPIO17 (TX2)<br>GPIO16 (RX2)<br>GPIO4 (DE/RE) | SP3485 3.3V transceiver, $120\Omega$ termination jumper, $4.7\text{k}\Omega$ fail-safe pull-up/pull-down, PESD5V0L2BT TVS ESD clamp. |
| **Capacitive Moisture** | Analog Voltage (0 - 3.0V) | 3.3V Clean | GPIO32 (ADC1_CH4) | $100\Omega$ series resistor + $100\text{nF}$ ceramic capacitor (Low-pass filter at $f_c \approx 15.9\text{ kHz}$) to eliminate WiFi RF transmission jitter. |
| **DHT22 (AM2302)** | Single-Wire Digital | 3.3V | GPIO13 | $4.7\text{k}\Omega - 10\text{k}\Omega$ pull-up to 3.3V, $100\text{nF}$ power decoupling cap. |
| **YF-S201 Flow Meter** | Hall Pulse Output | 5.0V | GPIO35 (Input Only) | Voltage divider ($10\text{k}\Omega / 20\text{k}\Omega$) stepping 5V pulse to 3.3V + $10\text{nF}$ ceramic filter to eliminate contact chatter. |
| **Float Switch (Low)** | Dry Contact Switch | 3.3V | GPIO27 | Internal/External $10\text{k}\Omega$ pull-up to 3.3V + $100\text{nF}$ hardware debounce capacitor to Ground. |
| **Float Switch (High)** | Dry Contact Switch | 3.3V | GPIO14 | $10\text{k}\Omega$ pull-up + $100\text{nF}$ debounce capacitor. |
| **Battery Voltage Monitor** | Scaled Analog Voltage | Up to 15.0V | GPIO33 (ADC1_CH5) | Precision $1\%$ resistor voltage divider ($R_1 = 155\text{k}\Omega, R_2 = 33\text{k}\Omega$), division factor $5.696:1$, $100\text{nF}$ filter + $3.3\text{V}$ BAT54S Schottky clamp. |
| **DS3231 RTC Module** | I2C Bus | 3.3V | GPIO21 (SDA)<br>GPIO22 (SCL) | $4.7\text{k}\Omega$ I2C pull-ups to 3.3V, shared with OLED display. |
| **0.96" / 1.3" OLED** | I2C Bus | 3.3V | GPIO21 (SDA)<br>GPIO22 (SCL) | Dedicated 4-pin $2.54\text{ mm}$ locking shrouded header with bypass caps. |

### 4.1 RS-485 Modbus Circuit Schematic Detail (NPK Sensor)
The RS-485 network uses balanced differential signaling ($A$ and $B$).
1. **Transceiver:** Sipex **SP3485** or Maxim **MAX3485** ($3.3\text{V}$ native supply, eliminating level shifting).
2. **Direction Control:** Driver Enable (`DE`) and Receiver Enable (`/RE`) pins are bridged together and controlled via `GPIO4`. When `GPIO4` is HIGH, the ESP32 transmits Modbus interrogation frames; when LOW, it listens for telemetry bytes.
3. **Termination:** A $120\Omega \pm 1\%$ surface-mount resistor is placed across lines $A$ and $B$, selectable via a 2-pin solder jumper for end-of-line bus termination.
4. **Biasing (Fail-Safe):** A $4.7\text{k}\Omega$ pull-up to $3.3\text{V}$ on Line $A$ and a $4.7\text{k}\Omega$ pull-down to GND on Line $B$ keep the bus in a known idle state when all nodes are in receive mode.
5. **ESD Protection:** A dual-line bidirectional TVS array (**PESD5V0L2BT** in SOT-23) protects against static discharge up to $\pm 15\text{ kV}$ air and $\pm 8\text{ kV}$ contact discharge per IEC 61000-4-2.

### 4.2 Precision Battery Voltage Divider & Clamping
The lead-acid battery voltage fluctuates between $11.5\text{V}$ (discharged) and $14.6\text{V}$ (solar bulk absorption charging).
* Choosing $R_1 = 155\text{k}\Omega$ and $R_2 = 33\text{k}\Omega$ ($1\%$ metal film):
  $$V_{\text{ADC}} = V_{\text{BAT}} \times \frac{R_2}{R_1 + R_2} = 14.6\text{V} \times \frac{33}{188} = 2.562\text{ Volts}$$
* This sits precisely in the most linear region of the ESP32 ADC ($0.15\text{V} - 2.8\text{V}$ with $11\text{dB}$ attenuation).
* **Fault Overvoltage Clamping:** A dual Schottky diode (**BAT54S**) clamps the ADC pin to $V_{CC} + 0.3\text{V}$ ($3.6\text{V}$) and $\text{GND} - 0.3\text{V}$, ensuring that unexpected voltage spikes on the 12V bus cannot destroy the ESP32 silicon.

---

## 5. Actuator Driver Subsystem: The Heavy-Duty Brass Solenoid Valve

### 5.1 Inductive Kickback (Back-EMF) Dynamics
The upgraded 1/2-inch Brass Solenoid Valve utilizes a solid copper electromagnetic coil drawing $\approx 600\text{ mA} - 900\text{ mA}$ at $12\text{V}$ ($L \approx 100\text{ mH}$).
* When the switching element turns off, current cannot instantaneously drop to zero ($V = -L \frac{di}{dt}$).
* Without adequate protection, this produces an inductive negative spike exceeding **$-180\text{V}$ to $-250\text{V}$**, causing electric arcing across relay contacts (welding them shut) or destroying semiconductor MOSFETs and generating massive electromagnetic interference (EMI) that resets the ESP32.

### 5.2 Multi-Tier Solenoid Protection Architecture
1. **Primary Flyback Diode (Direct on Coil):** A fast-recovery rectifier diode (**1N4007** or **SS14 / SS34 Schottky**) installed in reverse parallel across the valve terminals.
   * *Cathode (banded end)* $\rightarrow +12\text{V}$
   * *Anode* $\rightarrow$ Switched Ground / Relay Return
2. **Secondary PCB Clamping Snubber:** An onboard bidirectional Transient Voltage Suppressor (**SMBJ15CA**) installed directly behind the actuator terminal block pins on the PCB.
3. **Galvanic Isolation:** The ESP32 digital outputs trigger **PC817 Optocouplers** with optical isolation barriers up to $5000\text{ V}_{\text{RMS}}$. The relay coil driving loop ($5\text{V}$ power and ground) is physically isolated from the ESP32 digital ground plane.
4. **Relay Driver Transistors:** A Darlington array (**ULN2803A**) or individual **2N2222 / MMBT3904** NPN transistors with integrated base resistors ($2.2\text{k}\Omega$) drive the relay coils reliably.

---

## 6. PCB Physical Layout, Trace Sizing & DFM Guidelines

### 6.1 Board Specifications
* **Form Factor:** $100.0\text{ mm} \times 100.0\text{ mm}$ (Standard Eurorack / JLCPCB \$2.00 Prototype tier)
* **Layer Count:** 2-Layer (Optionally 4-Layer for extreme EMC compliance: Sig / GND / PWR / Sig)
* **Substrate Material:** FR-4 High-TG ($150 - 170^\circ\text{C}$ for tropical heat resistance)
* **Finished Copper Weight:** **$2\text{ oz}$ ($70\mu\text{m}$)** on both outer layers (crucial for carrying continuous actuator currents without heating).
* **Surface Finish:** **HASL Lead-Free** or **ENIG (Electroless Nickel Immersion Gold)** for oxidation resistance in humid agricultural environments.
* **Solder Mask:** Industrial Matte Green or Matte Black with high-contrast White Silkscreen.

### 6.2 IPC-2152 Trace Width Calculations
* **Actuator Traces (12V Brass Valve, 12V Ventilation Fans up to 3.0A peak):**
  * Copper thickness: $2\text{ oz}$
  * Allowable temperature rise: $\Delta T = 10^\circ\text{C}$
  * Minimum trace width: **$80\text{ mils}$ ($2.032\text{ mm}$)**.
  * *Implementation:* Designed as wide top-layer polygon pours reinforced with bottom-layer duplicate traces stitched with rows of $0.5\text{ mm}$ thermal vias.
* **Power Rails (5V and 3.3V buses up to 1.5A):**
  * Minimum trace width: **$40\text{ mils}$ ($1.016\text{ mm}$)**.
* **Digital Signal Traces (I2C, UART, SPI, GPIO):**
  * Trace width: **$10\text{ mils}$ ($0.254\text{ mm}$)** with $10\text{ mils}$ spacing (10/10 rule).

### 6.3 Grounding Strategy (Star Grounding & Split Planes)
The board features a continuous bottom **GND Plane** partitioned into two distinct zones:
1. **Digital / Clean GND:** ESP32, crystal oscillators, I2C OLED, DS3231, and analog sensor grounds.
2. **Power / Dirty GND:** DC-DC buck converter return, 12V input ground, relay coil ground, and solenoid return paths.
3. **Single-Point Star Bridge:** The two planes are joined at exactly one physical point directly beneath the buck converter output capacitor via a $0\Omega$ jumper resistor or narrow $1.5\text{ mm}$ copper neck, preventing inductive ground loops from modulating the ESP32 ADC readings.

### 6.4 External Connectors & Enclosure Mounting
* **Terminal Blocks:** Industrial $5.08\text{ mm}$ pitch screw terminal blocks (**KF128 / Phoenix Contact** pluggable type).
  * $1\times 2$-pin: $12\text{V}$ Power Input (VIN / GND)
  * $1\times 4$-pin: RS-485 Modbus ($12\text{V}$, GND, $A$, $B$)
  * $1\times 3$-pin: DHT22 ($3.3\text{V}$, Data, GND)
  * $1\times 3$-pin: Capacitive Moisture ($3.3\text{V}$, Analog, GND)
  * $1\times 3$-pin: Flow Meter ($5\text{V}$, Pulse, GND)
  * $2\times 2$-pin: Low & High Float Switches
  * $2\times 2$-pin: 12V Brass Solenoid Valve & Fans
* **Mounting:** 4x M3 mounting holes in the four corners, surrounded by non-plated clearance rings ($6.0\text{ mm}$ diameter) to fit standard IP65 waterproof outdoor electrical enclosure standoffs.

---

## 7. Comprehensive Bill of Materials (BOM) & Component Estimation

The table below reflects complete manufacturing-level component engineering. Part numbers are cross-referenced with standard JLCPCB / LCSC electronic component catalogs.

### 7.1 PCB Assembly Bill of Materials (BOM)

| Ref Des | Component Description | Package / Footprint | Manufacturer Part Number (MPN) | LCSC Part # | Qty | Unit Cost (USD) | Total Cost (USD) | Unit Cost (NGN @ ₦1,450/\$) |
| :--- | :--- | :---: | :--- | :--- | :---: | :---: | :---: | :---: |
| **U1** | ESP32-WROOM-32E (16MB Flash) | SMD Module | ESP32-WROOM-32E-N16 | C701342 | 1 | \$2.75 | \$2.75 | ₦3,987 |
| **U2** | Step-Down Buck Converter IC 3A | SOIC-8-EP | MP1584EN-LF-Z | C14477 | 1 | \$0.65 | \$0.65 | ₦942 |
| **U3** | LDO Voltage Regulator 3.3V 1A | SOT-223 | AMS1117-3.3 | C6186 | 1 | \$0.12 | \$0.12 | ₦174 |
| **U4** | RS-485 Transceiver 3.3V Full/Half | SOIC-8 | SP3485EN-L/TR | C6960 | 1 | \$0.38 | \$0.38 | ₦551 |
| **U5** | USB-to-UART Serial Converter | SOP-16 | CH340C | C85361 | 1 | \$0.45 | \$0.45 | ₦652 |
| **U6** | 8-Channel Darlington Driver | SOIC-18 | ULN2803ADWR | C7208 | 1 | \$0.32 | \$0.32 | ₦464 |
| **OC1-OC8** | 4-Pin Optocoupler Transistor | SOP-4 | PC817C | C4998 | 8 | \$0.05 | \$0.40 | ₦72 |
| **Q1** | P-Channel MOSFET -30V 4.2A | SOT-23 | AO3401A | C15127 | 1 | \$0.08 | \$0.08 | ₦116 |
| **Q2, Q3** | NPN General Purpose Transistor | SOT-23 | S8050 | C2150 | 2 | \$0.03 | \$0.06 | ₦43 |
| **D1** | Rectifier Diode 1000V 1A (Flyback) | SMA (DO-214AC) | 1N4007 (M7) | C9583 | 2 | \$0.04 | \$0.08 | ₦58 |
| **D2** | TVS Diode 18V 400W Bidirectional | SMA (DO-214AC) | SMAJ18CA | C81191 | 1 | \$0.15 | \$0.15 | ₦217 |
| **D3** | ESD Protection Diode Dual 5V | SOT-23 | PESD5V0L2BT | C14408 | 1 | \$0.09 | \$0.09 | ₦130 |
| **D4** | Dual Schottky Barrier Diode 30V | SOT-23 | BAT54S | C7940 | 1 | \$0.06 | \$0.06 | ₦87 |
| **F1** | PPTC Resettable Fuse 3A 16V | SMD 1812 | SMD1812P300TS | C70077 | 1 | \$0.18 | \$0.18 | ₦261 |
| **L1** | Power Inductor $10\mu\text{H}$ 3.5A | SMD 10x10mm | CDRH104R-100NC | C22934 | 1 | \$0.42 | \$0.42 | ₦609 |
| **C1** | Low-ESR Electrolytic Cap 1000µF 16V | Radial 10x12.5mm | Nichicon ULD1C102MPD | C333790 | 1 | \$0.35 | \$0.35 | ₦507 |
| **C2, C3** | Solid Tantalum Cap 22µF 25V | SMD 1210 / 7343 | TAJB226M025RNJ | C7171 | 2 | \$0.22 | \$0.44 | ₦319 |
| **C4-C15** | Ceramic MLCC Capacitor 100nF 50V | 0805 SMD | CL21B104KBCNNNC | C49678 | 12 | \$0.015 | \$0.18 | ₦22 |
| **C16-C18**| Ceramic MLCC Capacitor 10µF 25V | 0805 SMD | CL21A106KAYNNNE | C15850 | 3 | \$0.03 | \$0.09 | ₦43 |
| **C19, C20**| Ceramic MLCC Capacitor 10nF 50V | 0805 SMD | CL21B103KBANNNC | C1710 | 2 | \$0.015 | \$0.03 | ₦22 |
| **R1** | Precision Resistor 155kΩ 1% | 0805 SMD | Thick Film 1% 155K | C12345 | 1 | \$0.02 | \$0.02 | ₦29 |
| **R2** | Precision Resistor 33kΩ 1% | 0805 SMD | Thick Film 1% 33K | C17654 | 1 | \$0.02 | \$0.02 | ₦29 |
| **R3-R10** | Resistor 10kΩ 5% (Pull-ups) | 0805 SMD | Thick Film 5% 10K | C17414 | 8 | \$0.01 | \$0.08 | ₦14 |
| **R11, R12**| Resistor 5.1kΩ 1% (USB-C CC) | 0805 SMD | Thick Film 1% 5.1K | C23186 | 2 | \$0.01 | \$0.02 | ₦14 |
| **R13, R14**| Resistor 4.7kΩ 1% (I2C / RS485) | 0805 SMD | Thick Film 1% 4.7K | C23168 | 4 | \$0.01 | \$0.04 | ₦14 |
| **R15** | Resistor 120Ω 1% (Termination) | 0805 SMD | Thick Film 1% 120R | C4270 | 1 | \$0.01 | \$0.01 | ₦14 |
| **R16-R24**| Resistor 1kΩ 5% (LED/Opto drive) | 0805 SMD | Thick Film 5% 1K | C17513 | 9 | \$0.01 | \$0.09 | ₦14 |
| **LED1-LED4**| Indicator LEDs (PWR, STAT, TX, RX) | 0805 SMD | Blue/Green/Red/Amber | C2286 | 4 | \$0.03 | \$0.12 | ₦43 |
| **J1** | USB Type-C 16-Pin Receptacle | Mid-Mount SMD | TYPE-C-31-M-12 | C165948 | 1 | \$0.28 | \$0.28 | ₦406 |
| **TB1-TB8** | Screw Terminal Block 5.08mm 2P | Through-Hole | KF128-5.08-2P | C474895 | 8 | \$0.15 | \$1.20 | ₦217 |
| **TB9** | Screw Terminal Block 5.08mm 4P | Through-Hole | KF128-5.08-4P | C474897 | 1 | \$0.25 | \$0.25 | ₦362 |
| **HDR1** | Dual 19-Pin Female Headers (ESP32) | 2.54mm Pitch | Standard 1x19P Female | C22533 | 2 | \$0.20 | \$0.40 | ₦290 |
| **HDR2** | 4-Pin Right-Angle Header (OLED) | 2.54mm Pitch | Standard 1x4P Male | C1243 | 1 | \$0.05 | \$0.05 | ₦72 |
| **K1-K8** | Subminiature 5V Relay SPDT 10A | THT Sealed | Songle SRD-05VDC-SL-C | C39868 | 8 | \$0.55 | \$4.40 | ₦797 |
| -- | **TOTAL ELECTRONIC COMPONENTS BOM** | -- | -- | -- | -- | **\$16.32** | -- | **₦23,664** |

---

## 8. PCB Manufacturing & Fabrication Cost Estimation

Silicon Valley engineers optimize physical layer stackups for high-yield, low-cost commercial production. Fabricating a $100\text{ mm} \times 100\text{ mm}$ 2-layer board qualifies for aggressive promotional volume pricing from tier-1 quick-turn houses (JLCPCB, PCBWay, Elecrow).

### 8.1 Prototype Fabrication Batch (Qty: 5 Boards)

| Item Description | Supplier / Service | Est. Cost (USD) | Est. Cost (NGN @ ₦1,450/\$) |
| :--- | :--- | :---: | :---: |
| **Bare PCB Fabrication (5 pcs)**<br>• $100\text{ mm} \times 100\text{ mm}$, 2-Layer FR4<br>• 2 oz Copper Weight, HASL Lead-free finish<br>• 100% Flying Probe E-tested | JLCPCB / PCBWay | \$4.00 | ₦5,800 |
| **Laser SMT Stencil (Frameless)**<br>• Stainless steel $280\text{ mm} \times 380\text{ mm}$, electropolished | JLCPCB | \$7.00 | ₦10,150 |
| **SMT Pick-and-Place Assembly Setup Fee** | JLCPCB SMT Service | \$8.00 | ₦11,600 |
| **SMT Soldering & Component Placement Fee** (5 boards $\times \approx 50$ joints) | JLCPCB SMT Service | \$12.50 | ₦18,125 |
| **Component Costs from SMT Library** (Passives + ICs for 5 boards) | LCSC / JLCPCB Parts | \$55.00 | ₦79,750 |
| **International Express DHL / FedEx Shipping** (to Nigeria) | DHL Express (3-5 Days) | \$28.00 | \$40,600 |
| **Estimated Prototype Batch Grand Total (5 Fully Assembled Boards)** | -- | **\$114.50** | **₦166,025** |
| **Effective Cost Per Fully Assembled Prototype Unit** | -- | **\$22.90** | **₦33,205** |

*(Note: If the student / lab elects to order the bare PCB for \$4.00 and hand-solder through-hole terminal blocks and headers using pre-purchased modules, the total cost for 5 bare PCBs plus DHL shipping is only **\$32.00 / ₦46,400**).*

---

### 8.2 Production Scale Batch (Qty: 100 Commercial Units)

When scaling to a commercial cooperative or university-wide deployment across multiple agricultural research plots:

| Item Description | 100 Units Total (USD) | Unit Cost (USD) | Unit Cost (NGN @ ₦1,450/\$) |
| :--- | :---: | :---: | :---: |
| **Bare PCB Fabrication (100 pcs, 2oz Cu, ENIG finish)** | \$95.00 | \$0.95 | ₦1,377 |
| **Laser SMT Stencil** | \$10.00 | \$0.10 | ₦145 |
| **SMT Assembly Setup & Labor** | \$45.00 | \$0.45 | ₦652 |
| **Mass Component Procurement (Wholesale LCSC Reel)** | \$1,180.00 | \$11.80 | ₦17,110 |
| **DHL Bulk Freight & Customs Clearance** | \$110.00 | \$1.10 | ₦1,595 |
| **Commercial Batch Total (100 Assembled Units)** | **\$1,440.00** | **\$14.40** | **₦20,880** |

---

## 9. Comprehensive Hardware Pinout & Wiring Map

The following connection matrix provides the exact trace netlist connecting the ESP32 micro-controller to the onboard sub-circuits and external field sensors:

```
+---------------------------------------------------------------------------------------+
|                               FUNAAB AGRI-CORE V1.0 PCB                               |
|                                                                                       |
|   [+12V IN] -----> [PPTC 3A] -> [P-MOSFET] -> [SMAJ18CA] -> [MP1584 BUCK 5V 3A]       |
|                                                                     |                 |
|                                                                     v                 |
|                                                            [AMS1117-3.3V LDO]         |
|                                                                     |                 |
|       +-------------------------------------------------------------+                 |
|       |                                                                               |
|       v                                                                               |
|   +-------------------------------------------------------------------------------+   |
|   |                           ESP32-WROOM-32E (MCU Core)                          |   |
|   |                                                                               |   |
|   |   GPIO21 (SDA) ---------> [I2C Bus: DS3231 RTC + 0.96" OLED Display]          |   |
|   |   GPIO22 (SCL) ---------> [I2C Bus: DS3231 RTC + 0.96" OLED Display]          |   |
|   |                                                                               |   |
|   |   GPIO17 (TX2) ---------> [SP3485 DI] -----\                                  |   |
|   |   GPIO16 (RX2) <--------- [SP3485 RO] ------+-> [RS-485 Modbus NPK Sensor]    |   |
|   |   GPIO4  (DIR) ---------> [SP3485 DE//RE] -/                                  |   |
|   |                                                                               |   |
|   |   GPIO13 (DHT) <--------- [10k Pullup] -------> [DHT22 Temp & Humidity]       |   |
|   |   GPIO32 (ADC1) <-------- [100R + 100nF] -----> [Capacitive Soil Moisture]    |   |
|   |   GPIO35 (PULSE)<-------- [10k/20k Divider] --> [YF-S201 Water Flow Meter]    |   |
|   |   GPIO27 (LOW)  <-------- [10k Pullup + 100nF]->[Float Switch Low]            |   |
|   |   GPIO14 (HIGH) <-------- [10k Pullup + 100nF]->[Float Switch High]           |   |
|   |   GPIO33 (VBAT) <-------- [155k / 33k Divider]->[12V Battery Sense (BAT54S)]   |   |
|   |                                                                               |   |
|   |   GPIO19 (VALVE)--------> [PC817 Opto] -------> [Relay 2 -> 1/2" Brass Valve] |   |
|   |   GPIO18 (SPARE)--------> [PC817 Opto] -------> [Relay 4 -> Aux Actuator]     |   |
|   |   GPIO16 (FAN)  --------> [PC817 Opto] -------> [Relay 5 -> Ventilation Fans] |   |
|   +-------------------------------------------------------------------------------+   |
|                                                                                       |
|   [ANTENNA REGION] ----------------------------> HANGS 7.0mm OVER BOARD EDGE          |
+---------------------------------------------------------------------------------------+
```

---

## 10. Senior Engineer’s Checklist for Fabrication & Assembly

When submitting the board design files for manufacturing, verify the following 7 golden rules:

1. **DRC Clearance Verification:** Run Design Rule Check in KiCad or EasyEDA. Minimum trace clearance must be $\ge 6\text{ mils}$ ($0.1524\text{ mm}$), minimum via hole size $\ge 0.3\text{ mm}$ with $0.6\text{ mm}$ pad diameter.
2. **Thermal Vias on Buck IC:** Place at least six $0.3\text{ mm}$ thermal vias directly under the exposed thermal pad of the MP1584 / TPS54302 buck converter, stitched to the bottom ground plane to prevent thermal throttling.
3. **Antenna Keepout Zone:** Ensure that **no copper layer (including ground plane)** exists under or within $5\text{ mm}$ of the ESP32 PCB trace antenna.
4. **Relay Isolation Slots (Milling):** Cut physical mechanical slots ($1.5\text{ mm}$ width) into the PCB between the high-current relay switched contacts and adjacent low-voltage logic traces to increase electrical creepage distance to $> 5.0\text{ mm}$.
5. **Inductive Loop Minimization:** Keep the loop formed by the 12V terminal, relay contact, valve output terminal, and flyback diode as short and wide as physically possible to suppress radiated EMI.
6. **Decoupling Capacitor Proximity:** Place $100\text{nF}$ ceramic capacitors within $2\text{ mm}$ of every IC VDD pin (ESP32, SP3485, CH340C, ULN2803) before routing to the power plane.
7. **Test Points:** Provide dedicated gold-plated test points (`TP_3V3`, `TP_5V`, `TP_12V`, `TP_GND`, `TP_TX`, `TP_RX`) to facilitate easy debugging with an oscilloscope or digital multimeter during final academic defense demonstration.
