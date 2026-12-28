import Stripe from 'stripe';

export type SubscriptionTier = 'free' | 'cottage' | 'retail' | 'wholesale';

let stripeInstance: Stripe | null = null;

function parsePriceIds(...rawValues: Array<string | undefined>): string[] {
  return rawValues
    .flatMap((raw) => (raw ?? '').split(','))
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
}

export function getStripe(): Stripe {
  if (!stripeInstance) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw new Error('Missing STRIPE_SECRET_KEY environment variable.');
    }
    stripeInstance = new Stripe(key, { typescript: true });
  }
  return stripeInstance;
}

/**
 * Returns the active (first) Stripe Price ID used for new checkouts.
 * If an env var contains comma-separated IDs (e.g. "price_v2,price_v1_founding"),
 * the first ID is used for new signups while all listed IDs remain valid on renewal.
 */
export function getPriceIdForTier(tier: string): string | null {
  if (tier === 'cottage') {
    return parsePriceIds(process.env.STRIPE_PRICE_COTTAGE)[0] ?? null;
  }
  if (tier === 'retail') {
    return parsePriceIds(process.env.STRIPE_PRICE_RETAIL)[0] ?? null;
  }
  if (tier === 'wholesale') {
    return parsePriceIds(process.env.STRIPE_PRICE_WHOLESALE)[0] ?? null;
  }
  return null;
}

/**
 * Maps any current or grandfathered/founding Stripe Price ID back to its tier.
 * Accepts comma-separated IDs in STRIPE_PRICE_<TIER> and/or STRIPE_PRICE_<TIER>_LEGACY.
 */
export function getTierForPriceId(
  priceId: string | null | undefined
): SubscriptionTier {
  const cleanId = priceId?.trim();
  if (!cleanId) return 'free';

  const cottageIds = parsePriceIds(
    process.env.STRIPE_PRICE_COTTAGE,
    process.env.STRIPE_PRICE_COTTAGE_LEGACY
  );
  if (cottageIds.includes(cleanId)) return 'cottage';

  const retailIds = parsePriceIds(
    process.env.STRIPE_PRICE_RETAIL,
    process.env.STRIPE_PRICE_RETAIL_LEGACY
  );
  if (retailIds.includes(cleanId)) return 'retail';

  const wholesaleIds = parsePriceIds(
    process.env.STRIPE_PRICE_WHOLESALE,
    process.env.STRIPE_PRICE_WHOLESALE_LEGACY
  );
  if (wholesaleIds.includes(cleanId)) return 'wholesale';

  return 'free';
}