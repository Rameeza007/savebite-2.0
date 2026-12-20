# SaveBite sensor box (ESP32 + DHT11 + MQ-135)

The sensor box sits next to the food and sends readings to the SaveBite server over Wi-Fi.
Receivers (and donors) can then open **Sensor readings** on a listing and see them.

**What the readings mean, and do not mean**

- **DHT11** measures the temperature and humidity of the *air around the food*, not the food's own temperature.
- **MQ-135** gives an *experimental* air-quality value (a raw number that changes with certain gases). It is not calibrated and it **cannot tell whether food is spoiled**.
- The readings are extra information. They **do not certify that food is safe to eat**.

## Parts

ESP32 development board, DHT11 sensor (or module), MQ-135 module, 10 kΩ and 15 kΩ resistors, breadboard, jumper wires, USB cable and a power bank.

## Wiring

| From | To ESP32 | Notes |
|---|---|---|
| DHT11 VCC | 3V3 | |
| DHT11 DATA | GPIO 4 | Bare 4-pin sensors need a 10 kΩ resistor between DATA and 3V3. Most 3-pin modules already have it. |
| DHT11 GND | GND | |
| MQ-135 VCC | VIN (5 V from USB) | The MQ-135 heater needs 5 V |
| MQ-135 GND | GND | |
| MQ-135 AO | **voltage divider**, then GPIO 34 | See below |

**Why the divider matters.** The MQ-135 module runs on 5 V, so its analog output can reach about 5 V, but ESP32 pins only tolerate 3.3 V. Connect: `AO → 10 kΩ → GPIO 34 → 15 kΩ → GND`. At 5 V that gives about 3.0 V at the pin. Do not connect AO straight to the ESP32.

**Warm-up.** The MQ-135 heats up and needs several minutes (ideally much longer on first use) before its readings settle.

## Setup

1. Install the **Arduino IDE** and add ESP32 board support.
2. Install the libraries **DHT sensor library** and **Adafruit Unified Sensor** (both by Adafruit).
3. Copy `esp32_savebite/secrets.example.h` to `esp32_savebite/secrets.h` and fill in:
   - your Wi-Fi or phone-hotspot name and password,
   - `SERVER_URL`: your laptop's address on that same Wi-Fi (the server prints it when it starts, for example `http://192.168.1.10:3000/api/sensor-data`),
   - `DEVICE_KEY`: the same value as `DEVICE_KEY` in the server's `.env`,
   - `FOOD_ITEM_ID`: the **Listing number** shown on the donor's listing card.
4. Open `esp32_savebite/esp32_savebite.ino`, choose your ESP32 board and port, upload, and open the Serial Monitor at 115200 baud. You should see `-> 201` after each send.

The laptop running the server and the ESP32 must be on the **same Wi-Fi network**. If the box travels with a driver, the driver's phone hotspot can provide the internet (the laptop or server must still be reachable from it).

## No hardware yet?

Use the simulator. It sends believable readings in the same format:

```
node iot/simulate-sensor.js --food 1
```

Options: `--url`, `--key`, `--device`, `--interval` (seconds), `--count`.

## Security note

The demo sends the device key over plain `http`, which is fine on your own network but not on the open internet. If you deploy the server online, use `https` and a long random `DEVICE_KEY`.
