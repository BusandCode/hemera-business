const fs = require('fs');
const p = 'src/components/VendorTabBar.tsx';
let s = fs.readFileSync(p, 'utf8');

const start = s.indexOf('  const isActive =');
const end = s.indexOf('  };', start) + 4;
if (start === -1 || end === -1) { console.error('isActive block not found'); process.exit(1); }

const newIsActive = `  const strip = (r: string) => r.replace(/^\\/\\(tabs\\)/, '').replace(/\\/+$/, '') || '/';
  const isActive = (route: string) => {
    const here = strip(pathname);
    const there = strip(route);
    if (there === '/') return here === '/' || here === '';
    return here === there || here.startsWith(there + '/');
  };
`;

s = s.slice(0, start) + newIsActive + s.slice(end);
fs.writeFileSync(p, s);
console.log('tabbar strip patched');
