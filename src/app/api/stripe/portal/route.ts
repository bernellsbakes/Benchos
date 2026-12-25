import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { getStripe } from '@/lib/stripe';

export async function POST() {
  try {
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
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const { data: bakeryId } = await supabase.rpc('ensure_user_bakery', {
      default_name: 'My Bakery',
    });

    if (!bakeryId) {
      return NextResponse.json(
        { error: 'Bakery workspace not found.' },
        { status: 404 }
      );
    }

    const admin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: bakery } = await admin
      .from('bakeries')
      .select('stripe_customer_id')
      .eq('id', bakeryId)
      .single();

    if (!bakery?.stripe_customer_id) {
      return NextResponse.json(
        { error: 'No active Stripe billing profile found.' },
        { status: 400 }
      );
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ||
      'http://localhost:3000';

    const stripe = getStripe();
    const portal = await stripe.billingPortal.sessions.create({
      customer: bakery.stripe_customer_id,
      return_url: `${appUrl}/settings`,
    });

    return NextResponse.json({ url: portal.url });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to open billing portal.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}