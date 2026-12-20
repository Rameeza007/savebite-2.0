// Pretends to be the ESP32 so you can demo the sensor feature without the hardware.
//   node iot/simulate-sensor.js --food 1
// Options: --food <listing id>  --url http://localhost:3000  --key <DEVICE_KEY>
//          --device esp32-sim-1  --interval 5 (seconds)  --count 20 (stop after N readings)
try { require('dotenv').config(); } catch (_) {}
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];

const foodId = Number(args.food);
if (!Number.isInteger(foodId) || foodId <= 0) {
  console.error('Usage: node iot/simulate-sensor.js --food <listing id> [--url http://localhost:3000] [--key DEVICE_KEY] [--interval 5] [--count 20]');
  process.exit(1);
}
const url = (args.url || 'http://localhost:3000').replace(/\/$/, '') + '/api/sensor-data';
const key = args.key || process.env.DEVICE_KEY || 'savebite-demo-device-key';
const device = args.device || 'esp32-sim-1';
const interval = Math.max(1, Number(args.interval) || 5) * 1000;
const count = Number(args.count) || Infinity;

let temperature = 27;
let humidity = 60;
let air = 350;
const drift = (value, step, min, max) => Math.min(max, Math.max(min, value + (Math.random() - 0.5) * step));

async function sendOnce(n) {
  temperature = drift(temperature, 0.8, 20, 38);
  humidity = drift(humidity, 3, 35, 85);
  air = drift(air, 40, 200, 700);
  const body = {
    food_item_id: foodId,
    temperature: Math.round(temperature * 10) / 10,
    humidity: Math.round(humidity),
    air_quality: Math.round(air),
    device_id: device,
  };
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-device-key': key }, body: JSON.stringify(body) });
    const text = await res.text();
    console.log(`#${n} ${res.status} ${JSON.stringify(body)}${res.ok ? '' : '  ' + text}`);
  } catch (err) {
    console.error(`#${n} could not reach ${url}: ${err.message}`);
  }
}

(async () => {
  console.log(`Sending simulated readings for listing ${foodId} to ${url} every ${interval / 1000}s. Press Ctrl+C to stop.`);
  for (let n = 1; n <= count; n++) {
    await sendOnce(n);
    if (n < count) await new Promise((r) => setTimeout(r, interval));
  }
})();
