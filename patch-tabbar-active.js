const fs = require('fs');
const p = 'src/components/VendorTabBar.tsx';
let s = fs.readFileSync(p, 'utf8');

// Replace the whole isActive function block.
const start = s.indexOf('  const isActive =');
const end = s.indexOf('  };', start) + 4;
if (start === -1 || end === -1) { console.error('isActive block not found'); process.exit(1); }

const newIsActive = `  const isActive = (route: string) => {
    const clean = pathname.replace(/\\/+$/, '');
    if (route === '/(tabs)/') return clean === '' || clean === '/(tabs)' || clean === '/';
    const target = route.replace(/\\/+$/, '');
    return clean === target || clean.startsWith(target + '/');
  };
`;

s = s.slice(0, start) + newIsActive + s.slice(end);
fs.writeFileSync(p, s);
console.log('isActive patched');
