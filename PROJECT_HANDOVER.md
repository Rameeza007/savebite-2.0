# SaveBite — Project Handover Guide

## 1. What It Is
SaveBite is a web app that connects **donors** (restaurants, events, households with surplus food) with **receivers** (NGOs, volunteers, individuals) so good food is shared instead of wasted.

**Flow from listing to pickup:**
`available` → (receiver requests) → `requested` → (donor accepts) → `accepted` → (donor marks collected) → `picked_up`
- Donors can decline a request (returns listing to `available`) or delete an unrequested listing.
- Receivers can cancel their request.
- Donor contact email is shared with the receiver **only after** the donor accepts.

**Features:**
- Role-based sign-up & login (Donor / Receiver) with `bcryptjs` passwords and JWT sessions.
- Flexible food listings: quantity + unit (`kg`, `g`, `litres`, `servings`, `packets`, `pieces`), `BULK_THRESHOLD_KG = 5` badge & transport note, optional category, veg/non-veg/vegan, prepared/best-before/expiry times, storage notes, allergens, packaging, and optional photo URL.
- Receiver filters (category, dietary, bulk only, expiring soon) and sorting (newest, expiring soonest, largest quantity).
- Optional ESP32 + MQ-135 sensor panel showing live air-quality readings.

---

## 2. Tech Stack & Folder Tree
**Stack:** Node.js, Express.js, SQLite (`better-sqlite3` with `node:sqlite` fallback), `bcryptjs`, `jsonwebtoken`, plain HTML/CSS/JS, and Arduino C++ for ESP32.

```text
SaveBite_project/
├── savebite/
│   ├── server.js               # Express server (serves public/ and /api/* on 0.0.0.0:3000)
│   ├── .env.example            # Template for PORT, JWT_SECRET, DEVICE_KEY
│   ├── lib/
│   │   ├── config.js           # Loads .env settings and defaults
│   │   ├── db.js               # SQLite schema and safe migrations
│   │   ├── routes.js           # All REST API routes and role checks
│   │   ├── security.js         # Password hashing (bcryptjs) and JWT sign/verify
│   │   └── validate.js         # Input validation and BULK_THRESHOLD_KG = 5
│   ├── public/
│   │   ├── index.html          # Home page (hero, food carousel, 3-step guide)
│   │   ├── auth.html           # Split login/register page with Donor/Receiver tabs
│   │   ├── dashboard.html      # Donor & receiver dashboard + sensor modal
│   │   ├── css/style.css       # Shared styles and CSS variables
│   │   ├── js/                 # common.js, auth.js, carousel.js, dashboard.js
│   │   └── images/             # Hero and carousel photos
│   ├── scripts/seed.js         # Creates demo accounts and sample listings
│   ├── iot/simulate-sensor.js  # Node.js simulator for testing without hardware
│   └── tests/api.test.js       # 16 automated API tests (node --test)
└── iot-firmware/
    └── savebite_esp32/
        └── savebite_esp32.ino  # ESP32 Arduino sketch (MQ-135)
```

---

## 3. Database
- **File:** `savebite/data/savebite.db` (created automatically on first run).
- **Tables:**
  1. `users`: `id`, `name`, `email`, `password_hash`, `role` (`donor` | `receiver`), `created_at`
  2. `food_items`: `id`, `donor_id` (→ `users.id`), `title`, `description`, `quantity_kg`, `quantity_value`, `quantity_unit`, `bulk_transport_needed`, `category`, `dietary`, `prepared_at`, `best_before`, `storage_notes`, `allergens`, `packaging`, `location`, `pickup_time`, `expires_at`, `photo_url`, `status`, `receiver_id` (→ `users.id`), `request_note`, `created_at`, `updated_at`
  3. `sensor_readings`: `id`, `food_item_id` (→ `food_items.id`, `ON DELETE CASCADE`), `temperature` (nullable), `humidity` (nullable), `air_quality`, `recorded_at`, `device_id`
- **Open in DB Browser for SQLite:** Open the app → **Open Database** → select `savebite/data/savebite.db` → use **Browse Data** to inspect tables.

---

## 4. API Routes

| Method & Path | Who | Example / Notes |
|---|---|---|
| `GET /api/health` | Anyone | `{ "ok": true }` |
| `GET /api/impact` | Anyone | `{ "total_kg": 12.5, "items_shared": 20 }` |
| `POST /api/register` | Anyone | `{ "name": "Ali", "email": "...", "password": "...", "role": "donor" }` |
| `POST /api/login` | Anyone | `{ "email": "...", "password": "..." }` → returns `{ token, user }` |
| `GET /api/me` | Logged in | Returns current user |
| `GET /api/foods` | Logged in | Donors: own listings; Receivers: `available` + own requests |
| `POST /api/foods` | Donor | Creates a listing (`title`, `quantity_value`, `quantity_unit`, `location`, `pickup_time`, etc.) |
| `POST /api/foods/:id/request` | Receiver | `{ "note": "On my way" }` |
| `POST /api/foods/:id/respond` | Donor | `{ "decision": "accept" }` or `"decline"` |
| `POST /api/foods/:id/picked-up` | Donor | Marks accepted listing as `picked_up` |
| `POST /api/foods/:id/cancel` | Receiver | Cancels own request |
| `DELETE /api/foods/:id` | Donor | Deletes unrequested listing |
| `POST /api/sensor-data` | Device key | Header `x-device-key`; body `{ "food_item_id": 3, "air_quality": 385, "device_id": "esp32-savebite-1" }` |
| `GET /api/sensor-data/:foodId` | Logged in | Recent readings, newest first (`?limit=` up to 200) |
| `GET /api/sensor-data/:foodId/latest` | Logged in | Newest reading |

---

## 5. IoT Integration (Currently Using MQ-135 Only)
- **Parts:** ESP32 DevKit (30-pin), MQ-135 gas sensor, two 10 kΩ resistors (voltage divider), external 5 V supply for MQ-135. *(DHT11 is currently disconnected; `USE_DHT` is `false`.)*
- **Wiring:**
  - MQ-135 `VCC` → external `5V` supply
  - MQ-135 `GND` → common `GND` (shared with ESP32 `GND`)
  - MQ-135 `AO` → `10 kΩ` + `10 kΩ` voltage divider → ESP32 `GPIO 34`
  - MQ-135 `DO` → unused
- **How it works:** Every **10 seconds**, the ESP32 averages 10 analog samples on `GPIO 34` and sends `POST /api/sensor-data` with header `x-device-key` and JSON `{ "food_item_id": 3, "air_quality": <raw 0-4095>, "device_id": "esp32-savebite-1" }`. The server checks `x-device-key` against `DEVICE_KEY` in `.env`, verifies `food_item_id` exists, and saves the row. The dashboard's **Sensor readings** modal polls every 5 seconds and shows the latest value, a sparkline, and an online/offline badge (< 30 s).
- **Important disclaimer:** The MQ-135 value is a **raw, experimental signal** of the air around the food. It does **not** detect spoilage or certify food safety.

---

## 6. Wi-Fi Setup for the ESP32
- Both the ESP32 and your laptop must be on the **same 2.4 GHz network** (a phone hotspot works).
- On an **iPhone hotspot**, turn **Maximize Compatibility** ON (forces 2.4 GHz).
- Avoid special characters in hotspot names (such as a curly apostrophe `’` in an iPhone name), as they can fail to match—use a simple ASCII name.
- Run `ipconfig` on your laptop to find its IPv4 address, set `SERVER_URL` in `iot-firmware/savebite_esp32/savebite_esp32.ino` to `http://<that-IP>:3000/api/sensor-data`, and re-upload whenever the network changes.
- Keep your Wi-Fi name and password **only** in your local `.ino` sketch—never commit them to Git.

---

## 7. How to Run It
```powershell
cd savebite
npm install
copy .env.example .env      # Set your own JWT_SECRET and DEVICE_KEY
npm run seed                # Creates demo accounts and sample food
npm start                   # Starts server at http://localhost:3000
npm test                    # Runs all 16 automated tests
```
**Demo accounts** (password: `Password123`):
- Donor: `donor@savebite.demo`
- Receiver: `receiver@savebite.demo`

---

## 8. 3-Minute Demo Script
1. Open `http://localhost:3000` and log in as **Donor** (`donor@savebite.demo`) in one window and **Receiver** (`receiver@savebite.demo`) in a private window.
2. **Donor:** Create a new listing (e.g. `6 kg` rice—shows the **Bulk donation** badge).
3. **Receiver:** Filter/browse *Available food*, click **Request this food**, and send a note.
4. **Donor:** Click **Accept** on the request.
5. **Receiver:** See the donor's contact email appear under *Your requests*.
6. **Sensor:** Run `node iot/simulate-sensor.js --food 3` (or power the ESP32) and click **Sensor readings** on listing `3` to see live updates.
7. **Donor:** Click **Mark as picked up**.

---

## 9. Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `E BOD: Brownout detector` | MQ-135 heater draws too much current from ESP32/USB | Power MQ-135 from an external 5 V supply with common GND |
| ESP32 won't connect to Wi-Fi | 5 GHz network or special characters in SSID | Use 2.4 GHz (iPhone: Maximize Compatibility) and simple ASCII SSID |
| `401 Invalid or missing device key` | `DEVICE_KEY` mismatch | Match `DEVICE_KEY` in `.ino` and `savebite/.env` |
| `404 Food listing not found` | `FOOD_ITEM_ID` doesn't exist | Check listing ID on donor dashboard or run `npm run seed` |
| `EADDRINUSE` on port 3000 | Another server is already running | Stop the other Node process or change `PORT` in `.env` |
| Login says wrong tab | Account role doesn't match selected Donor/Receiver tab | Switch to the matching role tab on `auth.html` |

---

## 10. Known Limitations & Likely Judge Questions
- **Limitations:** No email/SMS notifications; no local image file upload (uses `photo_url` links); JWT stored in `localStorage`; MQ-135 is experimental and not a food-safety certification.
- **Q: Does the sensor prove food is safe to eat?** *No—it only shows raw experimental air-quality readings around the food.*
- **Q: What happens if a receiver requests food at the same time as another?** *The SQL `UPDATE ... WHERE status = 'available'` is atomic, so only the first succeeds and the second gets `409 Conflict`.*
- **Q: Why use a voltage divider on MQ-135?** *MQ-135 outputs up to 5 V on `AO`, while ESP32 `GPIO 34` is 3.3 V max; two 10 kΩ resistors halve the voltage safely.*
