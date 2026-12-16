#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <U8g2lib.h>
#include <DHT.h>
#include <EEPROM.h>
#include <RTClib.h>
#include <ArduinoJson.h>

// ==========================================
// 1. KIT CONFIGURATION
// ==========================================
// MUST MATCH DASHBOARD DATABASE EXACTLY
// Note: api/routes/kits.js normalizes "Client-Kit-001" -> "CLIENT-KIT-001"
const String KIT_ID = "CLIENT-KIT-001";

const char* ssid     = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// EMQX Cloud Credentials (TLS port 8883)
const char* mqtt_server = "a601f090.aka.eu-central-1.emqxsl.com";
const int   mqtt_port   = 8883;
const char* mqtt_user   = "YOUR_MQTT_USERNAME"; // Set locally before flashing (do not commit passwords)
const char* mqtt_pass   = "YOUR_MQTT_PASSWORD";

// ==========================================
// 2. HARDWARE PINS (Smart Fertigation PCB)
// ==========================================
// Actuator: 12V Solenoid Valve via Relay Module
#define RELAY_VALVE   19  // Relay controlling 12V Fertigation Solenoid Valve

// Sensors: DHT + Capacitive Soil Moisture + RS485 NPK Sensor
#define DHT_PIN       13  // DHT11 / DHT22 Temperature & Humidity Sensor
#define DHT_TYPE      DHT11
#define MOIST_PIN     32  // Capacitive Soil Moisture Sensor (Analog ADC1)
#define NPK_RX_PIN    16  // ESP32 UART2 RX <- MAX485 RO
#define NPK_TX_PIN    17  // ESP32 UART2 TX -> MAX485 DI
#define NPK_DE_RE_PIN  4  // MAX485 DE & RE direction control (HIGH=TX, LOW=RX)

// Capacitive Soil Moisture Calibration (adjust to your probe in air vs water)
const int MOIST_AIR_RAW   = 3400; // Dry in air
const int MOIST_WATER_RAW = 1300; // Wet in water

// ==========================================
// 3. HARDWARE CONFIG & EEPROM PERSISTENCE
// ==========================================
// Relay module with optocoupler (Active-LOW). Change LOW/HIGH if Active-HIGH.
#define RELAY_ON(pin)   digitalWrite(pin, LOW)
#define RELAY_OFF(pin)  digitalWrite(pin, HIGH)

#define MAX_TIMER_SLOTS 7

struct TimerSlot {
  uint8_t  hour;
  uint8_t  minute;
  uint16_t durationMin; // Duration in minutes (matches dashboard TimerSlots)
  bool     enabled;
};

struct SystemConfig {
  uint32_t  magic;
  float     threshLow;                   // Soil moisture ON threshold (%)
  float     threshHigh;                  // Soil moisture OFF threshold (%)
  float     threshNMin;                  // Nitrogen Min (mg/kg)
  float     threshNMax;                  // Nitrogen Max (mg/kg)
  float     threshPMin;                  // Phosphorus Min (mg/kg)
  float     threshPMax;                  // Phosphorus Max (mg/kg)
  float     threshKMin;                  // Potassium Min (mg/kg)
  float     threshKMax;                  // Potassium Max (mg/kg)
  TimerSlot timers[MAX_TIMER_SLOTS];     // 7 Daily Fertigation Schedules
};

SystemConfig eepromConfig;
#define EEPROM_ADDR  0
#define EEPROM_MAGIC 0xABCD2028

// Display (1.3" IIC SH1106)
U8G2_SH1106_128X64_NONAME_F_HW_I2C display(U8G2_R0);

// DHT Sensor
DHT dht(DHT_PIN, DHT_TYPE);

// DS3231 RTC
RTC_DS3231 rtc;
bool rtcFound = false;

// Network Clients
WiFiClientSecure espClient;
PubSubClient mqtt(espClient);

// ==========================================
// 4. GLOBAL STATE & FAIL-SAFE ENGINE
// ==========================================
String currentMode       = "MANUAL"; // MANUAL, AUTO, TIMER
bool   isOfflineFallback = false;    // True when disconnected -> Forces AUTO fail-safe!

bool   valveState        = false;    // 12V Solenoid Valve state

float  thresholdLow      = 30.0;
float  thresholdHigh     = 70.0;
float  thresholdNMin     = 20.0;
float  thresholdNMax     = 50.0;
float  thresholdPMin     = 15.0;
float  thresholdPMax     = 45.0;
float  thresholdKMin     = 25.0;
float  thresholdKMax     = 65.0;

float  currentTemp       = 0.0;
float  currentHum        = 0.0;
float  currentMoisture   = 0.0;
float  currentN          = 0.0;      // Nitrogen (mg/kg)
float  currentP          = 0.0;      // Phosphorus (mg/kg)
float  currentK          = 0.0;      // Potassium (mg/kg)

// Timers (Non-blocking Millis Tracking)
unsigned long tSensor      = 0;
unsigned long tNPK         = 0;
unsigned long tOLED        = 0;
unsigned long tMQTT        = 0;
unsigned long tPageFlip    = 0;
unsigned long tDebug       = 0;
unsigned long tNetCheck    = 0;
unsigned long lastOnlineMs = 0;
unsigned long tTimerCheck  = 0;

uint8_t oledPage = 0;
#define PAGE_COUNT 4

String getTopic(String path) {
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
  EEPROM.put(EEPROM_ADDR, eepromConfig);
  EEPROM.commit();
}

void publishTimersState() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<768> doc;
  JsonArray arr = doc.to<JsonArray>();
  for (int i = 0; i < MAX_TIMER_SLOTS; i++) {
    JsonObject obj = arr.createNestedObject();
    obj["slot"]     = i + 1;
    obj["hour"]     = eepromConfig.timers[i].hour;
    obj["minute"]   = eepromConfig.timers[i].minute;
    obj["duration"] = eepromConfig.timers[i].durationMin;
    obj["enabled"]  = eepromConfig.timers[i].enabled;
  }
  String payload;
  serializeJson(doc, payload);
  mqtt.publish(getTopic("timers/state").c_str(), payload.c_str(), true);
}

// ==========================================
// 5. RS485 MODBUS RTU NPK SENSOR READER
// ==========================================
// Standard Soil NPK Sensor Modbus RTU query (Slave 0x01, Regs 0x001E..0x0020)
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
  return true;
}

// ==========================================
// 6. ACTUATOR CONTROLS & FEEDBACK
// ==========================================
void setValveState(bool state, String reason) {
  if (valveState == state) return;
  valveState = state;
  state ? RELAY_ON(RELAY_VALVE) : RELAY_OFF(RELAY_VALVE);

  if (mqtt.connected()) {
    mqtt.publish(getTopic("relay/state").c_str(), state ? "ON" : "OFF", true);
    mqtt.publish(getTopic("feedback").c_str(),
      ("12V Solenoid Valve " + String(state ? "OPEN" : "CLOSED") + " (" + reason + ")").c_str());
  }
}

void setup_wifi() {
  display.clearBuffer();
  display.setFont(u8g2_font_6x10_tr);
  display.setCursor(15, 25); display.print("CONNECTING WIFI...");
  display.setCursor(15, 45); display.print(ssid);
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
    Serial.println("\nWiFi connected successfully!");
    lastOnlineMs = millis();
  } else {
    Serial.println("\nWiFi connection timed out! Booting in OFFLINE FAIL-SAFE mode.");
  }
}

void checkMqttConnection() {
  if (WiFi.status() != WL_CONNECTED) return;

  if (!mqtt.connected()) {
    Serial.println("Attempting MQTT connection...");
    String clientId = "FUNAAB-FERT-ESP32-" + String(random(0, 1000));
    if (mqtt.connect(clientId.c_str(), mqtt_user, mqtt_pass, getTopic("log").c_str(), 0, true, "Microcontroller Offline.")) {
      Serial.println("Connected to EMQX MQTT Broker!");
      mqtt.publish(getTopic("log").c_str(), "Microcontroller Online and Connected.", true);
      lastOnlineMs = millis();
      isOfflineFallback = false;

      // Subscriptions (aligned with Web Dashboard)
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
      mqtt.subscribe(getTopic("timers/set").c_str());
      mqtt.subscribe(getTopic("timers/clearall").c_str());
      mqtt.subscribe(getTopic("time/set").c_str());
      mqtt.subscribe(getTopic("rtc/set").c_str());

      // Sync persisted state to dashboard
      mqtt.publish(getTopic("relay/state").c_str(), valveState ? "ON" : "OFF", true);
      mqtt.publish(getTopic("mode/state").c_str(), currentMode.c_str(), true);
      mqtt.publish(getTopic("threshold/low").c_str(),   String((int)thresholdLow).c_str(), true);
      mqtt.publish(getTopic("threshold/high").c_str(),  String((int)thresholdHigh).c_str(), true);
      mqtt.publish(getTopic("threshold/n_min").c_str(), String((int)thresholdNMin).c_str(), true);
      mqtt.publish(getTopic("threshold/n_max").c_str(), String((int)thresholdNMax).c_str(), true);
      mqtt.publish(getTopic("threshold/p_min").c_str(), String((int)thresholdPMin).c_str(), true);
      mqtt.publish(getTopic("threshold/p_max").c_str(), String((int)thresholdPMax).c_str(), true);
      mqtt.publish(getTopic("threshold/k_min").c_str(), String((int)thresholdKMin).c_str(), true);
      mqtt.publish(getTopic("threshold/k_max").c_str(), String((int)thresholdKMax).c_str(), true);
      publishTimersState();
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

  // 1. MANUAL CONTROLS (Only accepted in MANUAL mode when online)
  if (currentMode == "MANUAL" && !isOfflineFallback) {
    if (topicStr == getTopic("relay/state")) {
      if (msgTemp == "ON")       setValveState(true,  "Manual Command");
      else if (msgTemp == "OFF") setValveState(false, "Manual Command");
    }
  }

  // 2. MODE CONTROL
  if (topicStr == getTopic("mode/state")) {
    if (msgTemp == "MANUAL" || msgTemp == "AUTO" || msgTemp == "TIMER") {
      currentMode = msgTemp;
      mqtt.publish(getTopic("feedback").c_str(), ("Mode set to " + currentMode).c_str());
      if (valveState) setValveState(false, "Mode change reset");
    }
  }

  // 3. THRESHOLDS (Saved immediately to EEPROM)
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

  // 4. TIMERS (Supports single-slot JSON object from dashboard OR full array)
  if (topicStr == getTopic("timers/set")) {
    StaticJsonDocument<768> doc;
    DeserializationError err = deserializeJson(doc, msgTemp);
    if (!err) {
      if (doc.is<JsonArray>()) {
        JsonArray arr = doc.as<JsonArray>();
        int idx = 0;
        for (JsonObject slot : arr) {
          if (idx < MAX_TIMER_SLOTS) {
            eepromConfig.timers[idx].hour        = slot["hour"] | (slot["startHour"] | 6);
            eepromConfig.timers[idx].minute      = slot["minute"] | (slot["startMinute"] | 0);
            eepromConfig.timers[idx].durationMin = slot["duration"] | 30;
            eepromConfig.timers[idx].enabled     = slot["enabled"] | false;
            idx++;
          }
        }
      } else if (doc.is<JsonObject>()) {
        int slotNum = doc["slot"] | 0;
        if (slotNum >= 1 && slotNum <= MAX_TIMER_SLOTS) {
          int idx = slotNum - 1;
          eepromConfig.timers[idx].hour        = doc["hour"] | 6;
          eepromConfig.timers[idx].minute      = doc["minute"] | 0;
          eepromConfig.timers[idx].durationMin = doc["duration"] | 30;
          eepromConfig.timers[idx].enabled     = doc["enabled"] | false;
        }
      }
      saveConfigToEEPROM();
      publishTimersState();
      Serial.println("[EEPROM] Timer schedule updated and saved!");
      mqtt.publish(getTopic("feedback").c_str(), "Fertigation timers saved to EEPROM");
    }
  }

  if (topicStr == getTopic("timers/clearall")) {
    for (int i = 0; i < MAX_TIMER_SLOTS; i++) {
      eepromConfig.timers[i].enabled = false;
    }
    saveConfigToEEPROM();
    publishTimersState();
    mqtt.publish(getTopic("feedback").c_str(), "All fertigation timers cleared");
  }

  // 5. RTC SYNCHRONIZATION (Supports YYYY,MM,DD,HH,MM,SS and YYYY-MM-DDTHH:MM:SS)
  if (topicStr == getTopic("time/set") || topicStr == getTopic("rtc/set")) {
    if (rtcFound) {
      int y = 0, m = 0, d = 0, hh = 0, mm = 0, ss = 0;
      if (sscanf(msgTemp.c_str(), "%d,%d,%d,%d,%d,%d", &y, &m, &d, &hh, &mm, &ss) == 6 ||
          sscanf(msgTemp.c_str(), "%d-%d-%dT%d:%d:%d", &y, &m, &d, &hh, &mm, &ss) == 6) {
        rtc.adjust(DateTime(y, m, d, hh, mm, ss));
        mqtt.publish(getTopic("feedback").c_str(), "DS3231 RTC synchronized.");
        Serial.printf("[RTC] Adjusted to %04d-%02d-%02d %02d:%02d:%02d\n", y, m, d, hh, mm, ss);
      }
    }
  }
}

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
      display.setCursor(0, 35); display.print("12V V:"); display.print(valveState ? "OPEN" : "CLOSED");
      display.setCursor(0, 47); display.print("Lo ON<"); display.print(thresholdLow, 0); display.print("%");
      display.setCursor(0, 59); display.print("Hi OFF>"); display.print(thresholdHigh, 0); display.print("%");
      break;

    case 2:
      display.setCursor(0, 10); display.print("SOIL NPK");
      display.setCursor(0, 23); display.print("N :"); display.print(currentN, 1); display.print(" mg/kg");
      display.setCursor(0, 35); display.print("P :"); display.print(currentP, 1); display.print(" mg/kg");
      display.setCursor(0, 47); display.print("K :"); display.print(currentK, 1); display.print(" mg/kg");
      display.setCursor(0, 59); display.print("Kit:"); display.print(KIT_ID);
      break;

    case 3:
      display.setCursor(0, 10); display.print("SYSTEM STATUS");
      display.setCursor(0, 23); display.print("WiFi:"); display.print(WiFi.status() == WL_CONNECTED ? "OK" : "NO-LINK");
      display.setCursor(0, 35); display.print("MQTT:"); display.print(mqtt.connected() ? "OK" : "NO-LINK");
      display.setCursor(0, 47); display.print("RTC :"); display.print(rtcFound ? "DS3231 OK" : "MISSING");
      if (rtcFound) {
        DateTime now = rtc.now();
        char buf[12];
        snprintf(buf, sizeof(buf), "%02d:%02d:%02d", now.hour(), now.minute(), now.second());
        display.setCursor(0, 59); display.print("Time:"); display.print(buf);
      } else {
        display.setCursor(0, 59); display.print("Time:--:--:--");
      }
      break;
  }
  display.sendBuffer();
}

// ==========================================
// 7. SETUP
// ==========================================
void setup() {
  Serial.begin(115200);

  // Initialize RS485 UART2 for NPK Sensor
  pinMode(NPK_DE_RE_PIN, OUTPUT);
  digitalWrite(NPK_DE_RE_PIN, LOW);
  Serial2.begin(4800, SERIAL_8N1, NPK_RX_PIN, NPK_TX_PIN); // Standard NPK sensor baud (4800 or 9600)

  // Initialize EEPROM & Restore Config
  EEPROM.begin(512);
  EEPROM.get(EEPROM_ADDR, eepromConfig);

  if (eepromConfig.magic == EEPROM_MAGIC) {
    Serial.println("[EEPROM] Valid fertigation configuration restored from memory.");
    thresholdLow  = eepromConfig.threshLow;
    thresholdHigh = eepromConfig.threshHigh;
    thresholdNMin = eepromConfig.threshNMin;
    thresholdNMax = eepromConfig.threshNMax;
    thresholdPMin = eepromConfig.threshPMin;
    thresholdPMax = eepromConfig.threshPMax;
    thresholdKMin = eepromConfig.threshKMin;
    thresholdKMax = eepromConfig.threshKMax;
  } else {
    Serial.println("[EEPROM] Formatting EEPROM with factory defaults...");
    eepromConfig.magic      = EEPROM_MAGIC;
    eepromConfig.threshLow  = 30.0f;
    eepromConfig.threshHigh = 70.0f;
    eepromConfig.threshNMin = 20.0f;
    eepromConfig.threshNMax = 50.0f;
    eepromConfig.threshPMin = 15.0f;
    eepromConfig.threshPMax = 45.0f;
    eepromConfig.threshKMin = 25.0f;
    eepromConfig.threshKMax = 65.0f;
    for (int i = 0; i < MAX_TIMER_SLOTS; i++) {
      eepromConfig.timers[i].hour        = 6 + (i * 2);
      eepromConfig.timers[i].minute      = 0;
      eepromConfig.timers[i].durationMin = 30;
      eepromConfig.timers[i].enabled     = false;
    }
    EEPROM.put(EEPROM_ADDR, eepromConfig);
    EEPROM.commit();
  }

  // Setup 12V Solenoid Valve Relay
  pinMode(RELAY_VALVE, OUTPUT);
  RELAY_OFF(RELAY_VALVE);

  // Setup I2C Display & DS3231 RTC
  Wire.begin(21, 22);
  if (rtc.begin()) {
    rtcFound = true;
    Serial.println("[RTC] DS3231 Real-Time Clock initialized.");
  } else {
    Serial.println("[RTC] Warning: DS3231 RTC not detected.");
  }

  display.begin();
  display.clearBuffer();
  display.setFont(u8g2_font_6x10_tr);
  display.setCursor(28, 22); display.print("FUNAAB SMART");
  display.setCursor(31, 38); display.print("FERTIGATION");
  display.setCursor(46, 54); display.print("SYSTEM");
  display.sendBuffer();
  delay(2500);

  dht.begin();
  setup_wifi();

  espClient.setInsecure(); // Allows TLS to EMQX without pinning Root CA (or use setCACert for production)
  mqtt.setServer(mqtt_server, mqtt_port);
  mqtt.setBufferSize(1024);
  mqtt.setCallback(mqttCallback);
}

// ==========================================
// 8. MAIN LOOP & OFFLINE RESILIENCE ENGINE
// ==========================================
void loop() {
  unsigned long now = millis();

  // 1. Non-blocking Network Management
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
  } else {
    // OFFLINE OVERRIDE PRINCIPLE:
    // If disconnected for > 15 seconds, automatically override into AUTO mode!
    if (now - lastOnlineMs > 15000) {
      if (!isOfflineFallback) {
        Serial.println("\n[ALERT] Connection Lost! Activating OFFLINE AUTO OVERRIDE.");
        isOfflineFallback = true;
      }
    }
  }

  String effectiveMode = isOfflineFallback ? "AUTO" : currentMode;

  // 2. Read DHT & Capacitive Soil Moisture (Every 2 seconds)
  if (now - tSensor >= 2000) {
    tSensor = now;

    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t)) currentTemp = t;
    if (!isnan(h)) currentHum  = h;

    int rawM = analogRead(MOIST_PIN);
    currentMoisture = map(rawM, MOIST_AIR_RAW, MOIST_WATER_RAW, 0, 100);
    currentMoisture = constrain(currentMoisture, 0, 100);
  }

  // 3. Read RS485 NPK Sensor (Every 5 seconds)
  if (now - tNPK >= 5000) {
    tNPK = now;
    if (!readNPKSensor()) {
      Serial.println("[NPK] Sensor read timeout or invalid CRC (check RS485 wiring/baud)");
    }
  }

  // 4. AUTONOMOUS & OFFLINE FAIL-SAFE ACTUATOR LOGIC (Valve)
  if (effectiveMode == "AUTO") {
    bool npkLow  = (currentN < thresholdNMin) || (currentP < thresholdPMin) || (currentK < thresholdKMin);
    bool npkHigh = (currentN >= thresholdNMax) || (currentP >= thresholdPMax) || (currentK >= thresholdKMax);

    if ((currentMoisture <= thresholdLow || (npkLow && !npkHigh && currentMoisture < thresholdHigh)) && !valveState) {
      String reason = (currentMoisture <= thresholdLow)
        ? (isOfflineFallback ? "Offline-Auto Moisture Low" : "Auto Moisture Low")
        : (isOfflineFallback ? "Offline-Auto NPK Below Min" : "Auto NPK Below Min");
      setValveState(true, reason);
    } else if ((currentMoisture >= thresholdHigh || (npkHigh && currentMoisture > thresholdLow) || (!npkLow && currentMoisture > thresholdLow)) && valveState) {
      setValveState(false, isOfflineFallback ? "Offline-Auto Target Reached" : "Auto Target Reached");
    }
  }

  // 5. TIMER MODE SCHEDULE LOGIC (Via DS3231 RTC)
  if (effectiveMode == "TIMER" && rtcFound && (now - tTimerCheck >= 1000)) {
    tTimerCheck = now;
    DateTime currentTime = rtc.now();
    bool shouldFertigate = false;

    long currentSec = (currentTime.hour() * 3600L) + (currentTime.minute() * 60L) + currentTime.second();

    for (int i = 0; i < MAX_TIMER_SLOTS; i++) {
      if (eepromConfig.timers[i].enabled) {
        long slotStartSec = (eepromConfig.timers[i].hour * 3600L) + (eepromConfig.timers[i].minute * 60L);
        long slotEndSec   = slotStartSec + ((long)eepromConfig.timers[i].durationMin * 60L);

        if (currentSec >= slotStartSec && currentSec < slotEndSec) {
          shouldFertigate = true;
          break;
        }
      }
    }

    if (shouldFertigate && !valveState) {
      setValveState(true, "RTC Timer Triggered");
    } else if (!shouldFertigate && valveState) {
      setValveState(false, "RTC Timer Elapsed");
    }
  }

  // 6. OLED Refresh & Auto Page Flip
  if (now - tOLED >= 500) {
    tOLED = now;
    showOLED();
  }

  if (now - tPageFlip >= 4000) {
    tPageFlip = now;
    oledPage = (oledPage + 1) % PAGE_COUNT;
  }

  // 7. MQTT Telemetry Publish (Every 3 seconds when online)
  if (now - tMQTT >= 3000) {
    tMQTT = now;
    if (mqtt.connected()) {
      mqtt.publish(getTopic("sensor/moisture").c_str(),    String(currentMoisture, 1).c_str());
      mqtt.publish(getTopic("sensor/temperature").c_str(), String(currentTemp, 1).c_str());
      mqtt.publish(getTopic("sensor/humidity").c_str(),    String(currentHum, 1).c_str());
      mqtt.publish(getTopic("sensor/nitrogen").c_str(),    String(currentN, 1).c_str());
      mqtt.publish(getTopic("sensor/phosphorus").c_str(),  String(currentP, 1).c_str());
      mqtt.publish(getTopic("sensor/potassium").c_str(),   String(currentK, 1).c_str());

      if (rtcFound) {
        DateTime rtcNow = rtc.now();
        char timeBuf[20];
        snprintf(timeBuf, sizeof(timeBuf), "%04d-%02d-%02d %02d:%02d:%02d",
          rtcNow.year(), rtcNow.month(), rtcNow.day(),
          rtcNow.hour(), rtcNow.minute(), rtcNow.second());
        mqtt.publish(getTopic("time/current").c_str(), timeBuf);
      }
    }
  }

  // 8. Serial Debug Monitor (Every 5 seconds)
  if (now - tDebug >= 5000) {
    tDebug = now;
    Serial.println("========================================");
    Serial.printf("[SYSTEM] %s | Mode: %s (%s)\n", KIT_ID.c_str(), effectiveMode.c_str(), isOfflineFallback ? "OFFLINE-OVERRIDE" : "ONLINE");
    Serial.printf("[SENSOR] Temp=%.1fC  Hum=%.0f%%  Moisture=%.0f%%\n", currentTemp, currentHum, currentMoisture);
    Serial.printf("[N-P-K ] N=%.1f mg/kg  P=%.1f mg/kg  K=%.1f mg/kg\n", currentN, currentP, currentK);
    Serial.printf("[ACTUAT] 12V Solenoid Valve=%s\n", valveState ? "OPEN" : "CLOSED");
    Serial.printf("[THRESH] MoistLow=%.0f%%  MoistHigh=%.0f%%\n", thresholdLow, thresholdHigh);
    Serial.printf("[NETWRK] WiFi=%s  MQTT=%s\n", WiFi.status() == WL_CONNECTED ? "CONNECTED" : "OFFLINE", mqtt.connected() ? "CONNECTED" : "OFFLINE");
    Serial.println("========================================\n");
  }
}
