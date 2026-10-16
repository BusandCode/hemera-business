const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

// Replace the Alert import with the dialog import.
s = s.replace(
  "  RefreshControl, Alert,\n",
  "  RefreshControl,\n"
);
s = s.replace(
  "import { BusinessHeader } from '../../src/components/BusinessHeader';",
  "import { BusinessHeader } from '../../src/components/BusinessHeader';\nimport { VendorDialog } from '../../src/components/VendorDialog';"
);

// Add a dialog state hook at the top of the component.
s = s.replace(
  "  const [busyId, setBusyId] = useState<string | null>(null);",
  `  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ tone: 'error' | 'success' | 'info'; title: string; message?: string } | null>(null);`
);

// Replace accept() body's Alert calls.
s = s.replace(
  `      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('already_assigned')) Alert.alert('Too late', 'Another partner already accepted this order.');
        else if (msg.includes('not_eligible_location')) Alert.alert('Not eligible', 'This order is outside your service area.');
        else if (msg.includes('not_accepting_orders')) Alert.alert('Accepting Orders is OFF', 'Turn it on in Services to accept new orders.');
        else Alert.alert('Could not accept', msg);
        await load();
        return;
      }
      await load();`,
  `      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('already_assigned')) {
          setDialog({ tone: 'info', title: 'Already taken', message: 'Another partner accepted this order first.' });
        } else if (msg.includes('not_eligible_location')) {
          setDialog({ tone: 'error', title: 'Not eligible', message: 'This order is outside your service area.' });
        } else if (msg.includes('not_accepting_orders')) {
          setDialog({ tone: 'error', title: 'Accepting Orders is OFF', message: 'Turn it on in Services to accept new orders.' });
        } else {
          setDialog({ tone: 'error', title: "Couldn't accept", message: msg });
        }
        await load();
        return;
      }
      setDialog({ tone: 'success', title: 'Order accepted', message: 'Check the Pickup tab to manage it.' });
      await load();`
);

// advance()
s = s.replace(
  `      if (error) { Alert.alert('Could not advance', error.message); return; }
      await load();`,
  `      if (error) { setDialog({ tone: 'error', title: "Couldn't advance", message: error.message }); return; }
      await load();`
);

// release()
s = s.replace(
  `              if (error) Alert.alert('Could not release', error.message);
              await load();`,
  `              if (error) setDialog({ tone: 'error', title: "Couldn't release", message: error.message });
              await load();`
);

// dismiss()
s = s.replace(
  `              if (error && !error.message.includes('duplicate')) {
                Alert.alert('Could not reject', error.message);
                return;
              }
              setOrders((prev) => prev.filter((o) => o.id !== order.id));`,
  `              if (error && !error.message.includes('duplicate')) {
                setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
                return;
              }
              setOrders((prev) => prev.filter((o) => o.id !== order.id));`
);

// reject()
s = s.replace(
  `              if (error) Alert.alert('Could not reject', error.message);
              await load();`,
  `              if (error) setDialog({ tone: 'error', title: "Couldn't reject", message: error.message });
              await load();`
);

// Mount VendorDialog just before the closing container View.
s = s.replace(
  `        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

function SummaryCard(`,
  `        <View style={styles.bottomSpacer} />
      </ScrollView>

      <VendorDialog
        visible={!!dialog}
        tone={dialog?.tone ?? 'error'}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        onPrimary={() => setDialog(null)}
      />
    </View>
  );
}

function SummaryCard(`
);

fs.writeFileSync(p, s);
console.log('orders patched with VendorDialog');
