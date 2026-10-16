const fs = require('fs');
const p = 'app/(tabs)/earnings.tsx';
let s = fs.readFileSync(p, 'utf8');

if (!s.includes('vendor_order_dismissals')) {
  s = s.replace(
    `      const { data: orderRows } = await supabase
        .from('orders')
        .select('total_kobo, status')
        .eq('vendor_id', vendor.id);`,
    `      const [{ data: orderRows }, { data: dismissedRows }] = await Promise.all([
        supabase.from('orders').select('id, total_kobo, status').eq('vendor_id', vendor.id),
        supabase.from('vendor_order_dismissals').select('order_id').eq('vendor_id', vendor.id),
      ]);
      const dismissedIds = new Set((dismissedRows ?? []).map((r: any) => r.order_id));`
  );

  s = s.replace(
    "const newOrders = list.filter((o) => ['scheduled','broadcast','pending','placed'].includes(String(o.status))).length;",
    "const newOrders = list.filter((o) => !dismissedIds.has(o.id) && ['scheduled','broadcast','pending','placed'].includes(String(o.status))).length;"
  );
}

fs.writeFileSync(p, s);
console.log('earnings dismissals wired');
