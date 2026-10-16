const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

// 1. Extend OrderCard props with onRelease / onReject.
s = s.replace(
  `function OrderCard({ order, isEwash, busy, onAccept, onAdvance }: {
  order: Order;
  isEwash: boolean;
  busy: boolean;
  onAccept: () => void;
  onAdvance: () => void;
}) {`,
  `function OrderCard({ order, isEwash, busy, onAccept, onAdvance, onRelease, onReject }: {
  order: Order;
  isEwash: boolean;
  busy: boolean;
  onAccept: () => void;
  onAdvance: () => void;
  onRelease: () => void;
  onReject: () => void;
}) {`
);

// 2. Pass new handlers from the map.
s = s.replace(
  `            <OrderCard
              key={o.id}
              order={o}
              isEwash={isEwash}
              busy={busyId === o.id}
              onAccept={() => accept(o)}
              onAdvance={() => advance(o)}
            />`,
  `            <OrderCard
              key={o.id}
              order={o}
              isEwash={isEwash}
              busy={busyId === o.id}
              onAccept={() => accept(o)}
              onAdvance={() => advance(o)}
              onRelease={() => release(o)}
              onReject={() => reject(o)}
            />`
);

// 3. Add the two new handlers after advance().
s = s.replace(
  `  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />`,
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
              if (error) Alert.alert('Could not release', error.message);
              await load();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const reject = async (order: Order) => {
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
              if (error) Alert.alert('Could not reject', error.message);
              await load();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <BusinessHeader />`
);

// 4. Add the RELEASE / REJECT buttons inside the card.
s = s.replace(
  `          {canAdvance && status === 'ready' && (
            <View style={[styles.pillAction, { backgroundColor: 'rgba(52,199,89,0.14)' }]}>
              <Text style={[styles.pillActionText, { color: foodColors.success }]}>Ready for Delivery</Text>
            </View>
          )}
        </View>`,
  `          {canAdvance && status === 'accepted' && isEwash && (
            <TouchableOpacity
              style={[styles.releaseBtn, busy && styles.orderBtnDisabled]}
              onPress={onRelease}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Text style={styles.releaseBtnText}>RELEASE</Text>
            </TouchableOpacity>
          )}

          {isNew && !isEwash && (
            <TouchableOpacity
              style={[styles.rejectBtn, busy && styles.orderBtnDisabled]}
              onPress={onReject}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Text style={styles.rejectBtnText}>REJECT</Text>
            </TouchableOpacity>
          )}

          {canAdvance && status === 'ready' && (
            <View style={[styles.pillAction, { backgroundColor: 'rgba(52,199,89,0.14)' }]}>
              <Text style={[styles.pillActionText, { color: foodColors.success }]}>Ready for Delivery</Text>
            </View>
          )}
        </View>`
);

// 5. Add the styles.
s = s.replace(
  `  orderBtnDisabled: { opacity: 0.6 },`,
  `  orderBtnDisabled: { opacity: 0.6 },
  releaseBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: foodColors.textMuted, paddingVertical: ms(7), paddingHorizontal: ms(10), borderRadius: ms(10) },
  releaseBtnText: { fontSize: ms(10), fontFamily: fonts.poppins.bold, color: foodColors.textSecondary, letterSpacing: 0.3 },
  rejectBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: foodColors.primary, paddingVertical: ms(7), paddingHorizontal: ms(10), borderRadius: ms(10) },
  rejectBtnText: { fontSize: ms(10), fontFamily: fonts.poppins.bold, color: foodColors.primary, letterSpacing: 0.3 },`
);

fs.writeFileSync(p, s);
console.log('reject + release buttons added');
