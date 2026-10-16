const fs = require('fs');
const p = 'app/_layout.tsx';
let s = fs.readFileSync(p, 'utf8');

// Import LockProvider + LockOverlay
if (!s.includes("LockProvider")) {
  s = s.replace(
    "import { AuthProvider } from '../src/context/AuthContext';",
    "import { AuthProvider } from '../src/context/AuthContext';\nimport { LockProvider } from '../src/context/LockContext';\nimport { LockOverlay } from '../src/components/LockOverlay';"
  );
}

// Wrap children with LockProvider + mount LockOverlay inside AuthProvider
s = s.replace(
  `          <AuthProvider>
            <AvailabilityProvider>`,
  `          <AuthProvider>
            <LockProvider>
            <AvailabilityProvider>`
);
s = s.replace(
  `            </AvailabilityProvider>
          </AuthProvider>`,
  `            </AvailabilityProvider>
            <LockOverlay />
            </LockProvider>
          </AuthProvider>`
);

fs.writeFileSync(p, s);
console.log('root layout patched');
