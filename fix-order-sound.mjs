// Hemera Business: build the "new order" sound into the app, so it plays when the app is closed.
// Run from the ROOT of hemera-vendor:   node fix-order-sound.mjs
// Then make a new build (eas build). An eas update alone can't add a sound to the phone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const SOUND = './assets/sounds/new_order.wav';
if (!existsSync(SOUND)) { console.error(`Missing ${SOUND}. Run this in the hemera-vendor folder.`); process.exit(1); }

if (!existsSync('app.json')) {
  console.error('No app.json here. If you use app.config.js / app.config.ts, add this to "plugins" yourself:');
  console.error(`  ["expo-notifications", { "sounds": ["${SOUND}"] }]`);
  process.exit(1);
}

const raw = readFileSync('app.json', 'utf8');
const json = JSON.parse(raw);
const expo = json.expo ?? json;
expo.plugins = Array.isArray(expo.plugins) ? expo.plugins : [];

let i = expo.plugins.findIndex((p) => p === 'expo-notifications' || (Array.isArray(p) && p[0] === 'expo-notifications'));
if (i === -1) { expo.plugins.push(['expo-notifications', {}]); i = expo.plugins.length - 1; }
if (typeof expo.plugins[i] === 'string') expo.plugins[i] = ['expo-notifications', {}];
const opts = (expo.plugins[i][1] = expo.plugins[i][1] ?? {});
const sounds = Array.isArray(opts.sounds) ? opts.sounds : [];
const has = sounds.some((s) => String(s).replace(/^\.\//, '') === SOUND.replace(/^\.\//, ''));

if (has) {
  console.log('Already set: the new-order sound is in app.json. Make a new build (eas build) if you have not since.');
} else {
  opts.sounds = [...sounds, SOUND];
  writeFileSync('app.json', JSON.stringify(json, null, 2) + '\n');
  console.log('Done: the new-order sound is now built into the app (app.json → expo-notifications → sounds).');
  console.log('Next: make a new build, e.g.  eas build --platform android --profile preview');
}
