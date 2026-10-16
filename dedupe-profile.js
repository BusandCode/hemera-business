const fs = require('fs');
const p = 'app/(tabs)/profile.tsx';
let s = fs.readFileSync(p, 'utf8');

// Remove the second copy of the JSX block.
const jsxBlock = `        <TouchableOpacity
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

`;

// Keep only the first occurrence.
const firstIdx = s.indexOf(jsxBlock);
if (firstIdx === -1) { console.error('JSX block not found'); process.exit(1); }
const afterFirst = firstIdx + jsxBlock.length;
const rest = s.slice(afterFirst).split(jsxBlock).join('');
s = s.slice(0, afterFirst) + rest;

// Same for the styles block.
const styleBlock = `  historyRow: {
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

`;

const sFirst = s.indexOf(styleBlock);
if (sFirst === -1) { console.error('Style block not found'); process.exit(1); }
const sAfterFirst = sFirst + styleBlock.length;
const sRest = s.slice(sAfterFirst).split(styleBlock).join('');
s = s.slice(0, sAfterFirst) + sRest;

fs.writeFileSync(p, s);
console.log('dedupe done');
