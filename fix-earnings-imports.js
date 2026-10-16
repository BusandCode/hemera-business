const fs = require('fs');
const p = 'app/(tabs)/earnings.tsx';
let s = fs.readFileSync(p, 'utf8');

// 1. Add TouchableOpacity to the RN import block.
s = s.replace(
  "import {\n  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator,\n} from 'react-native';",
  "import {\n  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator,\n  TouchableOpacity,\n} from 'react-native';"
);

// 2. Add router if missing.
if (!s.includes('const router = useRouter()')) {
  s = s.replace(
    'const { vendor } = useAuth();',
    'const router = useRouter();\n  const { vendor } = useAuth();'
  );
}

fs.writeFileSync(p, s);
console.log('earnings imports patched');
