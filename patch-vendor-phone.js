const fs = require('fs');
const p = 'src/lib/vendor.ts';
let s = fs.readFileSync(p, 'utf8');

// Never send null for business_phone — send an empty string so the column is at least not null.
s = s.replace(
  "business_phone: input.businessPhone?.trim() || null,",
  "business_phone: input.businessPhone?.trim() || '',"
);

// Same for business_email and address/state/lga — keep them as '' not null so the profile screen never shows 'Not set' for something the user filled in.
s = s.replace(
  "business_email: input.businessEmail?.trim().toLowerCase() || null,",
  "business_email: input.businessEmail?.trim().toLowerCase() || '',"
);
s = s.replace(
  "address: input.address?.trim() || null,",
  "address: input.address?.trim() || '',"
);
s = s.replace(
  "state: input.state?.trim() || null,",
  "state: input.state?.trim() || '',"
);
s = s.replace(
  "lga: input.lga?.trim() || null,",
  "lga: input.lga?.trim() || '',"
);

fs.writeFileSync(p, s);
console.log('vendor phone/email/address patched');
