import Link from 'next/link';
import {
  ArrowRight,
  Calendar,
  Camera,
  Check,
  DollarSign,
  Flame,
  Layers,
  Scale,
  Snowflake,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';

const FEATURES = [
  {
    icon: Scale,
    title: 'Formula Bench & Bench Mode',
    description:
      'Switch between Baker’s % and direct gram entry, reorder ingredients to match your mix order, and tap rows off in dark high-contrast Bench Mode.',
  },
  {
    icon: Camera,
    title: 'Photo & Link Recipe Importer',
    description:
      'Snap a photo of a handwritten notebook or paste a recipe URL. BenchOS extracts every ingredient and converts cups, spoons, and ounces straight to grams.',
  },
  {
    icon: Flame,
    title: 'DDT & Smart Ice-Water Splitter',
    description:
      'Hit your target Desired Dough Temperature year-round with 3- or 4-factor math and automatic ice-vs-tap-water splits when the kitchen runs warm.',
  },
  {
    icon: Layers,
    title: 'Sub-Recipes & Bake Day Planner',
    description:
      'Build fillings, glazes, and inclusions once, attach them to SKUs by gram or dough percentage, and roll multi-day prep offsets into one bake sheet.',
  },
  {
    icon: DollarSign,
    title: 'Costing, Margins & Labels',
    description:
      'Track true ingredient cost per unit alongside live retail and wholesale margins, and generate clean ingredient and allergen label lists automatically.',
  },
  {
    icon: Users,
    title: 'Team Roles & Daily Operations',
    description:
      'Invite bakers with role-based onboarding, store English and Spanish ingredient names side by side, and sync saved batch sizes across phone and bench.',
  },
];

const PRICING_TIERS = [
  {
    id: 'cottage',
    name: 'Cottage',
    price: '$19',
    tagline: 'For home processors, cottage bakers, and pop-up micro-bakeries.',
    featured: false,
    cta: 'Start Cottage Plan',
    features: [
      'Unlimited saved dough formulas & batch sizes',
      'Baker’s % & gram entry with Bench Mode',
      'DDT calculator & Smart Ice-Water Splitter',
      'Photo & URL cup-to-gram recipe importer',
      'Sub-recipes & allergen label generator',
    ],
  },
  {
    id: 'retail',
    name: 'Retail',
    price: '$49',
    tagline: 'For brick-and-mortar cafés, pastry shops, and daily retail counters.',
    featured: true,
    cta: 'Start Retail Plan',
    features: [
      'Everything in Cottage',
      'Bake Day Planner with multi-day prep offsets',
      'Ingredient costing & margin tracking',
      'Bilingual English / Spanish ingredient names',
      'Up to 5 team members with role invites',
    ],
  },
  {
    id: 'wholesale',
    name: 'Wholesale',
    price: '$99',
    tagline: 'For high-volume commissaries and multi-station wholesale kitchens.',
    featured: false,
    cta: 'Start Wholesale Plan',
    features: [
      'Everything in Retail',
      'Unlimited SKUs & fast wholesale catalog search',
      'Full Operations dashboard & production logs',
      'Unlimited team seats & role-based access',
      'Priority onboarding & support',
    ],
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-stone-950 text-stone-100">
      {/* Public Navigation */}
      <header className="sticky top-0 z-30 border-b border-stone-800/80 bg-stone-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-sm font-extrabold text-stone-950">
              B
            </span>
            <span className="text-base font-bold tracking-tight text-stone-100">
              BenchOS
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-stone-300 sm:flex">
            <a href="#features" className="transition hover:text-amber-400">
              Features
            </a>
            <a href="#pricing" className="transition hover:text-amber-400">
              Pricing
            </a>
            <Link href="/bench" className="transition hover:text-amber-400">
              Formula Bench
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-xs font-semibold text-stone-200 transition hover:bg-stone-800 sm:text-sm"
            >
              Log In
            </Link>
            <Link
              href="/bench"
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 transition hover:bg-amber-400 sm:text-sm"
            >
              Open Bench
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-stone-900">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 sm:py-24 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Built for artisan sourdough &amp; pastry production
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight text-stone-50 sm:text-5xl lg:text-6xl">
              From handwritten formulas to a dialed-in bake day.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-stone-300 sm:text-lg">
              BenchOS replaces scattered spreadsheets and flour-dusted notebooks with
              one fast operating system—baker&apos;s math, photo-to-gram recipe
              importing, DDT ice splits, bake day prep sheets, and real SKU margins.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/bench"
                className="flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 text-sm font-bold text-stone-950 shadow-lg shadow-amber-500/15 transition hover:bg-amber-400"
              >
                Try Formula Bench Free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#pricing"
                className="rounded-xl border border-stone-700 bg-stone-900 px-6 py-3.5 text-sm font-semibold text-stone-200 transition hover:bg-stone-800"
              >
                View Pricing
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-stone-400">
              <span className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-400" />
                No credit card required to test the calculator
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-400" />
                Works on phone, tablet, and bench desktop
              </span>
            </div>
          </div>

          {/* Live Product Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-stone-800 bg-stone-900/90 p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-stone-800 pb-3.5">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Formula Bench Preview
                  </div>
                  <div className="mt-0.5 text-lg font-bold text-stone-100">
                    Country Sourdough · 40 × 900g
                  </div>
                </div>
                <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-400">
                  76% True Hyd.
                </span>
              </div>

              <div className="mt-4 divide-y divide-stone-800/80 text-sm">
                {[
                  { name: 'High-Extraction Bread Flour', pct: '85%', wt: '15,059 g' },
                  { name: 'Whole Wheat Flour', pct: '15%', wt: '2,658 g' },
                  { name: 'Water (Ice-Split Ready)', pct: '76%', wt: '13,465 g' },
                  { name: 'Liquid Levain (100% Hyd.)', pct: '20%', wt: '3,543 g' },
                  { name: 'Fine Sea Salt', pct: '2.2%', wt: '390 g' },
                ].map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="truncate font-medium text-stone-200">
                      {row.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-3 font-mono">
                      <span className="text-xs text-stone-400">{row.pct}</span>
                      <span className="w-20 text-right font-bold text-amber-300">
                        {row.wt}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5">
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-sky-300">
                    <Snowflake className="h-3.5 w-3.5" />
                    Smart Ice Split
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold text-stone-100">
                    1,240 g Ice
                  </div>
                  <div className="text-xs text-sky-200/80">12,225 g Tap Water</div>
                </div>
                <div className="border-l border-sky-500/20 pl-3">
                  <div className="text-[11px] font-bold uppercase text-stone-400">
                    Overnight Levain
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold text-stone-100">
                    3,898 g Total
                  </div>
                  <div className="text-xs text-stone-400">Includes +10% buffer</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow Strip */}
      <section className="border-b border-stone-900 bg-stone-900/40">
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-8 sm:grid-cols-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Camera className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-stone-100">
                1. Snap or Build Your Formula
              </div>
              <p className="mt-0.5 text-xs text-stone-400">
                Import a cookbook page or enter Baker&apos;s % / grams directly.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-stone-100">
                2. Plan Every Prep Day
              </div>
              <p className="mt-0.5 text-xs text-stone-400">
                Roll doughs, levains, fillings, and toppings into one bake sheet.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Tag className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-stone-100">
                3. Cost, Label &amp; Scale
              </div>
              <p className="mt-0.5 text-xs text-stone-400">
                Verify margins per loaf, print allergen labels, and invite your crew.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-20">
        <div className="max-w-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
            Built for the Bench
          </div>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-stone-50 sm:text-4xl">
            Every calculation a production bakery runs before sunrise.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-stone-400 sm:text-base">
            Designed around real dough workflows—liquid levain builds, multi-day
            sub-recipe prep, high-volume SKU catalogs, and clean mobile scaling.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="rounded-2xl border border-stone-800 bg-stone-900/70 p-6 transition hover:border-amber-500/40"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-bold text-stone-100">
                  {feat.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-400">
                  {feat.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pricing Section */}
      <section
        id="pricing"
        className="border-t border-stone-900 bg-stone-900/30 py-20"
      >
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-2xl text-center">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Simple Bakery Pricing
            </div>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-stone-50 sm:text-4xl">
              Plans that grow from home ovens to wholesale decks.
            </h2>
            <p className="mt-3 text-sm text-stone-400 sm:text-base">
              Start free on the Formula Bench. Upgrade when you are ready to save
              full production plans, costings, and team seats.
            </p>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {PRICING_TIERS.map((tier) => (
              <div
                key={tier.id}
                className={`relative flex flex-col rounded-2xl border p-6 ${
                  tier.featured
                    ? 'border-amber-500 bg-stone-900 shadow-xl shadow-amber-500/10'
                    : 'border-stone-800 bg-stone-900/70'
                }`}
              >
                {tier.featured && (
                  <span className="absolute -top-3 left-6 rounded-full bg-amber-500 px-3 py-0.5 text-xs font-extrabold text-stone-950">
                    Most Popular
                  </span>
                )}

                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xl font-bold text-stone-100">
                    {tier.name}
                  </h3>
                  <div>
                    <span className="font-mono text-3xl font-extrabold text-stone-50">
                      {tier.price}
                    </span>
                    <span className="text-xs text-stone-400">/mo</span>
                  </div>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-stone-400">
                  {tier.tagline}
                </p>

                <ul className="mt-6 flex-1 space-y-2.5 text-sm text-stone-200">
                  {tier.features.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href={`/login?plan=${tier.id}`}
                  className={`mt-8 block w-full rounded-xl py-3 text-center text-sm font-bold transition ${
                    tier.featured
                      ? 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                      : 'border border-stone-700 bg-stone-950 text-stone-100 hover:border-amber-500/50 hover:bg-stone-800'
                  }`}
                >
                  {tier.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-stone-900 py-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-stone-500">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-amber-500 text-[11px] font-extrabold text-stone-950">
              B
            </span>
            <span className="font-semibold text-stone-300">BenchOS</span>
            <span>· Artisan Bakery Operating System</span>
          </div>

          <div className="flex items-center gap-5">
            <Link href="/bench" className="hover:text-stone-300">
              Formula Bench
            </Link>
            <a href="#features" className="hover:text-stone-300">
              Features
            </a>
            <a href="#pricing" className="hover:text-stone-300">
              Pricing
            </a>
            <Link href="/login" className="hover:text-stone-300">
              Log In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}