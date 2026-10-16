const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

// 1. Swap the local dialog state for the shared config shape.
s = s.replace(
  "  const [dialog, setDialog] = useState<{ tone: 'error' | 'success' | 'info'; title: string; message?: string } | null>(null);",
  "  const [dialog, setDialog] = useState<VendorDialogConfig | null>(null);"
);

// 2. Update the import.
s = s.replace(
  "import { VendorDialog } from '../../src/components/VendorDialog';",
  "import { VendorDialog, type VendorDialogConfig } from '../../src/components/VendorDialog';"
);

// 3. Replace Alert.alert in release()
s = s.replace(
  `  const release = async (order: Order) => {
    if (busyId) return;
    Alert.alert(
      'Release order?',
      'This returns the order to the broadcast pool so another partner can pick it up.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Release',
          style: 'destructive',
          onPress: async () => {
            setBusyId(order.id);
            try {
              const { error } = await supabase.rpc('release_ewash_order', {
                p_order_id: order.id,
                p_reason: 'Vendor released',
              });
              if (error) setDialog({ tone: 'error', title: "Couldn't release", message: error.message });
              await load();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };`,
  `  const release = (order: Order) => {
    if (busyId) return;
    setDialog({
      tone: 'confirm',
      title: 'Release order?',
      message: 'This returns the order to the broadcast pool so another partner can pick it up.',
      primaryLabel: 'Release',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('release_ewash_order', {
            p_order_id: order.id,
            p_reason: 'Vendor released',
          });
          if (error) setDialog({ tone: 'error', title: "Couldn't release", message: error.message });
          await load();
        } finally {
          setBusyId(null);
        }
      },
    });
  };`
);

// 4. Replace Alert.alert in dismiss()
s = s.replace(
  `  const dismiss = async (order: Order) => {
    if (busyId || !vendor) return;
    Alert.alert(
      'Reject this order?',
      "It will be hidden for you. Other eligible partners in your area will still see it.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            setBusyId(order.id);
            try {
              const { error } = await supabase
                .from('vendor_order_dismissals')
                .insert({ vendor_id: vendor.id, order_id: order.id });
              if (error && !error.message.includes('duplicate')) {
                setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
                return;
              }
              setOrders((prev) => prev.filter((o) => o.id !== order.id));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };`,
  `  const dismiss = (order: Order) => {
    if (busyId || !vendor) return;
    setDialog({
      tone: 'confirm',
      title: 'Reject this order?',
      message: 'It will be hidden for you. Other eligible partners in your area will still see it.',
      primaryLabel: 'Reject',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase
            .from('vendor_order_dismissals')
            .insert({ vendor_id: vendor.id, order_id: order.id });
          if (error && !error.message.includes('duplicate')) {
            setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
            return;
          }
          setOrders((prev) => prev.filter((o) => o.id !== order.id));
        } finally {
          setBusyId(null);
        }
      },
    });
  };`
);

// 5. Replace Alert.alert in reject()
s = s.replace(
  `  const reject = async (order: Order) => {
    if (busyId) return;
    Alert.alert(
      'Reject order?',
      'The customer will be notified and refunded if applicable.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            setBusyId(order.id);
            try {
              const { error } = await supabase.rpc('reject_echop_order', {
                p_order_id: order.id,
                p_reason: 'Vendor rejected',
              });
              if (error) setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
              await load();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };`,
  `  const reject = (order: Order) => {
    if (busyId) return;
    setDialog({
      tone: 'confirm',
      title: 'Reject order?',
      message: 'The customer will be notified and refunded if applicable.',
      primaryLabel: 'Reject',
      secondaryLabel: 'Cancel',
      onPrimary: async () => {
        setBusyId(order.id);
        try {
          const { error } = await supabase.rpc('reject_echop_order', {
            p_order_id: order.id,
            p_reason: 'Vendor rejected',
          });
          if (error) setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
          await load();
        } finally {
          setBusyId(null);
        }
      },
    });
  };`
);

// 6. Update the VendorDialog mount to the new API.
s = s.replace(
  `      <VendorDialog
        visible={!!dialog}
        tone={dialog?.tone ?? 'error'}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        onPrimary={() => setDialog(null)}
      />`,
  `      <VendorDialog
        visible={!!dialog}
        config={dialog}
        onClose={() => setDialog(null)}
      />`
);

fs.writeFileSync(p, s);
console.log('orders.tsx patched for VendorDialog v2');
