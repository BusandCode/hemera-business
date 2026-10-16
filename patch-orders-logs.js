const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

// accept()
s = s.replace(
  `  const accept = async (order: Order) => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      const { error } = await supabase.rpc('accept_ewash_order', { p_order_id: order.id });
      if (error) {`,
  `  const accept = async (order: Order) => {
    if (busyId) return;
    console.log('[orders] accept → rpc', order.id);
    setBusyId(order.id);
    try {
      const { data, error } = await supabase.rpc('accept_ewash_order', { p_order_id: order.id });
      console.log('[orders] accept ← rpc', { data, error: error?.message ?? null });
      if (error) {`
);

// advance()
s = s.replace(
  `  const advance = async (order: Order) => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      const next = nextStatus(String(order.status).toLowerCase());
      if (!next) return;
      const { error } = await supabase
        .from('orders')
        .update({ status: next, status_updated_at: new Date().toISOString() })
        .eq('id', order.id)
        .eq('vendor_id', vendor?.id);
      if (error) { setDialog({ tone: 'error', title: "Couldn't advance", message: error.message }); return; }
      await load();`,
  `  const advance = async (order: Order) => {
    if (busyId) return;
    const next = nextStatus(String(order.status).toLowerCase());
    console.log('[orders] advance → update', { id: order.id, from: order.status, to: next });
    if (!next) return;
    setBusyId(order.id);
    try {
      const { error } = await supabase
        .from('orders')
        .update({ status: next, status_updated_at: new Date().toISOString() })
        .eq('id', order.id)
        .eq('vendor_id', vendor?.id);
      console.log('[orders] advance ← update', { error: error?.message ?? null });
      if (error) { setDialog({ tone: 'error', title: "Couldn't advance", message: error.message }); return; }
      await load();`
);

// release()
s = s.replace(
  `      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('release_ewash_order', {
            p_order_id: order.id,
            p_reason: 'Vendor released',
          });
          if (error) setDialog({ tone: 'error', title: "Couldn't release", message: error.message });
          await load();`,
  `      onPrimary: async () => {
        console.log('[orders] release → rpc', order.id);
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('release_ewash_order', {
            p_order_id: order.id,
            p_reason: 'Vendor released',
          });
          console.log('[orders] release ← rpc', { error: error?.message ?? null });
          if (error) setDialog({ tone: 'error', title: "Couldn't release", message: error.message });
          await load();`
);

// dismiss()
s = s.replace(
  `      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase
            .from('vendor_order_dismissals')
            .insert({ vendor_id: vendor.id, order_id: order.id });
          if (error && !error.message.includes('duplicate')) {
            setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
            return;
          }
          setOrders((prev) => prev.filter((o) => o.id !== order.id));`,
  `      onPrimary: async () => {
        console.log('[orders] dismiss → insert', { vendor_id: vendor.id, order_id: order.id });
        setBusyId(order.id);
        try {
          const { error } = await supabase
            .from('vendor_order_dismissals')
            .insert({ vendor_id: vendor.id, order_id: order.id });
          console.log('[orders] dismiss ← insert', { error: error?.message ?? null });
          if (error && !error.message.includes('duplicate')) {
            setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
            return;
          }
          setOrders((prev) => prev.filter((o) => o.id !== order.id));`
);

// reject()
s = s.replace(
  `      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('reject_echop_order', {
            p_order_id: order.id,
            p_reason: 'Vendor rejected',
          });
          if (error) setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
          await load();`,
  `      onPrimary: async () => {
        console.log('[orders] reject → rpc', order.id);
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('reject_echop_order', {
            p_order_id: order.id,
            p_reason: 'Vendor rejected',
          });
          console.log('[orders] reject ← rpc', { error: error?.message ?? null });
          if (error) setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
          await load();`
);

// load()
s = s.replace(
  `      if (error) {
        console.warn('[orders] load failed', error);
        return;
      }`,
  `      if (error) {
        console.warn('[orders] load failed', error);
        return;
      }
      console.log('[orders] load ok', { count: data?.length ?? 0, dismissed: dismissedRows?.length ?? 0 });`
);

fs.writeFileSync(p, s);
console.log('orders.tsx logging patched');
