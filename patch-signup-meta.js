const fs = require('fs');
const p = 'src/context/AuthContext.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  "options: { data: { full_name: fullName, role: 'vendor' } },",
  "options: { data: { full_name: fullName, role: 'vendor', business_name: vendorInput.businessName, category: vendorInput.category } },"
);

fs.writeFileSync(p, s);
console.log('signUp metadata patched');
