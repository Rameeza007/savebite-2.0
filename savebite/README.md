# SaveBite: food donation and redistribution platform

A web app where **donors** list surplus food and **receivers** browse it, request it and arrange pickup.
An optional **ESP32 sensor box** (DHT11 + MQ-135) can attach temperature, humidity and air-quality readings to a donation.

## What is in the project

| Feature | Where |
|---|---|
| Separate donor / receiver sign-up and login (bcrypt-hashed passwords, JWT sessions) | `lib/routes.js`, `lib/security.js`, `public/auth.html` |
| Donors list food (name, quantity, location, pickup time, description) | donor dashboard |
| Receivers browse available food | receiver dashboard |
| Pickup coordination: request, accept or decline, picked up, cancel | `lib/routes.js` |
| Sensor readings stored per donation and shown to receivers | `sensor_readings` table, `/api/sensor-data` |
| ESP32 code and a sensor simulator | `iot/` |

**Stack:** Node.js, Express.js, SQLite, bcrypt (via `bcryptjs`), JWT, REST API, plain HTML, CSS and JavaScript.

## Run it

Needs Node.js 18 or newer.

```
npm install
cp .env.example .env        # then edit .env (Windows: copy .env.example .env)
npm run seed                # optional: demo accounts and sample food
npm start
```

Open http://localhost:3000.

Demo accounts created by `npm run seed` (password `Password123`): `donor@savebite.demo` and `receiver@savebite.demo`.

If `better-sqlite3` fails to install on your machine, the app automatically uses Node's built-in SQLite instead (needs Node 22.5 or newer).

## A 3-minute demo

1. Log in as the donor in one browser window and as the receiver in a private window.
2. **Donor:** list a food item. Note its **Listing number**.
3. **Receiver:** the listing appears under *Available food*. Click **Request this food** and add a note.
4. **Donor:** the listing now shows who asked. Click **Accept**.
5. **Receiver:** *Your requests* now shows the donor's contact email.
6. In a terminal run `node iot/simulate-sensor.js --food <Listing number>`, then click **Sensor readings** on the listing. The numbers update every few seconds.
7. **Donor:** click **Mark as picked up**.

## How a request moves

`available` → (receiver requests) → `requested` → (donor accepts) → `accepted` → (donor marks collected) → `picked_up`

The donor can decline (back to `available`) and the receiver can cancel. Only listings nobody has requested can be removed. The donor's email is shown to the receiver only after the donor accepts.

## API

| Method and path | Who | What it does |
|---|---|---|
| `POST /api/register` | anyone | Create an account (`name`, `email`, `password`, `role`: `donor` or `receiver`) |
| `POST /api/login` | anyone | Returns a token and the user |
| `GET /api/me` | logged in | The current user |
| `GET /api/foods` | logged in | Donors: their listings. Receivers: available food plus their own requests |
| `POST /api/foods` | donor | Create a listing |
| `POST /api/foods/:id/request` | receiver | Ask for a listing (optional `note`) |
| `POST /api/foods/:id/respond` | donor | `{ "decision": "accept" }` or `"decline"` |
| `POST /api/foods/:id/picked-up` | donor | Mark an accepted request as collected |
| `POST /api/foods/:id/cancel` | receiver | Cancel your request |
| `DELETE /api/foods/:id` | donor | Remove a listing nobody has requested |
| `POST /api/sensor-data` | device key | The ESP32 sends `food_item_id`, `temperature`, `humidity`, `air_quality`, `device_id` |
| `GET /api/sensor-data/:foodId` | logged in | Recent readings, newest first (`?limit=` up to 200) |
| `GET /api/sensor-data/:foodId/latest` | logged in | The newest reading |

Send the token as `Authorization: Bearer <token>`. The device sends its key in the `x-device-key` header.

## Database

- `users`: id, name, email, password_hash, role, created_at
- `food_items`: id, donor_id, title, description, quantity_kg, location, pickup_time, status, receiver_id, request_note, created_at, updated_at
- `sensor_readings`: id, food_item_id, temperature, humidity, air_quality, recorded_at, device_id

## Tests

```
npm test
```

Runs 12 tests of the API rules: sign-up and login checks, role permissions, the full request-accept-collect flow, who can see whose contact details, and sensor-data validation. The tests use a lightweight stand-in for bcrypt and JWT so they run quickly.

`node tests/harness.js 3100` starts a tiny dependency-free server with the same routes, handy for trying the pages without installing anything (data is kept in memory only).

## Before you put it online

- Set your own `JWT_SECRET` and `DEVICE_KEY` and `NODE_ENV=production` (the server then refuses to start with the demo secrets).
- Use **HTTPS**. Passwords and the device key travel in the request, so plain `http` is only for your own network.
- SQLite is a **file**. Hosts that reset the disk on every deploy (many serverless or free tiers, including Vercel's functions) will lose your data. Use a host with a persistent disk, or move to a hosted database.
- Never upload `.env` to GitHub (it is already in `.gitignore`).

## Honest limitations

- A reading from the DHT11 is the air around the food, and the MQ-135 value is experimental. Readings are information, not proof of food safety.
- Expiry time, notifications to NGOs, driver assignment, maps and nearby search are **not** built. They are natural next steps.
- No email or SMS is sent. Donor and receiver see each other's contact details inside the app once a request is accepted.
- Login tokens are kept in the browser's `localStorage`, which is fine for a mini project but a production site would use secure cookies.

## Folder map

```
server.js              starts the web server (Express)
lib/                   routes (all API rules), database, security, validation
public/                the website: home, login/register, dashboard
iot/                   ESP32 sketch, wiring guide, sensor simulator
scripts/seed.js        demo accounts and sample food
tests/                 API tests
```
