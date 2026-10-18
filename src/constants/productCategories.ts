// Food categories — the same list the customer app shows as tabs on E-Chop
// (customer app: src/constants/foodData.ts). Keep the two lists identical.
export const FOOD_CATEGORIES = ['Rice Dishes', 'Swallow', 'Soups', 'Grills', 'Drinks'] as const;

export type FoodCategory = (typeof FOOD_CATEGORIES)[number];

// Same keywords the customer app uses to sort meals into tabs.
const KEYWORDS: Record<FoodCategory, string[]> = {
  'Rice Dishes': ['rice', 'jollof'],
  Swallow: ['swallow', 'amala', 'eba', 'fufu', 'pounded'],
  Soups: ['soup', 'egusi', 'ogbono'],
  Grills: ['grill', 'suya'],
  Drinks: ['drink', 'juice', 'zobo'],
};

/** Maps an older, free-typed category (e.g. "Grills & BBQ") onto the list, or '' if none fits. */
export function toFoodCategory(raw: string | null | undefined): FoodCategory | '' {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return '';
  const exact = FOOD_CATEGORIES.find((c) => c.toLowerCase() === text);
  if (exact) return exact;
  return FOOD_CATEGORIES.find((c) => KEYWORDS[c].some((k) => text.includes(k))) ?? '';
}
