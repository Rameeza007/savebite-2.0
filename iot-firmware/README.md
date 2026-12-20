# SaveBite ESP32 Firmware (`iot-firmware`)

## Hardware Connections
- **DHT11**: VCC → ESP32 `3V3`, DATA → `GPIO 4`, GND → `GND`
- **MQ-135**: VCC → `5V` supply, GND → common `GND`, AO → 10 kΩ + 10 kΩ voltage divider → `GPIO 34`, DO → unused

## Required Libraries (Arduino IDE / Arduino CLI)
- **DHT sensor library** by Adafruit (and its dependency **Adafruit Unified Sensor**)
- **ESP32 board package** (`esp32` by Espressif Systems)

## Before Uploading
1. Open `savebite_esp32/savebite_esp32.ino`.
2. Set `WIFI_SSID` and `WIFI_PASSWORD`.
3. Select your exact **ESP32 board** and **COM port** in Arduino IDE (or `arduino-cli`).
4. Open Serial Monitor at **115200 baud**.
