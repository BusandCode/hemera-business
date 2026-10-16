const fs = require('fs');
const p = 'src/context/AuthContext.tsx';
let s = fs.readFileSync(p, 'utf8');
s = s.replace(
  "export function AuthProvider({ children }: { children: ReactNode }) {",
  "let __authRenderCount = 0;\nexport function AuthProvider({ children }: { children: ReactNode }) {\n  __authRenderCount++;\n  if (__authRenderCount % 20 === 0) console.log('[AuthProvider] render #', __authRenderCount);"
);
fs.writeFileSync(p, s);
console.log('logging added');
