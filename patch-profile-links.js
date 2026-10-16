const fs = require('fs');
const p = 'app/(tabs)/profile.tsx';
let s = fs.readFileSync(p, 'utf8');

// Wrap the business details group with a tap that opens /business-information.
s = s.replace(
  `        {/* Business details */}
        <Text style={styles.sectionLabel}>BUSINESS DETAILS</Text>
        <View style={styles.group}>`,
  `        {/* Business details */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>BUSINESS DETAILS</Text>
          <TouchableOpacity onPress={() => router.push('/business-information' as any)} hitSlop={8}>
            <Text style={styles.sectionLink}>View all</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.group}>`
);

// Add personal + security rows into the SUPPORT & LEGAL group.
s = s.replace(
  `        <Text style={styles.sectionLabel}>SUPPORT & LEGAL</Text>`,
  `        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.group}>
          <LinkRow icon="user" label="Personal information" onPress={() => router.push('/personal-information' as any)} />
          <LinkRow icon="lock" label="Security" onPress={() => router.push('/security' as any)} />
          <LinkRow icon="briefcase" label="Business information" onPress={() => router.push('/business-information' as any)} last />
        </View>

        <Text style={styles.sectionLabel}>SUPPORT & LEGAL</Text>`
);

fs.writeFileSync(p, s);
console.log('profile links patched');
