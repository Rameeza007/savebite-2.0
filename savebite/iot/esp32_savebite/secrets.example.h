// Copy this file to "secrets.h" and fill in your own values. Never upload secrets.h to GitHub.
#define WIFI_SSID       "your-wifi-or-phone-hotspot-name"
#define WIFI_PASSWORD   "your-wifi-password"

// Your laptop's address on that Wi-Fi (the server prints it when it starts) and the server port
#define SERVER_URL      "http://192.168.1.10:3000/api/sensor-data"

// Must be the same as DEVICE_KEY in the server's .env file
#define DEVICE_KEY      "change-me-too"

// The listing these readings belong to. The donor sees the "Listing number" on each listing card.
#define FOOD_ITEM_ID    1
#define DEVICE_ID       "esp32-box-1"
