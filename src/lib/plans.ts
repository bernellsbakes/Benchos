export type PlanTier = 'free' | 'cottage' | 'retail' | 'wholesale';

export type GatedFeature =
  | 'unlimited_formulas'
  | 'unlimited_sub_recipes'
  | 'printable_labels'
  | 'custom_stages'
  | 'costing'
  | 'operations'
  | 'printable_checklists'
  | 'planner'
  | 'manager_pin'
  | 'team_invites'
  | 'spanish_ui'
  | 'unlimited_seats';

const TIER_RANK: Record<PlanTier, number> = {
  free: 0,
  cottage: 1,
  retail: 2,
  wholesale: 3,
};

export const PLAN_LIMITS: Record<
  PlanTier,
  {
    label: string;
    priceMonthly: number;
    maxFormulas: number;
    maxSubRecipes: number;
    maxTeamSeats: number;
  }
> = {
  free: {
    label: 'Free',
    priceMonthly: 0,
    maxFormulas: 3,
    maxSubRecipes: 2,
    maxTeamSeats: 1,
  },
  cottage: {
    label: 'Cottage',
    priceMonthly: 19,
    maxFormulas: Number.POSITIVE_INFINITY,
    maxSubRecipes: Number.POSITIVE_INFINITY,
    maxTeamSeats: 1,
  },
  retail: {
    label: 'Retail',
    priceMonthly: 49,
    maxFormulas: Number.POSITIVE_INFINITY,
    maxSubRecipes: Number.POSITIVE_INFINITY,
    maxTeamSeats: 3,
  },
  wholesale: {
    label: 'Wholesale',
    priceMonthly: 99,
    maxFormulas: Number.POSITIVE_INFINITY,
    maxSubRecipes: Number.POSITIVE_INFINITY,
    maxTeamSeats: Number.POSITIVE_INFINITY,
  },
};

export const FEATURE_MIN_TIER: Record<GatedFeature, PlanTier> = {
  unlimited_formulas: 'cottage',
  unlimited_sub_recipes: 'cottage',
  printable_labels: 'cottage',
  custom_stages: 'cottage',
  costing: 'cottage',
  operations: 'retail',
  printable_checklists: 'retail',
  planner: 'retail',
  manager_pin: 'retail',
  team_invites: 'retail',
  spanish_ui: 'retail',
  unlimited_seats: 'wholesale',
};

export function normalizePlanTier(tier: string | null | undefined): PlanTier {
  if (tier === 'cottage' || tier === 'retail' || tier === 'wholesale') {
    return tier;
  }
  return 'free';
}

export function getEffectiveTier(
  tier: string | null | undefined,
  status: string | null | undefined
): PlanTier {
  const normalized = normalizePlanTier(tier);
  if (normalized === 'free') return 'free';
  const isActive = status === 'active' || status === 'trialing';
  return isActive ? normalized : 'free';
}

export function hasTierAccess(
  effectiveTier: PlanTier,
  requiredTier: PlanTier
): boolean {
  return TIER_RANK[effectiveTier] >= TIER_RANK[requiredTier];
}

export function hasFeatureAccess(
  effectiveTier: PlanTier,
  feature: GatedFeature
): boolean {
  return hasTierAccess(effectiveTier, FEATURE_MIN_TIER[feature]);
}

export function getPlanLimits(effectiveTier: PlanTier) {
  return PLAN_LIMITS[effectiveTier];
}