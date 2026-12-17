/*
 * FUNAAB Smart Fertigation System — ESP32 Firmware
 * ------------------------------------------------
 * Kit ID:   CLIENT-KIT-001
 * Broker:   EMQX Cloud Serverless (TLS port 8883)
 * Sensors:  DHT11 (Temp/Hum), Capacitive Soil Moisture, RS485 Modbus RTU NPK
 * Actuator: 12V Solenoid Valve (Active-LOW Relay)
 * Display:  1.3" I2C SH1106 OLED (SDA=21, SCL=22)
 *
 * Required Arduino Libraries (Library Manager):
 *   1. PubSubClient         (by Nick O'Leary)
 *   2. DHT sensor library   (by Adafruit)
 *   3. U8g2                 (by oliver)
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <U8g2lib.h>
#include <DHT.h>
#include <EEPROM.h>

// ==========================================
// 1. KIT, WIFI & EMQX CONFIGURATION
// ==========================================
// MUST MATCH DASHBOARD DATABASE EXACTLY
const String KIT_ID = "CLIENT-KIT-001";

const char* ssid     = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// EMQX Cloud Serverless (TLS port 8883)
const char* mqtt_server = "a601f090.aka.eu-central-1.emqxsl.com";
const int   mqtt_port   = 8883;
const char* mqtt_user   = "YOUR_MQTT_USERNAME"; // e.g. "Mannah" (set locally before flashing)
const char* mqtt_pass   = "YOUR_MQTT_PASSWORD"; // Set locally before flashing

// ==========================================
// 2. HARDWARE PIN MAPPING
// ==========================================
#define RELAY_VALVE   19  // Active-LOW relay controlling 12V Solenoid Valve
#define DHT_PIN       13  // DHT11 Temperature & Humidity Sensor
#define DHT_TYPE      DHT11
#define MOIST_PIN     32  // Capacitive Soil Moisture Sensor (Analog ADC1)
#define NPK_RX_PIN    16  // ESP32 UART2 RX <- MAX485 RO
#define NPK_TX_PIN    17  // ESP32 UART2 TX -> MAX485 DI
#define NPK_DE_RE_PIN  4  // MAX485 DE & RE tied together (HIGH=TX, LOW=RX)
#define OLED_SDA      21  // I2C SDA
#define OLED_SCL      22  // I2C SCL

// Capacitive Soil Moisture Calibration (tune to your probe in dry air vs water)
const int MOIST_AIR_RAW   = 3400; // 0% (dry in air)
const int MOIST_WATER_RAW = 1300; // 100% (submerged in water)

// Active-LOW Relay Macros
#define RELAY_ON(pin)   digitalWrite(pin, LOW)
#define RELAY_OFF(pin)  digitalWrite(pin, HIGH)

// ==========================================
// 3. EEPROM PERSISTENCE
// ==========================================
struct SystemConfig {
  uint32_t magic;
  float    threshLow;    // Moisture Min (Valve ON %)
  float    threshHigh;   // Moisture Max (Valve OFF %)
  float    threshNMin;   // Nitrogen Min (mg/kg)
  float    threshNMax;   // Nitrogen Max (mg/kg)
  float    threshPMin;   // Phosphorus Min (mg/kg)
  float    threshPMax;   // Phosphorus Max (mg/kg)
  float    threshKMin;   // Potassium Min (mg/kg)
  float    threshKMax;   // Potassium Max (mg/kg)
  uint8_t  autoMode;     // 0 = MANUAL, 1 = AUTO
};

SystemConfig eepromConfig;
#define EEPROM_ADDR  0
#define EEPROM_MAGIC 0xABCD2029

// Display: 1.3" SH1106 I2C OLED (if using 0.96" SSD1306, swap to U8G2_SSD1306_128X64_NONAME_F_HW_I2C)
U8G2_SH1106_128X64_NONAME_F_HW_I2C display(U8G2_R0);

DHT dht(DHT_PIN, DHT_TYPE);
WiFiClientSecure espClient;
PubSubClient mqtt(espClient);

// ==========================================
// 4. GLOBAL STATE & FAIL-SAFE ENGINE
// ==========================================
String currentMode       = "MANUAL"; // MANUAL or AUTO
bool   isOfflineFallback = false;    // Disconnected > 15s -> forces AUTO fail-safe
bool   valveState        = false;
bool   activeFertigation = false;    // True when current cycle is Fertigation (Water+NPK), false for Plain Water
String lastAlertKey      = "";       // Prevents duplicate alert spam per state transition

float  thresholdLow   = 30.0f;
float  thresholdHigh  = 70.0f;
float  thresholdNMin  = 20.0f;
float  thresholdNMax  = 50.0f;
float  thresholdPMin  = 15.0f;
float  thresholdPMax  = 45.0f;
float  thresholdKMin  = 25.0f;
float  thresholdKMax  = 65.0f;

float  currentTemp     = 0.0f;
float  currentHum      = 0.0f;
float  currentMoisture = 0.0f;
float  currentN        = 0.0f;
float  currentP        = 0.0f;
float  currentK        = 0.0f;
bool   npkValid        = false; // True once a valid CRC Modbus frame (or sim/npk) is received
bool   simNpkActive    = false; // Bench-test override via CLIENT-KIT-001/sim/npk
bool   simMoistActive  = false; // Bench-test override via CLIENT-KIT-001/sim/moisture

// Non-blocking timers
unsigned long tSensor      = 0;
unsigned long tNPK         = 0;
unsigned long tOLED        = 0;
unsigned long tMQTT        = 0;
unsigned long tPageFlip    = 0;
unsigned long tDebug       = 0;
unsigned long tNetCheck    = 0;
unsigned long lastOnlineMs = 0;

uint8_t oledPage = 0;
#define PAGE_COUNT 4

String getTopic(const String& path) {
  return KIT_ID + "/" + path;
}

void saveConfigToEEPROM() {
  eepromConfig.magic      = EEPROM_MAGIC;
  eepromConfig.threshLow  = thresholdLow;
  eepromConfig.threshHigh = thresholdHigh;
  eepromConfig.threshNMin = thresholdNMin;
  eepromConfig.threshNMax = thresholdNMax;
  eepromConfig.threshPMin = thresholdPMin;
  eepromConfig.threshPMax = thresholdPMax;
  eepromConfig.threshKMin = thresholdKMin;
  eepromConfig.threshKMax = thresholdKMax;
  eepromConfig.autoMode   = (currentMode == "AUTO") ? 1 : 0;
  EEPROM.put(EEPROM_ADDR, eepromConfig);
  EEPROM.commit();
}

// ==========================================
// 5. RS485 MODBUS RTU NPK SENSOR READER
// ==========================================
// Standard Soil NPK Sensor query: Slave 0x01, Function 0x03, Regs 0x001E..0x0020 (N, P, K)
const uint8_t npkQuery[8] = { 0x01, 0x03, 0x00, 0x1E, 0x00, 0x03, 0x65, 0xCD };

uint16_t modbusCRC16(const uint8_t* buf, size_t len) {
  uint16_t crc = 0xFFFF;
  for (size_t pos = 0; pos < len; pos++) {
    crc ^= (uint16_t)buf[pos];
    for (int i = 8; i != 0; i--) {
      if ((crc & 0x0001) != 0) {
        crc >>= 1;
        crc ^= 0xA001;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc;
}

bool readNPKSensor() {
  while (Serial2.available()) Serial2.read(); // Flush stale bytes

  digitalWrite(NPK_DE_RE_PIN, HIGH);
  delay(2);
  Serial2.write(npkQuery, sizeof(npkQuery));
  Serial2.flush();
  digitalWrite(NPK_DE_RE_PIN, LOW);

  uint8_t resp[11];
  size_t idx = 0;
  unsigned long start = millis();
  while (millis() - start < 250 && idx < sizeof(resp)) {
    if (Serial2.available()) {
      resp[idx++] = Serial2.read();
    }
  }

  if (idx != 11 || resp[0] != 0x01 || resp[1] != 0x03 || resp[2] != 0x06) {
    return false;
  }

  uint16_t rxCrc = (uint16_t)resp[9] | ((uint16_t)resp[10] << 8);
  if (modbusCRC16(resp, 9) != rxCrc) {
    return false;
  }

  currentN = (float)((resp[3] << 8) | resp[4]);
  currentP = (float)((resp[5] << 8) | resp[6]);
  currentK = (float)((resp[7] << 8) | resp[8]);
  npkValid = true;
  return true;
}

// ==========================================
// 6. VALVE ACTUATOR & NETWORKING
// ==========================================
void publishAlert(const String& key, const String& msg) {
  if (lastAlertKey == key) return;
  lastAlertKey = key;
  Serial.printf("[ALERT] %s\n", msg.c_str());
  if (mqtt.connected()) {
    mqtt.publish(getTopic("alert").c_str(), msg.c_str(), true);
  }
}

void setValveState(bool state, const String& reason) {
  if (valveState == state) return;
  valveState = state;
  state ? RELAY_ON(RELAY_VALVE) : RELAY_OFF(RELAY_VALVE);

  if (!state) {
    activeFertigation = false;
  }

  Serial.printf("[VALVE] %s (%s)\n", state ? "OPEN" : "CLOSED", reason.c_str());

  if (mqtt.connected()) {
    mqtt.publish(getTopic("relay/state").c_str(), state ? "ON" : "OFF", true);
    mqtt.publish(getTopic("feedback").c_str(),
      ("Valve " + String(state ? "OPEN" : "CLOSED") + " (" + reason + ")").c_str());
  }
}

void setup_wifi() {
  display.clearBuffer();
  display.setFont(u8g2_font_6x10_tr);
  display.setCursor(10, 25); display.print("CONNECTING WIFI...");
  display.setCursor(10, 45); display.print(ssid);
  display.sendBuffer();

  Serial.print("\nConnecting to WiFi: ");
  Serial.println(ssid);
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);

  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 10000) {
    delay(500);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nWiFi connected! IP: ");
    Serial.println(WiFi.localIP());
    lastOnlineMs = millis();
  } else {
    Serial.println("\nWiFi timed out — running in OFFLINE AUTO FAIL-SAFE mode.");
  }
}

void checkMqttConnection() {
  if (WiFi.status() != WL_CONNECTED) return;

  if (!mqtt.connected()) {
    Serial.println("Attempting EMQX MQTT connection...");
    String clientId = "FUNAAB-FERT-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    if (mqtt.connect(clientId.c_str(), mqtt_user, mqtt_pass, getTopic("log").c_str(), 0, true, "Microcontroller Offline.")) {
      Serial.println("Connected to EMQX MQTT Broker!");
      mqtt.publish(getTopic("log").c_str(), "Microcontroller Online and Connected.", true);
      lastOnlineMs = millis();
      isOfflineFallback = false;

      // Subscribe to dashboard control & threshold topics
      mqtt.subscribe(getTopic("relay/state").c_str());
      mqtt.subscribe(getTopic("mode/state").c_str());
      mqtt.subscribe(getTopic("threshold/low").c_str());
      mqtt.subscribe(getTopic("threshold/high").c_str());
      mqtt.subscribe(getTopic("threshold/n_min").c_str());
      mqtt.subscribe(getTopic("threshold/n_max").c_str());
      mqtt.subscribe(getTopic("threshold/p_min").c_str());
      mqtt.subscribe(getTopic("threshold/p_max").c_str());
      mqtt.subscribe(getTopic("threshold/k_min").c_str());
      mqtt.subscribe(getTopic("threshold/k_max").c_str());
      mqtt.subscribe(getTopic("sim/npk").c_str());
      mqtt.subscribe(getTopic("sim/moisture").c_str());

      // Sync persisted state back to dashboard
      mqtt.publish(getTopic("relay/state").c_str(),     valveState ? "ON" : "OFF", true);
      mqtt.publish(getTopic("mode/state").c_str(),      currentMode.c_str(), true);
      mqtt.publish(getTopic("threshold/low").c_str(),   String((int)thresholdLow).c_str(), true);
      mqtt.publish(getTopic("threshold/high").c_str(),  String((int)thresholdHigh).c_str(), true);
      mqtt.publish(getTopic("threshold/n_min").c_str(), String((int)thresholdNMin).c_str(), true);
      mqtt.publish(getTopic("threshold/n_max").c_str(), String((int)thresholdNMax).c_str(), true);
      mqtt.publish(getTopic("threshold/p_min").c_str(), String((int)thresholdPMin).c_str(), true);
      mqtt.publish(getTopic("threshold/p_max").c_str(), String((int)thresholdPMax).c_str(), true);
      mqtt.publish(getTopic("threshold/k_min").c_str(), String((int)thresholdKMin).c_str(), true);
      mqtt.publish(getTopic("threshold/k_max").c_str(), String((int)thresholdKMax).c_str(), true);
    } else {
      Serial.printf("MQTT connect failed, rc=%d\n", mqtt.state());
    }
  } else {
    lastOnlineMs = millis();
    isOfflineFallback = false;
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String msgTemp;
  msgTemp.reserve(length);
  for (unsigned int i = 0; i < length; i++) msgTemp += (char)payload[i];
  String topicStr = String(topic);

  // 1. MANUAL VALVE CONTROL
  if (currentMode == "MANUAL" && !isOfflineFallback) {
    if (topicStr == getTopic("relay/state")) {
      if (msgTemp == "ON")       setValveState(true,  "Manual Command");
      else if (msgTemp == "OFF") setValveState(false, "Manual Command");
    }
  }

  // 2. MODE CONTROL (MANUAL / AUTO)
  if (topicStr == getTopic("mode/state")) {
    if ((msgTemp == "MANUAL" || msgTemp == "AUTO") && msgTemp != currentMode) {
      currentMode = msgTemp;
      saveConfigToEEPROM();
      mqtt.publish(getTopic("feedback").c_str(), ("Mode set to " + currentMode).c_str());
      if (valveState) setValveState(false, "Mode change reset");
    }
  }

  // 3. THRESHOLDS (Persisted to EEPROM immediately)
  bool saveThresholds = false;
  if (topicStr == getTopic("threshold/low"))   { thresholdLow  = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/high"))  { thresholdHigh = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/n_min")) { thresholdNMin = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/n_max")) { thresholdNMax = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/p_min")) { thresholdPMin = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/p_max")) { thresholdPMax = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/k_min")) { thresholdKMin = msgTemp.toFloat(); saveThresholds = true; }
  if (topicStr == getTopic("threshold/k_max")) { thresholdKMax = msgTemp.toFloat(); saveThresholds = true; }

  if (saveThresholds) {
    saveConfigToEEPROM();
    Serial.printf("[EEPROM] Saved thresholds: Moist=%.0f-%.0f%% N=%.0f-%.0f P=%.0f-%.0f K=%.0f-%.0f\n",
      thresholdLow, thresholdHigh, thresholdNMin, thresholdNMax, thresholdPMin, thresholdPMax, thresholdKMin, thresholdKMax);
  }

  // 4. BENCH SIMULATION OVERRIDES (Non-persistent; send "OFF" to resume real sensors)
  if (topicStr == getTopic("sim/npk")) {
    if (msgTemp.equalsIgnoreCase("OFF")) {
      simNpkActive = false;
      npkValid = false;
      mqtt.publish(getTopic("feedback").c_str(), "NPK simulation OFF (real RS485 active)");
    } else {
      float sn = 0, sp = 0, sk = 0;
      if (sscanf(msgTemp.c_str(), "%f,%f,%f", &sn, &sp, &sk) == 3) {
        currentN = sn; currentP = sp; currentK = sk;
        simNpkActive = true;
        npkValid = true;
        Serial.printf("[SIM] NPK override: N=%.1f P=%.1f K=%.1f\n", currentN, currentP, currentK);
        mqtt.publish(getTopic("feedback").c_str(),
          ("SIM NPK: N=" + String(currentN, 1) + " P=" + String(currentP, 1) + " K=" + String(currentK, 1)).c_str());
      }
    }
  }

  if (topicStr == getTopic("sim/moisture")) {
    if (msgTemp.equalsIgnoreCase("OFF")) {
      simMoistActive = false;
      mqtt.publish(getTopic("feedback").c_str(), "Moisture simulation OFF (real sensor active)");
    } else {
      currentMoisture = constrain(msgTemp.toFloat(), 0.0f, 100.0f);
      simMoistActive = true;
      Serial.printf("[SIM] Moisture override: %.1f%%\n", currentMoisture);
      mqtt.publish(getTopic("feedback").c_str(), ("SIM Moisture: " + String(currentMoisture, 1) + "%").c_str());
    }
  }
}

// ==========================================
// 7. OLED DISPLAY (4 PAGES)
// ==========================================
void showOLED() {
  display.clearBuffer();
  display.setFont(u8g2_font_6x10_tr);

  for (uint8_t i = 0; i < PAGE_COUNT; i++) {
    uint8_t x = 105 + i * 6;
    if (i == oledPage) display.drawBox(x, 1, 4, 4);
    else               display.drawFrame(x, 1, 4, 4);
  }

  switch (oledPage) {
    case 0:
      display.setCursor(0, 10); display.print("ENVIRONMENT");
      display.setCursor(0, 23); display.print("Temp :"); display.print(currentTemp, 1); display.print("C");
      display.setCursor(0, 35); display.print("Humi :"); display.print(currentHum, 0); display.print("%");
      display.setCursor(0, 47); display.print("Valve:"); display.print(valveState ? "OPEN" : "CLOSED");
      display.setCursor(0, 59); display.print("Mode :"); display.print(isOfflineFallback ? "AUTO [OFFLINE]" : currentMode);
      break;

    case 1:
      display.setCursor(0, 10); display.print("FERTIGATION");
      display.setCursor(0, 23); display.print("Moist:"); display.print(currentMoisture, 0); display.print("%");
      display.setCursor(0, 35); display.print("Valve:"); display.print(valveState ? "OPEN" : "CLOSED");
      display.setCursor(0, 47); display.print("ON  <="); display.print(thresholdLow, 0); display.print("%");
      display.setCursor(0, 59); display.print("OFF >="); display.print(thresholdHigh, 0); display.print("%");
      break;

    case 2:
      display.setCursor(0, 10); display.print("SOIL NPK");
      display.setCursor(0, 23); display.print("N :"); display.print(currentN, 1); display.print(" mg/kg");
      display.setCursor(0, 35); display.print("P :"); display.print(currentP, 1); display.print(" mg/kg");
      display.setCursor(0, 47); display.print("K :"); display.print(currentK, 1); display.print(" mg/kg");
      display.setCursor(0, 59); display.print("NPK:"); display.print(npkValid ? "ACTIVE" : "NO-LINK");
      break;

    case 3:
      display.setCursor(0, 10); display.print("SYSTEM STATUS");
      display.setCursor(0, 23); display.print("Kit :"); display.print(KIT_ID);
      display.setCursor(0, 35); display.print("WiFi:"); display.print(WiFi.status() == WL_CONNECTED ? "OK" : "NO-LINK");
      display.setCursor(0, 47); display.print("MQTT:"); display.print(mqtt.connected() ? "OK" : "NO-LINK");
      display.setCursor(0, 59); display.print("Mode:"); display.print(isOfflineFallback ? "FAIL-SAFE" : currentMode);
      break;
  }
  display.sendBuffer();
}

// ==========================================
// 8. SETUP
// ==========================================
void setup() {
  Serial.begin(115200);
  delay(200);

  // RS485 UART2 for NPK Sensor (change 4800 -> 9600 if your NPK probe uses 9600 baud)
  pinMode(NPK_DE_RE_PIN, OUTPUT);
  digitalWrite(NPK_DE_RE_PIN, LOW);
  Serial2.begin(4800, SERIAL_8N1, NPK_RX_PIN, NPK_TX_PIN);

  // Restore persisted configuration from EEPROM
  EEPROM.begin(512);
  EEPROM.get(EEPROM_ADDR, eepromConfig);

  if (eepromConfig.magic == EEPROM_MAGIC) {
    Serial.println("[EEPROM] Restored saved fertigation thresholds.");
    thresholdLow  = eepromConfig.threshLow;
    thresholdHigh = eepromConfig.threshHigh;
    thresholdNMin = eepromConfig.threshNMin;
    thresholdNMax = eepromConfig.threshNMax;
    thresholdPMin = eepromConfig.threshPMin;
    thresholdPMax = eepromConfig.threshPMax;
    thresholdKMin = eepromConfig.threshKMin;
    thresholdKMax = eepromConfig.threshKMax;
    currentMode   = (eepromConfig.autoMode == 1) ? "AUTO" : "MANUAL";
  } else {
    Serial.println("[EEPROM] Initializing factory default thresholds...");
    saveConfigToEEPROM();
  }

  // Active-LOW Relay (start safely CLOSED)
  pinMode(RELAY_VALVE, OUTPUT);
  RELAY_OFF(RELAY_VALVE);

  // I2C OLED Splash Screen
  Wire.begin(OLED_SDA, OLED_SCL);
  display.begin();
  display.clearBuffer();
  display.setFont(u8g2_font_6x10_tr);
  display.setCursor(28, 22); display.print("FUNAAB SMART");
  display.setCursor(31, 38); display.print("FERTIGATION");
  display.setCursor(46, 54); display.print("SYSTEM");
  display.sendBuffer();
  delay(2000);

  dht.begin();
  setup_wifi();

  espClient.setInsecure(); // TLS to EMQX Cloud without pinning Root CA
  mqtt.setServer(mqtt_server, mqtt_port);
  mqtt.setBufferSize(1024);
  mqtt.setCallback(mqttCallback);
}

// ==========================================
// 9. MAIN LOOP & OFFLINE RESILIENCE ENGINE
// ==========================================
void loop() {
  unsigned long now = millis();

  // 1. Non-blocking WiFi & MQTT reconnect
  if (now - tNetCheck >= 10000) {
    tNetCheck = now;
    if (WiFi.status() == WL_CONNECTED) {
      if (!mqtt.connected()) checkMqttConnection();
    } else {
      WiFi.reconnect();
    }
  }

  if (mqtt.connected()) {
    mqtt.loop();
    lastOnlineMs = now;
    isOfflineFallback = false;
  } else if (now - lastOnlineMs > 15000) {
    if (!isOfflineFallback) {
      Serial.println("\n[ALERT] Connection lost > 15s! Activating OFFLINE AUTO FAIL-SAFE.");
      isOfflineFallback = true;
    }
  }

  String effectiveMode = isOfflineFallback ? "AUTO" : currentMode;

  // 2. Read DHT11 & Capacitive Soil Moisture (every 2s)
  if (now - tSensor >= 2000) {
    tSensor = now;

    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t)) currentTemp = t;
    if (!isnan(h)) currentHum  = h;

    if (!simMoistActive) {
      int rawM = analogRead(MOIST_PIN);
      currentMoisture = map(rawM, MOIST_AIR_RAW, MOIST_WATER_RAW, 0, 100);
      currentMoisture = constrain(currentMoisture, 0, 100);
    }
  }

  // 3. Read RS485 NPK Sensor (every 5s, skipped while sim/npk is active)
  if (!simNpkActive && (now - tNPK >= 5000)) {
    tNPK = now;
    if (!readNPKSensor()) {
      Serial.println("[NPK] Read timeout/CRC error (check A/B wiring, probe power, or 4800/9600 baud)");
    }
  }

  // 4. CORE TWO-STEP FERTIGATION ENGINE (Step 1: Moisture -> Step 2: NPK)
  // Runs notifications in BOTH MANUAL and AUTO; actuates valve automatically in AUTO / Offline Fail-Safe
  bool isAuto   = (effectiveMode == "AUTO");
  bool moistLow = (currentMoisture <= thresholdLow);
  bool moistMax = (currentMoisture >= thresholdHigh);
  bool npkLow   = npkValid && ((currentN < thresholdNMin) || (currentP < thresholdPMin) || (currentK < thresholdKMin));
  bool npkHigh  = npkValid && ((currentN >= thresholdNMax) || (currentP >= thresholdPMax) || (currentK >= thresholdKMax));

  // Safety Shutoff: If valve is currently OPEN and NPK exceeds Max during fertigation, shut off immediately in AUTO
  if (valveState && npkHigh && activeFertigation) {
    if (isAuto) {
      setValveState(false, isOfflineFallback ? "Offline-Auto NPK Max Reached" : "Auto NPK Max Reached");
      publishAlert("NPK_MAX_SHUTOFF",
        "NPK maximum threshold reached during fertigation! Valve automatically CLOSED to prevent over-fertilization.");
    } else {
      publishAlert("NPK_MAX_MANUAL",
        "WARNING: NPK maximum threshold exceeded while valve is OPEN! Close the valve manually to stop fertigating.");
    }
  }
  // Safety Shutoff: Close valve once Soil Moisture reaches Max threshold
  else if (valveState && moistMax) {
    if (isAuto) {
      setValveState(false, isOfflineFallback ? "Offline-Auto Moisture High" : "Auto Moisture High");
      publishAlert("MOIST_MAX_SHUTOFF",
        "Soil moisture target reached — Valve automatically CLOSED.");
    } else {
      publishAlert("MOIST_MAX_MANUAL",
        "Soil moisture is HIGH/saturated — consider closing the valve manually.");
    }
  }
  // STEP 1: Check Soil Moisture (Primary Trigger)
  else if (!moistLow) {
    // Soil Moisture is HIGH/OK -> Do NOT open valve even if NPK is low (prevents drowning roots & leaching)
    if (npkLow) {
      publishAlert("MOIST_OK_NPK_LOW",
        "NPK is LOW, but soil moisture is still OK/HIGH. Do NOT fertigate yet — add NPK nutrients to the tank so it is ready as soon as soil moisture drops.");
    } else if (npkHigh) {
      publishAlert("MOIST_OK_NPK_HIGH",
        "Soil moisture is OK and NPK is above maximum threshold — hold off on fertilizer.");
    } else {
      lastAlertKey = ""; // Everything optimal
    }
  }
  // STEP 2: Soil Moisture is LOW -> Check Nutrient (NPK) Level
  else {
    if (npkLow) {
      // Moisture LOW + NPK LOW -> Fertigation Cycle (Water + NPK)
      if (isAuto && !valveState) {
        activeFertigation = true;
        setValveState(true, isOfflineFallback ? "Offline-Auto Fertigation (Water+NPK)" : "Auto Fertigation (Water+NPK)");
      }
      publishAlert(isAuto ? "AUTO_FERTIGATE" : "MANUAL_FERTIGATE",
        isAuto
          ? "Soil moisture & NPK are LOW — Fertigation cycle (Water + NPK) started. Valve is OPEN."
          : "Soil moisture & NPK are LOW — Fertigation (Water + NPK) needed. Open the valve to fertigate.");
    } else {
      // Moisture LOW + NPK HIGH/OK -> Plain Water Cycle ONLY (no fertilizer)
      if (isAuto && !valveState) {
        activeFertigation = false;
        setValveState(true, isOfflineFallback ? "Offline-Auto Plain Water Only" : "Auto Plain Water Only");
      }
      publishAlert(isAuto ? "AUTO_WATER_ONLY" : "MANUAL_WATER_ONLY",
        isAuto
          ? "Soil moisture is LOW but NPK is sufficient/high — Plain WATER ONLY cycle started (do NOT add NPK). Valve is OPEN."
          : "Soil moisture is LOW but NPK is sufficient/high — Plain WATER ONLY irrigation needed (do NOT add NPK). Open the valve.");
    }
  }

  // 5. OLED Refresh & Auto Page Flip
  if (now - tOLED >= 500) {
    tOLED = now;
    showOLED();
  }

  if (now - tPageFlip >= 4000) {
    tPageFlip = now;
    oledPage = (oledPage + 1) % PAGE_COUNT;
  }

  // 6. Publish MQTT Telemetry (every 3s)
  if (now - tMQTT >= 3000) {
    tMQTT = now;
    if (mqtt.connected()) {
      mqtt.publish(getTopic("sensor/moisture").c_str(),    String(currentMoisture, 1).c_str());
      mqtt.publish(getTopic("sensor/temperature").c_str(), String(currentTemp, 1).c_str());
      mqtt.publish(getTopic("sensor/humidity").c_str(),    String(currentHum, 1).c_str());
      mqtt.publish(getTopic("sensor/nitrogen").c_str(),    String(currentN, 1).c_str());
      mqtt.publish(getTopic("sensor/phosphorus").c_str(),  String(currentP, 1).c_str());
      mqtt.publish(getTopic("sensor/potassium").c_str(),   String(currentK, 1).c_str());
    }
  }

  // 7. Serial Debug Monitor (every 5s)
  if (now - tDebug >= 5000) {
    tDebug = now;
    Serial.println("========================================");
    Serial.printf("[SYSTEM] %s | Mode: %s (%s)\n", KIT_ID.c_str(), effectiveMode.c_str(), isOfflineFallback ? "OFFLINE-OVERRIDE" : "ONLINE");
    Serial.printf("[SENSOR] Temp=%.1fC  Hum=%.0f%%  Moisture=%.0f%% (raw=%d)\n", currentTemp, currentHum, currentMoisture, analogRead(MOIST_PIN));
    Serial.printf("[N-P-K ] N=%.1f  P=%.1f  K=%.1f mg/kg (valid=%s)\n", currentN, currentP, currentK, npkValid ? "YES" : "NO");
    Serial.printf("[VALVE ] %s\n", valveState ? "OPEN" : "CLOSED");
    Serial.printf("[THRESH] Moist=%.0f-%.0f%%  N=%.0f-%.0f  P=%.0f-%.0f  K=%.0f-%.0f\n",
      thresholdLow, thresholdHigh, thresholdNMin, thresholdNMax, thresholdPMin, thresholdPMax, thresholdKMin, thresholdKMax);
    Serial.printf("[NETWRK] WiFi=%s  MQTT=%s\n", WiFi.status() == WL_CONNECTED ? "OK" : "OFFLINE", mqtt.connected() ? "OK" : "OFFLINE");
    Serial.println("========================================\n");
  }
}
