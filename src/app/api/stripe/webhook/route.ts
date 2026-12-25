import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { getStripe, getTierForPriceId } from '@/lib/stripe';

function getAdminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

function extractPeriodEndIso(sub: Stripe.Subscription): string | null {
  const topLevel = (sub as unknown as { current_period_end?: number })
    .current_period_end;
  const itemLevel = (
    sub.items.data[0] as unknown as { current_period_end?: number } | undefined
  )?.current_period_end;
  const unix = topLevel ?? itemLevel ?? null;
  return unix ? new Date(unix * 1000).toISOString() : null;
}

async function syncSubscriptionToBakery(sub: Stripe.Subscription) {
  const admin = getAdminClient();
  const customerId =
    typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const bakeryIdFromMeta = sub.metadata?.bakery_id ?? null;

  const priceId = sub.items.data[0]?.price?.id ?? null;
  const isActive = sub.status === 'active' || sub.status === 'trialing';
  const tier = isActive ? getTierForPriceId(priceId) : 'free';

  const payload = {
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    subscription_tier: tier,
    subscription_status: sub.status,
    current_period_end: extractPeriodEndIso(sub),
  };

  if (bakeryIdFromMeta) {
    await admin.from('bakeries').update(payload).eq('id', bakeryIdFromMeta);
  } else {
    await admin
      .from('bakeries')
      .update(payload)
      .eq('stripe_customer_id', customerId);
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
    const msg =
      err instanceof Error ? err.message : 'Invalid webhook signature.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === 'subscription' && session.subscription) {
          const subId =
            typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription.id;
          const sub = await stripe.subscriptions.retrieve(subId);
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
    const msg =
      err instanceof Error ? err.message : 'Webhook handler failed.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}