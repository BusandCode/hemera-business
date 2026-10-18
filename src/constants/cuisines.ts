// Cuisines a store can pick (up to MAX_CUISINES). Shown to customers as one chip,
// e.g. "Nigerian · Rice · Grills", on the restaurant page.
export const CUISINES = [
  'Nigerian',
  'Rice',
  'Swallow',
  'Soups',
  'Grills',
  'Local dishes',
  'Continental',
  'Fast food',
  'Chinese',
  'Small chops',
  'Pastries',
  'Drinks',
] as const;

export const MAX_CUISINES = 4;

export const PRICE_LEVELS = [
  { value: '₦', label: 'Budget' },
  { value: '₦₦', label: 'Mid-range' },
  { value: '₦₦₦', label: 'Premium' },
] as const;

export type PriceLevel = (typeof PRICE_LEVELS)[number]['value'];
