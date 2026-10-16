const fs = require('fs');
const p = 'app/(tabs)/earnings.tsx';
let s = fs.readFileSync(p, 'utf8');

// Add the CTA below the "Figures update automatically" note.
s = s.replace(
  `            <Text style={styles.note}>Figures update automatically</Text>`,
  `            <Text style={styles.note}>Figures update automatically</Text>

            <TouchableOpacity
              style={styles.payoutBtn}
              onPress={() => router.push('/request-payout' as any)}
              activeOpacity={0.9}
            >
              <Feather name="arrow-up-circle" size={ms(18)} color="#fff" />
              <Text style={styles.payoutBtnText}>Request payout</Text>
              <Feather name="arrow-right" size={ms(16)} color="#fff" />
            </TouchableOpacity>`
);

// Add matching styles just before the bottomSpacer line.
s = s.replace(
  `  bottomSpacer: { height: ms(20) },`,
  `  payoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: foodColors.primary, borderRadius: ms(16),
    paddingVertical: ms(15), paddingHorizontal: ms(18),
    marginTop: ms(16),
    shadowColor: foodColors.primary, shadowOpacity: 0.25,
    shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  payoutBtnText: { flex: 1, textAlign: 'center', fontSize: ms(14), fontFamily: fonts.poppins.bold, color: '#fff' },

  bottomSpacer: { height: ms(20) },`
);

// Add Feather import if missing.
if (!s.includes("import { Feather } from '@expo/vector-icons';")) {
  s = s.replace(
    "import { StatusBar } from 'expo-status-bar';",
    "import { Feather } from '@expo/vector-icons';\nimport { StatusBar } from 'expo-status-bar';"
  );
}

// Add router.
if (!s.includes("useRouter")) {
  s = s.replace(
    "import { useFocusEffect } from 'expo-router';",
    "import { useFocusEffect, useRouter } from 'expo-router';"
  );
  s = s.replace(
    "  const { vendor } = useAuth();",
    "  const router = useRouter();\n  const { vendor } = useAuth();"
  );
}

fs.writeFileSync(p, s);
console.log('earnings CTA patched');
