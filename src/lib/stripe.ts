import Stripe from 'stripe';

export type SubscriptionTier = 'free' | 'cottage' | 'retail' | 'wholesale';

let stripeInstance: Stripe | null = null;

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

export function getPriceIdForTier(tier: string): string | null {
  if (tier === 'cottage') return process.env.STRIPE_PRICE_COTTAGE ?? null;
  if (tier === 'retail') return process.env.STRIPE_PRICE_RETAIL ?? null;
  if (tier === 'wholesale') return process.env.STRIPE_PRICE_WHOLESALE ?? null;
  return null;
}

export function getTierForPriceId(priceId: string | null | undefined): SubscriptionTier {
  if (!priceId) return 'free';
  if (priceId === process.env.STRIPE_PRICE_COTTAGE) return 'cottage';
  if (priceId === process.env.STRIPE_PRICE_RETAIL) return 'retail';
  if (priceId === process.env.STRIPE_PRICE_WHOLESALE) return 'wholesale';
  return 'free';
}