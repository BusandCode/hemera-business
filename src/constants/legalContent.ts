export type LegalBlock =
  | { type: 'p'; text: string }
  | { type: 'sub'; text: string }
  | { type: 'list'; items: string[] };

export type LegalSection = { title: string; blocks: LegalBlock[] };
export type LegalDoc = {
  title: string;
  updated: string;
  intro: string[];
  sections: LegalSection[];
  closing?: string;
};

export const termsOfUse: LegalDoc = {
  title: 'Business Terms of Use',
  updated: 'October 2026',
  intro: [
    'These Business Terms govern your use of Hemera Business as a vendor on the Hemera platform.',
  ],
  sections: [
    {
      title: '1. Eligibility',
      blocks: [
        { type: 'p', text: 'You must register a business account and complete verification before you can list products or receive orders.' },
      ],
    },
    {
      title: '2. Service Standards',
      blocks: [
        { type: 'p', text: 'Vendors must fulfil accepted orders to the standard described on Hemera and within the applicable timelines.' },
      ],
    },
    {
      title: '3. Order Handling',
      blocks: [
        { type: 'p', text: 'E-Chop vendors receive only orders placed with their published store. E-Wash vendors receive broadcast orders and the first eligible partner to accept wins the order.' },
      ],
    },
    {
      title: '4. Earnings & Payouts',
      blocks: [
        { type: 'p', text: 'Earnings are calculated from the Hemera ledger. Withdrawals are reviewed and paid out manually by authorised Hemera administrators.' },
      ],
    },
    {
      title: '5. Account Suspension',
      blocks: [
        { type: 'p', text: 'Hemera may suspend a business account for fraud, repeated failed fulfilment, or breaches of these Terms.' },
      ],
    },
  ],
  closing: 'By creating a Hemera Business account you agree to these Terms and the Hemera Privacy Policy.',
};

export const privacyPolicy: LegalDoc = {
  title: 'Privacy Policy',
  updated: 'October 2026',
  intro: [
    'Hemera respects your privacy. This policy explains what we collect from business accounts and how we use it.',
  ],
  sections: [
    {
      title: '1. Information We Collect',
      blocks: [
        { type: 'p', text: 'Business name, contact details, service location, verification documents, and transaction records.' },
      ],
    },
    {
      title: '2. How We Use It',
      blocks: [
        { type: 'p', text: 'To verify your business, route orders, calculate earnings, process payouts, and provide support.' },
      ],
    },
    {
      title: '3. Sharing',
      blocks: [
        { type: 'p', text: 'We share relevant order details with assigned delivery partners and payment providers as needed to fulfil services.' },
      ],
    },
    {
      title: '4. Security',
      blocks: [
        { type: 'p', text: 'We use industry-standard safeguards. You are responsible for keeping your login credentials secure.' },
      ],
    },
  ],
  closing: 'Contact support within the Hemera Business app for any privacy request.',
};
