#include <WiFi.h>
#include <HTTPClient.h>

// ---------- Configuration ----------
const char* WIFI_SSID     = "Fathima’s iPhone";
const char* WIFI_PASSWORD = "shaaaaazni";   // <-- Replace with your Wi-Fi password
const char* SERVER_URL    = "http://192.168.31.97:3000/api/sensor-data";
const char* DEVICE_KEY    = "ea849984625f66b5e544376d9e34cd4725b4f5f49740cf19";
const char* DEVICE_ID     = "esp32-savebite-1";
const int   FOOD_ITEM_ID  = 3;

#define MQ135_PIN 34
const unsigned long WIFI_TIMEOUT_MS  = 15000;
const unsigned long POST_INTERVAL_MS = 10000;

unsigned long lastPostMs = 0;

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to Wi-Fi: ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - start) < WIFI_TIMEOUT_MS) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi connected. IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("ERROR: Wi-Fi connection failed (timeout).");
  }
}

int readMq135Average(int samples = 10) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += analogRead(MQ135_PIN);
    delay(10);
  }
  return (int)(sum / samples);
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println();
  Serial.println("=== SaveBite ESP32 MQ-135 Node ===");
  analogReadResolution(12); // 0 - 4095
  connectWiFi();
}

void loop() {
  unsigned long now = millis();

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WARNING: Wi-Fi disconnected. Reconnecting...");
    connectWiFi();
  }

  if (now - lastPostMs < POST_INTERVAL_MS) return;
  lastPostMs = now;

  int mq135Raw = readMq135Average(10);
  float aoVoltage = (mq135Raw / 4095.0f) * 3.3f * 2.0f;
  Serial.print("MQ-135 avg raw: ");
  Serial.print(mq135Raw);
  Serial.print(" | AO voltage: ");
  Serial.print(aoVoltage, 2);
  Serial.println(" V");

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("SKIP POST: Wi-Fi not connected.");
    return;
  }

  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  String payload = String("{\"food_item_id\":") + FOOD_ITEM_ID +
                   ",\"air_quality\":" + mq135Raw +
                   ",\"device_id\":\"" + DEVICE_ID + "\"}";

  int code = http.POST(payload);
  if (code > 0) {
    Serial.print("POST /api/sensor-data -> HTTP ");
    Serial.println(code);
  } else {
    Serial.print("ERROR: HTTP POST failed: ");
    Serial.println(http.errorToString(code));
  }
  http.end();
}