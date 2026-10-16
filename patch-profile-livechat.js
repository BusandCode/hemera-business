const fs = require('fs');
const p = 'app/(tabs)/profile.tsx';
let s = fs.readFileSync(p, 'utf8');

// Add Live chat row above Contact support.
s = s.replace(
  `          <LinkRow icon="message-circle" label="Contact support" onPress={() => router.push('/contact-support' as any)} />`,
  `          <LinkRow icon="message-square" label="Live chat" onPress={() => router.push('/live-chat' as any)} />
          <LinkRow icon="message-circle" label="Contact support" onPress={() => router.push('/contact-support' as any)} />`
);

fs.writeFileSync(p, s);
console.log('profile live-chat row added');
