const fs = require('fs');
const p = 'app/(tabs)/orders.tsx';
let s = fs.readFileSync(p, 'utf8');

const start = s.indexOf('function OrderCard(');
const end = s.indexOf('function nextStatus(');
if (start === -1 || end === -1) { console.error('OrderCard block not found'); process.exit(1); }

const newCard = `function OrderCard({ order, isEwash, busy, onAccept, onAdvance, onRelease, onReject }: {
  order: Order;
  isEwash: boolean;
  busy: boolean;
  onAccept: () => void;
  onAdvance: () => void;
  onRelease: () => void;
  onReject: () => void;
}) {
  const status = String(order.status).toLowerCase();
  const statusLabel = STATUS_LABEL[status] ?? status;
  const metaRef = order.metadata?.ref;
  const ref = (metaRef && String(metaRef).trim())
    ? String(metaRef).toUpperCase()
    : order.id.replace(/-/g, '').slice(0, 8).toUpperCase();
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

  const advanceLabel = (() => {
    if (status === 'accepted') return 'MARK PICKED UP';
    if (status === 'picked-up') return 'START PROCESSING';
    if (status === 'processing') return 'MARK READY';
    if (status === 'ready') return 'DISPATCH';
    return 'ADVANCE';
  })();

  return (
    <View style={styles.orderCard}>
      {/* Row 1: details */}
      <View style={styles.orderTop}>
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
      </View>

      {/* Row 2: actions, only rendered when there is something to do */}
      {(isNew || canAdvance) && (
        <View style={styles.orderActionsRow}>
          {isNew && isEwash && (
            <TouchableOpacity
              style={[styles.acceptBtn, busy && styles.orderBtnDisabled]}
              onPress={onAccept}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <>
                  <Feather name="check" size={ms(14)} color="#fff" />
                  <Text style={styles.acceptBtnText}>ACCEPT</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {isNew && !isEwash && (
            <>
              <TouchableOpacity
                style={[styles.advanceBtn, busy && styles.orderBtnDisabled]}
                onPress={onAdvance}
                disabled={busy}
                activeOpacity={0.85}
              >
                <Text style={styles.advanceBtnText}>ACCEPT ORDER</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.rejectBtn, busy && styles.orderBtnDisabled]}
                onPress={onReject}
                disabled={busy}
                activeOpacity={0.85}
              >
                <Text style={styles.rejectBtnText}>REJECT</Text>
              </TouchableOpacity>
            </>
          )}

          {canAdvance && (
            <TouchableOpacity
              style={[styles.advanceBtn, busy && styles.orderBtnDisabled]}
              onPress={onAdvance}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : (
                <Text style={styles.advanceBtnText}>{advanceLabel}</Text>
              )}
            </TouchableOpacity>
          )}

          {canAdvance && status === 'accepted' && isEwash && (
            <TouchableOpacity
              style={[styles.releaseBtn, busy && styles.orderBtnDisabled]}
              onPress={onRelease}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Text style={styles.releaseBtnText}>RELEASE</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

`;

s = s.slice(0, start) + newCard + s.slice(end);

// Fix the styles block.
const sStart = s.indexOf('  orderCard:');
const sEnd = s.indexOf('  bottomSpacer:', sStart);
if (sStart === -1 || sEnd === -1) { console.error('styles block not found'); process.exit(1); }

const newStyles = `  orderCard: {
    backgroundColor: foodColors.surface,
    borderRadius: ms(16),
    padding: ms(14),
    borderWidth: 1,
    borderColor: foodColors.border,
    marginBottom: ms(10),
  },
  orderTop: { flexDirection: 'row', gap: ms(12), alignItems: 'flex-start' },
  orderIconWrap: {
    width: ms(36), height: ms(36), borderRadius: ms(10),
    backgroundColor: 'rgba(226,58,46,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  orderBody: { flex: 1, minWidth: 0 },
  orderTopRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: ms(8), marginBottom: ms(4),
  },
  orderRef: {
    flexShrink: 1, fontSize: ms(14),
    fontFamily: fonts.poppins.bold, color: foodColors.textPrimary,
  },
  orderPill: { paddingHorizontal: ms(8), paddingVertical: ms(3), borderRadius: ms(8), flexShrink: 0 },
  orderPillText: { fontSize: ms(10), fontFamily: fonts.poppins.bold },
  orderTitle: { fontSize: ms(12.5), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  orderMeta: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  orderActionsRow: {
    flexDirection: 'row',
    gap: ms(8),
    marginTop: ms(12),
    paddingTop: ms(12),
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.04)',
  },
  acceptBtn: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ms(6),
    backgroundColor: foodColors.success,
    paddingVertical: ms(11),
    borderRadius: ms(12),
  },
  acceptBtnText: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: '#fff', letterSpacing: 0.5 },
  advanceBtn: {
    flex: 1,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: foodColors.primary,
    paddingVertical: ms(11),
    borderRadius: ms(12),
  },
  advanceBtnText: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: '#fff', letterSpacing: 0.4 },
  rejectBtn: {
    flex: 0.5,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.2, borderColor: foodColors.primary,
    paddingVertical: ms(11),
    borderRadius: ms(12),
  },
  rejectBtnText: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: foodColors.primary, letterSpacing: 0.4 },
  releaseBtn: {
    flex: 0.5,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.2, borderColor: foodColors.textMuted,
    paddingVertical: ms(11),
    borderRadius: ms(12),
  },
  releaseBtnText: { fontSize: ms(12), fontFamily: fonts.poppins.bold, color: foodColors.textSecondary, letterSpacing: 0.4 },
  orderBtnDisabled: { opacity: 0.6 },

`;

s = s.slice(0, sStart) + newStyles + s.slice(sEnd);

// Clean up old unused styles if any remain.
s = s.replace(/  orderRow: \{[^}]*\},\n/, '');
s = s.replace(/  orderActions: \{[^}]*\},\n/, '');
s = s.replace(/  pillAction: \{[^}]*\},\n/, '');
s = s.replace(/  pillActionText: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtn: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtnDisabled: \{[^}]*\},\n/, '');
s = s.replace(/  primaryBtnText: \{[^}]*\},\n/, '');
s = s.replace(/  orderAmount: \{[^}]*\},\n/, '');

fs.writeFileSync(p, s);
console.log('order card layout rebuilt');
