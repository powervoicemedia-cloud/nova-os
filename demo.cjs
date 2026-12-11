const fs=require('node:fs');
const path=require('node:path');

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isList = value => Array.isArray(value) && value.every(isObject);
const feeds = [
  ['emails', 'gmail', feed => isList(feed.emails)],
  ['calendar', 'calendar', feed => isList(feed.events)],
  ['smarthome', 'smarthome', feed =>
    isList(feed.lights) && isObject(feed.thermostat) && isList(feed.locks) && isList(feed.cameras)],
  ['car', 'car', feed => isObject(feed.tirePressurePsi)],
  ['weather', 'weather', feed => isObject(feed.current) && isList(feed.forecast)],
];

function isDemoEnabled(config) {
  return ['1', 'true'].includes(process.env.NOVA_DEMO?.toLowerCase()) ||
    config?.demo === true || process.argv.includes('--demo');
}

function loadDemoData() {
  const data = {demo:true};
  for (const [key, file, isFeed] of feeds) {
    try {
      const feed = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-data', file + '-feed.json'), 'utf8'));
      if (isObject(feed) && isFeed(feed)) data[key] = feed;
    } catch {}
  }
  return data;
}

module.exports = {isDemoEnabled, loadDemoData};
