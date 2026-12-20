/*
  SaveBite sensor box: ESP32 + DHT11 + MQ-135

  Every 30 seconds the ESP32 reads the sensors and sends them to the SaveBite server
  with an HTTP POST to /api/sensor-data.

  - DHT11  : temperature and humidity of the AIR around the food (not the food itself)
  - MQ-135 : experimental air-quality value (raw analog reading, not calibrated, and it
             does NOT detect spoiled food)

  Before uploading:
    1. Copy secrets.example.h to secrets.h and fill in your Wi-Fi, server address and keys.
    2. Install the library "DHT sensor library" by Adafruit (and "Adafruit Unified Sensor") in the Arduino IDE.
    3. Select your ESP32 board and upload.
*/
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include "secrets.h"

#define DHT_PIN 4        // DHT11 data pin
#define DHT_TYPE DHT11
#define MQ135_PIN 34     // MQ-135 analog output, through a voltage divider (see iot/README.md)

const unsigned long SEND_INTERVAL_MS = 30000;

DHT dht(DHT_PIN, DHT_TYPE);
unsigned long lastSend = 0;
bool firstRun = true;

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Connecting to Wi-Fi");
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nConnected, IP address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\nCould not connect. Will try again.");
  }
}

// Average of 16 samples to smooth out noise
int readAirQuality() {
  long sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogRead(MQ135_PIN);
    delay(5);
  }
  return (int)(sum / 16);
}

void sendReading() {
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("DHT11 read failed, skipping this reading.");
    return;
  }
  int airQuality = readAirQuality();

  char json[200];
  snprintf(json, sizeof(json),
           "{\"food_item_id\":%d,\"temperature\":%.1f,\"humidity\":%.1f,\"air_quality\":%d,\"device_id\":\"%s\"}",
           FOOD_ITEM_ID, temperature, humidity, airQuality, DEVICE_ID);

  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);
  int code = http.POST(json);
  Serial.printf("POST %s -> %d  %s\n", SERVER_URL, code, json);
  if (code <= 0) {
    Serial.printf("Request failed: %s\n", http.errorToString(code).c_str());
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  dht.begin();
  analogReadResolution(12);                      // readings from 0 to 4095
  analogSetPinAttenuation(MQ135_PIN, ADC_11db);  // measures up to about 3.3 V
  connectWifi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWifi();

  if (firstRun || millis() - lastSend >= SEND_INTERVAL_MS) {
    firstRun = false;
    lastSend = millis();
    if (WiFi.status() == WL_CONNECTED) sendReading();
  }
  delay(100);
}
