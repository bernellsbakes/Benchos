import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { getStripe, getTierForPriceId } from '@/lib/stripe';

export const runtime = 'nodejs';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function extractPeriodEndIso(sub: Stripe.Subscription): string | null {
  const itemPeriodEnd = sub.items.data[0]?.current_period_end;
  const rootPeriodEnd = (sub as unknown as { current_period_end?: number })
    .current_period_end;
  const epochSeconds = itemPeriodEnd ?? rootPeriodEnd ?? null;

  if (!epochSeconds) return null;
  return new Date(epochSeconds * 1000).toISOString();
}

async function syncSubscriptionToBakery(sub: Stripe.Subscription) {
  const admin = getAdminClient();
  const customerId =
    typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const bakeryIdFromMeta = sub.metadata?.bakery_id ?? null;

  const priceId = sub.items.data[0]?.price?.id ?? null;
  const isActive = sub.status === 'active' || sub.status === 'trialing';
  const mappedTier = getTierForPriceId(priceId);
  const metaPlan = sub.metadata?.plan;
  const fallbackTier =
    metaPlan === 'cottage' || metaPlan === 'retail' || metaPlan === 'wholesale'
      ? metaPlan
      : 'free';
  const tier = isActive
    ? mappedTier !== 'free'
      ? mappedTier
      : fallbackTier
    : 'free';

  const payload = {
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    subscription_tier: tier,
    subscription_status: sub.status,
    current_period_end: extractPeriodEndIso(sub),
  };

  const query = bakeryIdFromMeta
    ? admin.from('bakeries').update(payload).eq('id', bakeryIdFromMeta)
    : admin
        .from('bakeries')
        .update(payload)
        .eq('stripe_customer_id', customerId);

  const { error } = await query;
  if (error) {
    throw new Error(`Supabase update failed: ${error.message}`);
  }
}

export async function POST(req: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: 'Missing STRIPE_WEBHOOK_SECRET.' },
      { status: 500 }
    );
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json(
      { error: 'Missing stripe-signature header.' },
      { status: 400 }
    );
  }

  const rawBody = await req.text();
  const stripe = getStripe();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Invalid webhook signature.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const subscriptionId =
          typeof session.subscription === 'string'
            ? session.subscription
            : session.subscription?.id;

        if (subscriptionId) {
          const sub = await stripe.subscriptions.retrieve(subscriptionId);
          // Carry over checkout metadata if subscription metadata is empty
          if (!sub.metadata?.bakery_id && session.metadata?.bakery_id) {
            sub.metadata = {
              ...sub.metadata,
              bakery_id: session.metadata.bakery_id,
              plan: session.metadata.plan ?? '',
            };
          }
          await syncSubscriptionToBakery(sub);
        }
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        await syncSubscriptionToBakery(sub);
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Webhook handler failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}