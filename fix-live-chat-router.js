const fs = require('fs');
const p = 'app/live-chat.tsx';
let s = fs.readFileSync(p, 'utf8');

if (!s.includes('useRouter')) {
  s = s.replace(
    "import { useFocusEffect } from 'expo-router';",
    "import { useFocusEffect, useRouter } from 'expo-router';"
  );
}

s = s.replace(
  "onPress={() => require('expo-router').router.back()",
  "onPress={() => router.back()"
);

s = s.replace(
  "  const insets = useSafeAreaInsets();",
  "  const router = useRouter();\n  const insets = useSafeAreaInsets();"
);

fs.writeFileSync(p, s);
console.log('live-chat router fixed');
