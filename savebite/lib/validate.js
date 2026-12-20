// Input checks. Every function returns a clean value or throws a 400 error with a helpful message.
const { HttpError } = require('./errors');

const bad = (message) => new HttpError(400, message);

function str(value, name, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return '';
    throw bad(`${name} is required.`);
  }
  if (typeof value !== 'string') throw bad(`${name} must be text.`);
  const s = value.trim();
  if (s === '') {
    if (optional) return '';
    throw bad(`${name} is required.`);
  }
  if (s.length < min) throw bad(`${name} must be at least ${min} characters.`);
  if (s.length > max) throw bad(`${name} must be at most ${max} characters.`);
  return s;
}

function email(value) {
  const s = str(value, 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Enter a valid email address.');
  return s;
}

function password(value) {
  if (typeof value !== 'string' || value === '') throw bad('Password is required.');
  if (value.length < 8) throw bad('Password must be at least 8 characters.');
  // bcrypt only uses the first 72 bytes, so longer passwords are refused instead of silently cut.
  if (Buffer.byteLength(value, 'utf8') > 72) throw bad('Password must be at most 72 bytes long.');
  return value;
}

function role(value) {
  if (value !== 'donor' && value !== 'receiver') throw bad('Choose whether you are a donor or a receiver.');
  return value;
}

function num(value, name, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw bad(`${name} must be a number.`);
  if (n < min || n > max) throw bad(`${name} must be between ${min} and ${max}.`);
  return n;
}

function id(value, name = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw bad(`${name} must be a positive whole number.`);
  return n;
}

function dateTime(value, name, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || String(value).trim() === '')) {
    return null;
  }
  const s = str(value, name, { max: 40 });
  if (Number.isNaN(Date.parse(s))) throw bad(`${name} must be a valid date and time.`);
  return s;
}

// Readings sent by the ESP32. The ranges are generous: DHT11 works from 0 to 50 C,
// the MQ-135 value is the raw ADC reading (0-4095 on an ESP32).
function sensorReading(body) {
  const deviceId = str(body.device_id, 'device_id', { max: 50 });
  if (!/^[A-Za-z0-9_.:-]+$/.test(deviceId)) {
    throw bad('device_id may only contain letters, numbers and _ . : -');
  }
  const hasTemp = body.temperature !== undefined && body.temperature !== null && String(body.temperature).trim() !== '';
  const hasHum = body.humidity !== undefined && body.humidity !== null && String(body.humidity).trim() !== '';
  return {
    food_item_id: id(body.food_item_id, 'food_item_id'),
    temperature: hasTemp ? num(body.temperature, 'temperature', { min: -40, max: 85 }) : null,
    humidity: hasHum ? num(body.humidity, 'humidity', { min: 0, max: 100 }) : null,
    air_quality: num(body.air_quality, 'air_quality', { min: 0, max: 65535 }),
    device_id: deviceId,
  };
}

const BULK_THRESHOLD_KG = 5;
const QUANTITY_UNITS = ['kg', 'g', 'litres', 'servings', 'packets', 'pieces'];
const CATEGORIES = ['cooked meal', 'bakery', 'fruits and vegetables', 'packaged', 'dairy', 'grains and pulses', 'other'];
const DIETARY_TYPES = ['veg', 'non-veg', 'vegan'];
const PACKAGING_TYPES = ['sealed', 'covered containers', 'loose'];
const ALLERGENS = ['nuts', 'dairy', 'gluten', 'eggs', 'soy', 'none known'];

function toKgEquivalent(value, unit) {
  if (unit === 'kg' || unit === 'litres') return value;
  if (unit === 'g') return value / 1000;
  return null;
}

function isBulkQuantity(value, unit) {
  const kg = toKgEquivalent(value, unit);
  return kg !== null && kg >= BULK_THRESHOLD_KG;
}

function enumOpt(value, name, allowed) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const s = String(value).trim().toLowerCase();
  if (!allowed.includes(s)) throw bad(`${name} must be one of: ${allowed.join(', ')}.`);
  return s;
}

function allergensList(value) {
  if (value === undefined || value === null) return [];
  const arr = Array.isArray(value) ? value : String(value).split(',').map((s) => s.trim()).filter(Boolean);
  return arr.map((item) => {
    const s = String(item).trim().toLowerCase();
    if (!ALLERGENS.includes(s)) throw bad(`Invalid allergen: ${item}`);
    return s;
  });
}

module.exports = {
  str, email, password, role, num, id, dateTime, sensorReading,
  BULK_THRESHOLD_KG, QUANTITY_UNITS, CATEGORIES, DIETARY_TYPES, PACKAGING_TYPES, ALLERGENS,
  toKgEquivalent, isBulkQuantity, enumOpt, allergensList,
};
