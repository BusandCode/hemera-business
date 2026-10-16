const fs = require('fs');
const p = 'app/(tabs)/index.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  `onPress={() => router.push('/earnings' as any)}`,
  `onPress={() => router.push('/request-payout' as any)}`
);

fs.writeFileSync(p, s);
console.log('home withdraw button patched');
