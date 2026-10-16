const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

const start = s.indexOf('function OrderCard(');
const end = s.indexOf('function nextStatus(');
if (start === -1 || end === -1) { console.error('OrderCard block not found'); process.exit(1); }

const newCard = `function OrderCard({ order, isEwash, busy, onAccept, onAdvance }: {
  order: Order;
  isEwash: boolean;
  busy: boolean;
  onAccept: () => void;
  onAdvance: () => void;
}) {
  const status = String(order.status).toLowerCase();
  const statusLabel = STATUS_LABEL[status] ?? status;
  const ref = String(order.metadata?.ref ?? order.id.slice(0, 8)).toUpperCase();
  const title = String(order.metadata?.title ?? (isEwash ? 'Laundry' : 'E-Chop Order'));
  const items = Number(order.metadata?.items ?? order.metadata?.itemCount ?? 0);
  const isNew = ['scheduled', 'broadcast', 'pending', 'placed'].includes(status);
  const canAdvance = ['accepted', 'picked-up', 'processing', 'ready'].includes(status);
  const next = nextStatus(status);

  const pillStyle = (() => {
    if (isNew) return { bg: 'rgba(245,158,11,0.14)', color: '#B45309' };
    if (status === 'delivered' || status === 'completed') return { bg: 'rgba(52,199,89,0.14)', color: foodColors.success };
    if (status === 'cancelled' || status === 'cancelled_by_vendor') return { bg: 'rgba(255,59,48,0.10)', color: '#FF3B30' };
    if (status === 'ready') return { bg: 'rgba(52,199,89,0.14)', color: foodColors.success };
    return { bg: 'rgba(37,93,222,0.10)', color: foodColors.badgeBlue };
  })();

  return (
    <View style={styles.orderCard}>
      <View style={styles.orderRow}>
        <View style={styles.orderIconWrap}>
          <Feather name={isEwash ? 'droplet' : 'coffee'} size={ms(16)} color={foodColors.primary} />
        </View>

        <View style={styles.orderBody}>
          <View style={styles.orderTopRow}>
            <Text style={styles.orderRef} numberOfLines={1}>Order #{ref}</Text>
            <View style={[styles.orderPill, { backgroundColor: pillStyle.bg }]}>
              <Text style={[styles.orderPillText, { color: pillStyle.color }]} numberOfLines={1}>
                {statusLabel}
              </Text>
            </View>
          </View>

          <Text style={styles.orderTitle} numberOfLines={1}>{title}</Text>
          <Text style={styles.orderMeta} numberOfLines={1}>
            {items > 0 ? \`\${items} item\${items === 1 ? '' : 's'} · \` : ''}
            {new Date(order.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Text>
        </View>

        <View style={styles.orderActions}>
          {isNew && isEwash && (
            <TouchableOpacity
              style={[styles.acceptBtn, busy && styles.orderBtnDisabled]}
              onPress={onAccept}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <Text style={styles.acceptBtnText}>ACCEPT</Text>
              )}
            </TouchableOpacity>
          )}

          {isNew && !isEwash && (
            <View style={[styles.pillAction, { backgroundColor: 'rgba(245,158,11,0.14)' }]}>
              <Text style={[styles.pillActionText, { color: '#B45309' }]}>New</Text>
            </View>
          )}

          {canAdvance && next && (
            <TouchableOpacity
              style={[styles.advanceBtn, busy && styles.orderBtnDisabled]}
              onPress={onAdvance}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <Text style={styles.advanceBtnText}>
                  {status === 'accepted' ? 'MARK PICKED UP' : 'ADVANCE STAGE'}
                </Text>
              )}
            </TouchableOpacity>
          )}

          {canAdvance && status === 'ready' && (
            <View style={[styles.pillAction, { backgroundColor: 'rgba(52,199,89,0.14)' }]}>
              <Text style={[styles.pillActionText, { color: foodColors.success }]}>Ready for Delivery</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

`;

s = s.slice(0, start) + newCard + s.slice(end);

// Replace order card styles with the new layout.
const sStart = s.indexOf('  orderCard:');
const sEnd = s.indexOf('  bottomSpacer:', sStart);
if (sStart === -1 || sEnd === -1) { console.error('styles block not found'); process.exit(1); }

const newStyles = `  orderCard: { backgroundColor: foodColors.surface, borderRadius: ms(16), padding: ms(14), borderWidth: 1, borderColor: foodColors.border, marginBottom: ms(10) },
  orderRow: { flexDirection: 'row', gap: ms(12), alignItems: 'flex-start' },
  orderIconWrap: { width: ms(36), height: ms(36), borderRadius: ms(10), backgroundColor: 'rgba(226,58,46,0.10)', alignItems: 'center', justifyContent: 'center' },
  orderBody: { flex: 1, minWidth: 0 },

  orderTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ms(8) },
  orderRef: { flex: 1, fontSize: ms(13.5), fontFamily: fonts.poppins.bold, color: foodColors.textPrimary },
  orderPill: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8), maxWidth: '48%' },
  orderPillText: { fontSize: ms(10), fontFamily: fonts.poppins.bold },

  orderTitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary, marginTop: ms(4) },
  orderMeta: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  orderActions: { alignItems: 'stretch', gap: ms(6), minWidth: ms(110), maxWidth: ms(130) },
  acceptBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: foodColors.success, paddingVertical: ms(8), paddingHorizontal: ms(12), borderRadius: ms(10) },
  acceptBtnText: { fontSize: ms(11), fontFamily: fonts.poppins.bold, color: '#fff', letterSpacing: 0.5 },
  advanceBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: foodColors.primary, paddingVertical: ms(8), paddingHorizontal: ms(10), borderRadius: ms(10) },
  advanceBtnText: { fontSize: ms(9.5), fontFamily: fonts.poppins.bold, color: '#fff', letterSpacing: 0.3, textAlign: 'center' },
  pillAction: { alignItems: 'center', justifyContent: 'center', paddingVertical: ms(6), paddingHorizontal: ms(10), borderRadius: ms(10) },
  pillActionText: { fontSize: ms(10), fontFamily: fonts.poppins.bold },
  orderBtnDisabled: { opacity: 0.6 },

`;

s = s.slice(0, sStart) + newStyles + s.slice(sEnd);

// Drop the old styles we no longer use.
s = s.replace(/  orderAmount: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtn: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtnDisabled: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtnText: \{[^}]*\},\n/, '');

fs.writeFileSync(p, s);
console.log('OrderCard redesigned');
