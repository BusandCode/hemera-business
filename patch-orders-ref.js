const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

// Give the ref more room and prefer metadata.ref only if it's not blank.
s = s.replace(
  "const ref = String(order.metadata?.ref ?? order.id.slice(0, 8)).toUpperCase();",
  "const metaRef = order.metadata?.ref;\n  const ref = (metaRef && String(metaRef).trim()) ? String(metaRef).toUpperCase() : order.id.replace(/-/g, '').slice(0, 8).toUpperCase();"
);

// Loosen the pill so it doesn't squeeze the ref.
s = s.replace(
  "orderPill: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8), maxWidth: '48%' },",
  "orderPill: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8), flexShrink: 0 },"
);

// Let the ref take more of the row.
s = s.replace(
  "orderRef: { flex: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },",
  "orderRef: { flexShrink: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },"
);

// Tighten the action column so it stops eating into the ref space.
s = s.replace(
  "orderActions: { alignItems: 'stretch', gap: ms(6), minWidth: ms(110), maxWidth: ms(130) },",
  "orderActions: { alignItems: 'stretch', gap: ms(6), minWidth: ms(96), maxWidth: ms(120) },"
);

fs.writeFileSync(p, s);
console.log('order ref patched');
