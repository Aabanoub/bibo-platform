/**
 * Static finance categories, emoji icons, and quick-increment presets shared by
 * the Personal Finance page.
 */

export const CATEGORIES = [
  'Food',
  'Transport',
  'Shopping',
  'Entertainment',
  'Bills',
  'Health',
  'Education',
  'Salary',
  'Freelance',
  'Investment',
  'My Money',
  'Other',
] as const;

export const CATEGORY_EMOJI: Record<string, string> = {
  Food: '🍔',
  Transport: '🚗',
  Shopping: '🛍️',
  Entertainment: '🎬',
  Bills: '📄',
  Health: '🏥',
  Education: '📚',
  Salary: '💰',
  Freelance: '💻',
  Investment: '📈',
  'My Money': '💵',
  Other: '📦',
};

export const QUICK_AMOUNTS = [10, 25, 50, 100, 250];
