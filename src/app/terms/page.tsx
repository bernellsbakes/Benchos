import Link from 'next/link';

export const metadata = {
  title: 'Terms of Service — FlourBench',
};

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-stone-950 text-stone-200 px-4 py-10 md:py-16">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="space-y-2 border-b border-stone-800 pb-6">
          <Link
            href="/"
            className="text-xs font-medium text-amber-400 hover:text-amber-300"
          >
            ← Back to FlourBench
          </Link>
          <h1 className="text-3xl font-bold tracking-tight text-stone-100">
            Terms of Service
          </h1>
          <p className="text-xs text-stone-400">
            Last updated: December 28, 2026
          </p>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            1. Overview &amp; Acceptance
          </h2>
          <p>
            By creating an account or using FlourBench (&ldquo;the Service&rdquo;),
            you agree to these Terms of Service. If you are using FlourBench on
            behalf of a bakery or food business, you confirm that you have
            authority to bind that business to these terms.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            2. Your Formulas &amp; Business Data
          </h2>
          <p>
            You retain 100% ownership of all formulas, sub-recipes, ingredient
            costs, margins, shift notes, and production schedules you enter into
            FlourBench. We do not sell your recipes, share them with other
            bakeries, or use your proprietary formulas to train public AI models.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            3. Food Safety, Allergen &amp; FDA Label Verification
          </h2>
          <p>
            FlourBench generates ingredient statements, allergen callouts,
            yield estimates, and temperature logs strictly from the data you
            enter or import. You are solely responsible for verifying all
            ingredient weights, sub-ingredient declarations, allergens, shelf
            life, and compliance with federal FDA and state cottage-food or
            retail food regulations before selling or distributing any product.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            4. Subscriptions, Billing &amp; Cancellation
          </h2>
          <p>
            Paid plans (Cottage, Retail, and Wholesale) are billed monthly via
            Stripe and renew automatically until canceled. You can switch plans,
            update your payment method, or cancel at any time from{' '}
            <strong className="text-stone-100">Settings → Manage Billing</strong>.
            Cancellations take effect at the end of your current billing period,
            and your account reverts to the Free tier without deleting your
            stored formulas.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            5. Availability &amp; Limitation of Liability
          </h2>
          <p>
            FlourBench is provided &ldquo;as is&rdquo; without warranties of any
            kind. To the maximum extent permitted by law, FlourBench is not
            liable for lost production batches, spoiled ingredients, indirect
            damages, or lost profits arising from use of the Service. Our total
            liability for any claim is limited to the fees you paid to
            FlourBench in the preceding three months.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            6. Contact
          </h2>
          <p>
            Questions about these terms? Email{' '}
            <a
              href="mailto:support@flourbench.app"
              className="text-amber-400 hover:underline"
            >
              support@flourbench.app
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}