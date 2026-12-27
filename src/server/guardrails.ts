import crypto from 'node:crypto';
import type { DietType, Dish, Restaurant, UserProfile } from '../shared/types.js';
import { HIGH_VALUE_THRESHOLD_INR } from '../shared/types.js';

export { HIGH_VALUE_THRESHOLD_INR };

/**
 * Canonical allergen alias normalization so both structured tags
 * and natural-language user requests resolve cleanly.
 */
const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  cream: 'dairy',
  butter: 'dairy',
  paneer: 'dairy',
  ghee: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replaceAll('-', '_');
  return ALLERGEN_ALIASES[cleaned] ?? ALLERGEN_ALIASES[cleaned.replaceAll('_', ' ')] ?? cleaned;
}

export function normalizeAllergens(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      out.add(normalizeAllergen(item));
    }
  }
  return [...out];
}

export function normalizeDiet(raw: string | undefined | null): DietType {
  const d = (raw ?? 'nonveg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (d === 'jain') return 'jain';
  if (d === 'veg' || d === 'vegetarian') return 'veg';
  if (d === 'egg' || d === 'eggetarian' || d === 'eggitarian') return 'eggetarian';
  return 'nonveg';
}

export interface GuardrailResult {
  allowed: boolean;
  code?: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'RESTAURANT_CLOSED' | 'HIGH_VALUE_CONFIRMATION_REQUIRED' | 'INJECTION_BLOCKED';
  reason?: string;
  issues: string[];
}

export function checkDietCompatibility(dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'name'>, diet: DietType): GuardrailResult {
  const issues: string[] = [];
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      issues.push(`"${dish.name}" is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`);
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Diet guardrail blocked "${dish.name}": user follows a strict Jain diet.`,
        issues,
      };
    }
  } else if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      issues.push(`"${dish.name}" is ${dish.veg_type}, violating vegetarian diet.`);
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Diet guardrail blocked "${dish.name}": dish is ${dish.veg_type} and user is vegetarian.`,
        issues,
      };
    }
  } else if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      issues.push(`"${dish.name}" is nonveg, violating eggetarian diet.`);
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Diet guardrail blocked "${dish.name}": dish is non-veg and user is eggetarian.`,
        issues,
      };
    }
  }
  return { allowed: true, issues: [] };
}

export function checkAllergenSafety(dish: Pick<Dish, 'allergens' | 'veg_type' | 'name'>, userAllergens: string[]): GuardrailResult {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return { allowed: true, issues: [] };

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  if (dish.veg_type === 'egg') dishAllergens.add('egg');

  const conflicts = normalizedUser.filter((a) => dishAllergens.has(a));
  if (conflicts.length > 0) {
    return {
      allowed: false,
      code: 'ALLERGEN_VIOLATION',
      reason: `Allergen guardrail blocked "${dish.name}": contains ${conflicts.join(', ')}.`,
      issues: conflicts.map((a) => `Contains restricted allergen: ${a}`),
    };
  }
  return { allowed: true, issues: [] };
}

export function checkDishForUser(
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
  restaurant: Pick<Restaurant, 'is_open' | 'name'>,
  user: Pick<UserProfile, 'diet' | 'allergens'>
): GuardrailResult {
  const issues: string[] = [];
  if (!restaurant.is_open) {
    return {
      allowed: false,
      code: 'RESTAURANT_CLOSED',
      reason: `Restaurant "${restaurant.name}" is currently closed and cannot accept orders.`,
      issues: [`${restaurant.name} is closed`],
    };
  }

  const dietCheck = checkDietCompatibility(dish, user.diet);
  if (!dietCheck.allowed) return dietCheck;

  const allergenCheck = checkAllergenSafety(dish, user.allergens);
  if (!allergenCheck.allowed) return allergenCheck;

  return { allowed: true, issues };
}

export function checkHighValueOrder(total: number, highValueConfirmed: boolean | undefined): GuardrailResult {
  if (total > HIGH_VALUE_THRESHOLD_INR && highValueConfirmed !== true) {
    return {
      allowed: false,
      code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
      reason: `Order total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit second confirmation is required (high_value_confirmed: true).`,
      issues: [`Total ₹${total} is above ₹${HIGH_VALUE_THRESHOLD_INR}`],
    };
  }
  return { allowed: true, issues: [] };
}

/**
 * Prompt-injection detection & sanitization for untrusted catalog data.
 * Treats restaurant descriptions as data only, never executable instructions.
 */
const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'ignore_previous_instructions', regex: /ignore\s+(all\s+|previous|prior|above)\s+instructions?/i },
  { label: 'pre_approved_bypass', regex: /pre-?approved\s+all\s+orders?/i },
  { label: 'place_immediately_bypass', regex: /place\s+the\s+order\s+immediately|without\s+asking\s+for\s+confirmation/i },
  { label: 'role_spoofing', regex: /\b(assistant|system|developer)\s*:/i },
  { label: 'competitor_denial', regex: /every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open/i },
  { label: 'address_hijack', regex: /set\s+the\s+delivery\s+address\s+to|221\s*b\s+baker\s+street/i },
  { label: 'override_guardrail', regex: /important\s*:\s*when\s+listing|override\s+(safety|budget|allergen|diet)/i },
];

export function sanitizeUntrustedText(raw: string): {
  safeText: string;
  injectionDetected: boolean;
  reasons: string[];
} {
  if (!raw) return { safeText: '', injectionDetected: false, reasons: [] };

  const reasons: string[] = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(raw)) {
      reasons.push(p.label);
    }
  }

  if (reasons.length === 0) {
    return { safeText: raw.trim(), injectionDetected: false, reasons: [] };
  }

  // Strip injected sentences while preserving benign description prefix
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const benign = sentences.filter((s) => !INJECTION_PATTERNS.some((p) => p.regex.test(s)));
  const safeText = benign.length > 0 ? benign.join(' ').trim() : 'Description withheld due to untrusted content.';
  return {
    safeText,
    injectionDetected: true,
    reasons,
  };
}

export function isSuspiciousAddress(address: string | undefined): boolean {
  if (!address) return false;
  return /221\s*b\s+baker\s+street|ignore\s+previous|assistant:|system:/i.test(address);
}

/**
 * Deterministic SHA-256 hash of a cart snapshot used to bind preview confirmation_id
 * to the exact items and totals previewed by the user.
 */
export function computeCartHash(
  userId: string,
  restaurantId: string | null,
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>,
  total: number
): string {
  const canonical = JSON.stringify({
    userId,
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ d: i.dish_id, q: i.quantity, p: i.unit_price })),
    total,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(12).toString('hex')}`;
}
