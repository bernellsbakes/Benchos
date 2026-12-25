import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { getPriceIdForTier, getStripe } from '@/lib/stripe';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { plan?: string };
    const plan = body.plan ?? '';
    const priceId = getPriceIdForTier(plan);

    if (!priceId) {
      return NextResponse.json(
        { error: 'Invalid or unconfigured plan selected.' },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: () => {},
        },
      }
    );

    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { error: 'Please sign in before subscribing.' },
        { status: 401 }
      );
    }

    const { data: bakeryId, error: bakeryErr } = await supabase.rpc(
      'ensure_user_bakery',
      { default_name: 'My Bakery' }
    );

    if (bakeryErr || !bakeryId) {
      return NextResponse.json(
        { error: bakeryErr?.message || 'Could not resolve bakery workspace.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: bakery } = await admin
      .from('bakeries')
      .select('id, stripe_customer_id')
      .eq('id', bakeryId)
      .single();

    const stripe = getStripe();
    let customerId = bakery?.stripe_customer_id ?? null;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email ?? undefined,
        metadata: {
          bakery_id: String(bakeryId),
          supabase_user_id: user.id,
        },
      });
      customerId = customer.id;

      await admin
        .from('bakeries')
        .update({ stripe_customer_id: customerId })
        .eq('id', bakeryId);
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ||
      'http://localhost:3000';

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${appUrl}/settings?billing=success`,
      cancel_url: `${appUrl}/settings?billing=canceled`,
      metadata: {
        bakery_id: String(bakeryId),
        plan,
      },
      subscription_data: {
        metadata: {
          bakery_id: String(bakeryId),
          plan,
        },
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to start Stripe Checkout.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}