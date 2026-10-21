// Hemera Business: the phone's own start screen is plain dark (#0B1020) with no icon, then the
// app's 5-second Hemera splash shows. Changes app.json and adds assets/splash-blank.png
// (a fully transparent image, so Android 12+ shows no icon).
// Run from the ROOT of hemera-vendor:  node apply-partner-dark-splash.mjs   (then make a new build)
import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';

if (!existsSync('app.json') || !existsSync('app')) {
  console.error('Run this from the root of hemera-vendor (the folder with app.json).');
  process.exit(1);
}
const DARK = '#0B1020';
mkdirSync('assets', { recursive: true });
writeFileSync('assets/splash-blank.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAASAAAAEgCAYAAAAUg66AAAABWElEQVR42u3BMQEAAADCoPVP7W8GoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA3EWsAAZ1OmaEAAAAASUVORK5CYII=', 'base64'));
console.log('  wrote    assets/splash-blank.png');

if (!existsSync('.update-backup')) mkdirSync('.update-backup');
copyFileSync('app.json', '.update-backup/app.json.before-dark-splash');
const cfg = JSON.parse(readFileSync('app.json', 'utf8'));
const expo = cfg.expo ?? cfg;
const splash = [
  'expo-splash-screen',
  {
    backgroundColor: DARK,
    image: './assets/splash-blank.png',
    imageWidth: 1,
    resizeMode: 'contain',
    dark: { backgroundColor: DARK, image: './assets/splash-blank.png' },
    android: { backgroundColor: DARK, image: './assets/splash-blank.png', imageWidth: 1 },
    ios: { backgroundColor: DARK, image: './assets/splash-blank.png', imageWidth: 1 },
  },
];
expo.plugins = expo.plugins ?? [];
const i = expo.plugins.findIndex((p) => (Array.isArray(p) ? p[0] : p) === 'expo-splash-screen');
if (i >= 0) expo.plugins[i] = splash; else expo.plugins.push(splash);
delete expo.splash;                       // old-style splash setting, if any
expo.backgroundColor = DARK;              // window colour behind the app
expo.android = { ...(expo.android ?? {}) };
delete expo.android.splash;
writeFileSync('app.json', JSON.stringify(cfg, null, 2) + '\n');
console.log('  updated  app.json (dark start screen, no icon)');
console.log('\nDone. Make a new build:  eas build --platform android --profile preview');
