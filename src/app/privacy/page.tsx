import Link from 'next/link';

export const metadata = {
  title: 'Privacy Policy — FlourBench',
};

export default function PrivacyPage() {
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
            Privacy Policy
          </h1>
          <p className="text-xs text-stone-400">
            Last updated: December 28, 2026
          </p>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            1. Information We Collect
          </h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-stone-100">Account details:</strong> Email
              address, authentication credentials (hashed), and optional display
              name.
            </li>
            <li>
              <strong className="text-stone-100">Bakery workspace data:</strong>{' '}
              Formulas, sub-recipes, ingredient unit costs, labor/overhead
              inputs, bake-day schedules, equipment profiles, and shift notes.
            </li>
            <li>
              <strong className="text-stone-100">Billing metadata:</strong>{' '}
              Subscription tier, billing status, and Stripe customer/subscription
              IDs. Payment card numbers are handled exclusively by Stripe and
              never touch FlourBench servers.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            2. How We Use &amp; Protect Your Data
          </h2>
          <p>
            We use your information strictly to operate your bakery workspace,
            sync production data across your team&apos;s devices, process
            subscriptions, and respond to support requests. Workspace data is
            isolated per bakery using database Row-Level Security (RLS). We
            never sell your personal information or proprietary recipes.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            3. Trusted Service Providers
          </h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-stone-100">Supabase:</strong> User
              authentication and PostgreSQL database hosting.
            </li>
            <li>
              <strong className="text-stone-100">Stripe:</strong> Subscription
              checkout, invoicing, and payment processing.
            </li>
            <li>
              <strong className="text-stone-100">Vercel:</strong> Web
              application hosting and edge delivery.
            </li>
            <li>
              <strong className="text-stone-100">Google AI API:</strong> Used
              only when you explicitly submit a photo or URL through the Recipe
              Importer to extract structured ingredients.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-stone-300">
          <h2 className="text-lg font-semibold text-amber-400">
            4. Data Retention &amp; Deletion
          </h2>
          <p>
            You may delete individual formulas, notes, or ingredients at any
            time inside the app. To request permanent deletion of your entire
            account and bakery workspace, email{' '}
            <a
              href="mailto:support@flourbench.app"
              className="text-amber-400 hover:underline"
            >
              support@flourbench.app
            </a>{' '}
            from your account email address.
          </p>
        </section>
      </div>
    </main>
  );
}