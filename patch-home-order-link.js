const fs = require('fs');
const p = 'app/(tabs)/index.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  "onPress={() => router.push(`/orders/${o.id}` as any)}",
  "onPress={() => router.push({ pathname: '/order-details', params: { id: o.id } } as any)}"
);

fs.writeFileSync(p, s);
console.log('home order link patched');
