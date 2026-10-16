const fs = require('fs');
const p = 'app/(tabs)/profile.tsx';
let s = fs.readFileSync(p, 'utf8');

// Add the link row just above the SIGN OUT button.
s = s.replace(
  `        <TouchableOpacity style={styles.signOut} onPress={() => signOut()} activeOpacity={0.85}>`,
  `        <TouchableOpacity
          style={styles.historyRow}
          onPress={() => router.push('/order-history' as any)}
          activeOpacity={0.85}
        >
          <View style={styles.historyIcon}>
            <Feather name="clock" size={ms(16)} color={foodColors.primary} />
          </View>
          <View style={styles.historyBody}>
            <Text style={styles.historyTitle}>Order history</Text>
            <Text style={styles.historySub}>Every order you've completed or cancelled</Text>
          </View>
          <Feather name="chevron-right" size={ms(18)} color={foodColors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.signOut} onPress={() => signOut()} activeOpacity={0.85}>`
);

// Add matching styles.
s = s.replace(
  "  signOut: {",
  `  historyRow: {
    flexDirection: 'row', alignItems: 'center', gap: ms(12),
    backgroundColor: foodColors.surface, borderRadius: ms(14),
    paddingVertical: ms(14), paddingHorizontal: ms(14),
    borderWidth: 1, borderColor: foodColors.border, marginTop: ms(16),
  },
  historyIcon: {
    width: ms(36), height: ms(36), borderRadius: ms(10),
    backgroundColor: foodColors.primaryLight, alignItems: 'center', justifyContent: 'center',
  },
  historyBody: { flex: 1, minWidth: 0 },
  historyTitle: { fontSize: ms(13.5), fontFamily: fonts.poppins.semiBold, color: foodColors.textPrimary },
  historySub: { fontSize: ms(11), fontFamily: fonts.poppins.regular, color: foodColors.textSecondary, marginTop: ms(2) },

  signOut: {`
);

fs.writeFileSync(p, s);
console.log('profile patched with Order History row');
