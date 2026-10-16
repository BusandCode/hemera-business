const fs = require('fs');
const p = 'src/components/VendorTabBar.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  "{ key: 'home',     label: 'Home',     icon: 'home',           route: '/(tabs)' },",
  "{ key: 'home',     label: 'Home',     icon: 'home',           route: '/(tabs)/' },"
);

s = s.replace(
  "{ key: 'orders',   label: 'Orders',   icon: 'file-text',      route: '/(tabs)/orders' },",
  "{ key: 'orders',   label: 'Orders',   icon: 'file-text',      route: '/(tabs)/orders' },"
);

s = s.replace(
  "if (route === '/(tabs)') return pathname === '/' || pathname === '/(tabs)';",
  "if (route === '/(tabs)/') return pathname === '/' || pathname === '/(tabs)' || pathname === '/(tabs)/';"
);

fs.writeFileSync(p, s);
console.log('tabbar routes patched');
