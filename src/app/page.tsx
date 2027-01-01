import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  Scale,
  ShieldCheck,
  Smartphone,
  Tag,
  Thermometer,
  Timer,
} from 'lucide-react';
import BrandMark from '@/components/BrandMark';

interface IngredientRow {
  name: string;
  weight: string;
}

interface WorkflowStep {
  icon: LucideIcon;
  title: string;
  description: string;
}

interface FeatureItem {
  icon: LucideIcon;
  badge: string;
  title: string;
  description: string;
}

interface PlanItem {
  name: string;
  price: string;
  cadence: string;
  tagline: string;
  cta: string;
  href: string;
  highlighted: boolean;
  badge?: string;
  features: string[];
}

interface FaqItem {
  q: string;
  a: string;
}

const PREVIEW_INGREDIENTS: IngredientRow[] = [
  { name: 'High-Extraction Bread Flour', weight: '15,059 g' },
  { name: 'Whole Wheat Flour', weight: '2,658 g' },
  { name: 'Water (Ice-Split Ready)', weight: '13,465 g' },
  { name: 'Liquid Levain (100% Hyd.)', weight: '3,543 g' },
  { name: 'Fine Sea Salt', weight: '390 g' },
];

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    icon: Clock,
    title: '1. Build, Scale & Time Your Dough',
    description:
      "Snap a recipe photo or enter Baker's %, lock in DDT water temp, and start custom fold and bake timers.",
  },
  {
    icon: Layers,
    title: '2. Plan Bowls & Sync Live',
    description:
      'Split multi-day doughs, levains, and sub-recipes across mixer bowls with real-time tablet checklists.',
  },
  {
    icon: ShieldCheck,
    title: '3. Cost, Label & Print',
    description:
      'Track real unit margins behind a Manager PIN, print EN/ES bench sheets, and export FDA thermal labels.',
  },
];

const FEATURES: FeatureItem[] = [
  {
    icon: Scale,
    badge: "Baker's Math",
    title: 'True Hydration & Instant Scaling',
    description:
      'Scale by loaf count, unit weight, or total flour with automatic 100% hydration levain math and sub-recipe rollups.',
  },
  {
    icon: Camera,
    badge: 'AI Import',
    title: 'Photo-to-Gram Recipe Capture',
    description:
      'Snap handwritten bench notes or cookbook pages and convert them straight into clean, gram-weighted formulas.',
  },
  {
    icon: Thermometer,
    badge: 'DDT Control',
    title: 'Smart Ice Splits & Levain Buffers',
    description:
      'Hit your Desired Dough Temperature every mix with automatic ice-to-tap water splits and +10% overnight levain buffers.',
  },
  {
    icon: Timer,
    badge: 'Fermentation',
    title: 'Multi-Stage Dough & Fold Timers',
    description:
      'Track autolyse, coil folds, bulk targets, and bake cycles with stage-by-stage countdowns built for real bench flow.',
  },
  {
    icon: Layers,
    badge: 'Production',
    title: 'Multi-SKU Bake Day & Bowl Planner',
    description:
      'Split multi-day doughs, preferments, and pastry batches across mixer bowls without losing track of totals.',
  },
  {
    icon: Smartphone,
    badge: 'Real-Time Sync',
    title: 'Live Bench Tablet Checklists',
    description:
      'Check off mix, fold, shape, and bake milestones once and keep phones, bench tablets, and office desktops in sync.',
  },
  {
    icon: Tag,
    badge: 'Compliance',
    title: 'EN/ES Bench Sheets & FDA Labels',
    description:
      'Print bilingual English/Spanish production sheets and export thermal-ready FDA ingredient and allergen labels.',
  },
  {
    icon: Lock,
    badge: 'Margins',
    title: 'PIN-Protected Costing & Margins',
    description:
      'Monitor true ingredient cost and per-unit profit margins safely behind a Manager PIN while staff stay focused on the bake.',
  },
];

const PLANS: PlanItem[] = [
  {
    name: 'Free',
    price: '$0',
    cadence: 'forever',
    tagline: 'Test the Formula Bench with zero commitment.',
    cta: 'Start Free',
    href: '/bench',
    highlighted: false,
    features: [
      'Up to 3 active formulas & 2 sub-recipes',
      "Baker's % scaling & true hydration math",
      'DDT water temperature & ice-split preview',
      'No credit card required',
    ],
  },
  {
    name: 'Cottage',
    price: '$19',
    cadence: '/mo',
    tagline: 'Built for micro-bakeries and cottage food producers.',
    cta: 'Choose Cottage',
    href: '/signup?plan=cottage',
    highlighted: true,
    badge: 'Most Popular',
    features: [
      'Unlimited formulas & sub-recipes',
      'Photo-to-gram recipe importing',
      'Recipe costing & unit margin tracking',
      'FDA thermal ingredient & allergen labels',
    ],
  },
  {
    name: 'Retail',
    price: '$49',
    cadence: '/mo',
    tagline: 'For storefront bakeries running daily multi-SKU production.',
    cta: 'Choose Retail',
    href: '/signup?plan=retail',
    highlighted: false,
    features: [
      'Everything in Cottage',
      'Multi-SKU Bake Day & Bowl Planner',
      'Operations Hub & live tablet checklists',
      'Equipment profiles & EN/ES bench sheets',
    ],
  },
  {
    name: 'Wholesale',
    price: '$99',
    cadence: '/mo',
    tagline: 'For high-volume kitchens managing shifts and wholesale accounts.',
    cta: 'Choose Wholesale',
    href: '/signup?plan=wholesale',
    highlighted: false,
    features: [
      'Everything in Retail',
      'Multi-seat team access & Manager PIN controls',
      'High-volume bowl & production scheduling',
      'Priority onboarding & email support',
    ],
  },
];

const FAQS: FaqItem[] = [
  {
    q: 'Can I test FlourBench before paying?',
    a: 'Yes. The Free plan gives you up to 3 formulas and 2 sub-recipes with no credit card required so you can run real bake math before upgrading.',
  },
  {
    q: 'Does it handle liquid levain and true hydration?',
    a: "Yes. FlourBench factors your starter's hydration (including 100% liquid levain) directly into total flour, total water, and overnight build buffers.",
  },
  {
    q: 'Can I switch plans or cancel anytime?',
    a: 'Yes. Upgrades, downgrades, and cancellations are self-serve inside your Stripe billing portal—cancellations stay active through the end of your current billing period.',
  },
  {
    q: 'Are the FDA labels ready for thermal printers?',
    a: 'Cottage and above export clean, structured ingredient and allergen labels formatted for thermal label workflows. Always verify final declarations against local food laws.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-stone-950 text-stone-100 selection:bg-amber-500/30 selection:text-amber-200">
      {/* Sticky Header */}
      <header className="sticky top-0 z-50 border-b border-stone-900 bg-stone-950/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 group">
            <BrandMark size="sm" />
            <span className="text-base font-bold tracking-tight text-stone-100 transition group-hover:text-amber-400">
              FlourBench
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-stone-400 md:flex">
            <a href="#features" className="transition hover:text-stone-100">
              Features
            </a>
            <a href="#pricing" className="transition hover:text-stone-100">
              Pricing
            </a>
            <Link href="/bench" className="transition hover:text-stone-100">
              Formula Bench
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-stone-800 bg-stone-900/70 px-3.5 py-2 text-sm font-medium text-stone-200 transition hover:border-stone-700 hover:text-white"
            >
              Log In
            </Link>
            <Link
              href="/bench"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-sm font-semibold text-stone-950 transition hover:bg-amber-400"
            >
              Open Bench
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-14 sm:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Left Copy */}
            <div className="lg:col-span-7">
              <div className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-medium text-amber-400">
                Built for artisan sourdough &amp; pastry production
              </div>

              <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl lg:leading-[1.05]">
                From handwritten formulas to a dialed-in bake day.
              </h1>

              <p className="mt-6 max-w-xl text-base leading-relaxed text-stone-400 sm:text-lg">
                FlourBench replaces scattered spreadsheets and flour-dusted notebooks with one
                fast operating system—baker&apos;s math, multi-stage dough timers, photo-to-gram
                importing, DDT ice splits, live tablet checklists, FDA thermal labels, and
                PIN-protected margins.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href="/bench"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 text-sm font-semibold text-stone-950 transition hover:bg-amber-400"
                >
                  Try Formula Bench Free
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#pricing"
                  className="inline-flex items-center rounded-xl border border-stone-800 bg-stone-900/70 px-6 py-3.5 text-sm font-semibold text-stone-100 transition hover:border-stone-700 hover:bg-stone-900"
                >
                  View Pricing
                </a>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-400">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  No credit card required to test the Formula Bench
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Syncs live across phones, bench tablets, and desktop
                </span>
              </div>
            </div>

            {/* Right Interactive-Style Formula Bench Preview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-stone-800 bg-stone-900/60 p-6 shadow-2xl shadow-black/50">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-500">
                      Formula Bench Preview
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-stone-100">
                      Country Sourdough &middot; 40 &times; 900g
                    </h2>
                  </div>
                  <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
                    76% True Hyd.
                  </span>
                </div>

                <div className="mt-5 divide-y divide-stone-800/80 border-y border-stone-800/80">
                  {PREVIEW_INGREDIENTS.map((item) => (
                    <div
                      key={item.name}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <span className="text-stone-300">{item.name}</span>
                      <span className="font-mono font-semibold text-amber-400">
                        {item.weight}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                      Smart Ice Split
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-stone-100">
                      1,240 g Ice
                    </p>
                    <p className="mt-0.5 text-xs text-stone-400">12,225 g Tap Water</p>
                  </div>
                  <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Overnight Levain
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-stone-100">
                      3,898 g Total
                    </p>
                    <p className="mt-0.5 text-xs text-stone-400">Includes +10% buffer</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/5 px-4 py-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-500">
                      Active Stage &middot; 4/8
                    </p>
                    <p className="mt-0.5 text-sm font-medium text-stone-100">
                      Coil Fold 2 — Target 78&deg;F dough
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-xl font-bold text-amber-400">18:42</p>
                    <p className="text-[11px] text-stone-400">+5m &middot; Next Stage</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3-Step Workflow Strip */}
          <div className="mt-16 grid gap-5 md:grid-cols-3">
            {WORKFLOW_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="rounded-2xl border border-stone-800 bg-stone-900/40 p-6"
                >
                  <Icon className="h-5 w-5 text-amber-500" />
                  <h3 className="mt-3.5 text-base font-semibold text-stone-100">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-stone-400">
                    {step.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 8-Element Product Features Grid */}
        <section
          id="features"
          className="scroll-mt-20 border-t border-stone-900/80 mx-auto max-w-6xl px-6 py-20"
        >
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-500">
              Everything On One Bench
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-stone-100 sm:text-4xl">
              Eight core tools built for real bakery production
            </h2>
            <p className="mt-3 text-base text-stone-400">
              Stop stitching together spreadsheets, kitchen timers, and label templates.
              FlourBench connects every step from overnight levain to retail shelf.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="flex flex-col rounded-2xl border border-stone-800 bg-stone-900/50 p-6 transition hover:border-amber-500/40"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-500">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-stone-800 bg-stone-950 px-2.5 py-0.5 text-[11px] font-medium text-stone-400">
                      {feature.badge}
                    </span>
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-stone-100">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-stone-400">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Full Pricing Section */}
        <section
          id="pricing"
          className="scroll-mt-20 border-t border-stone-900/80 mx-auto max-w-6xl px-6 py-20"
        >
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-stone-100 sm:text-4xl">
              Simple plans that scale with your ovens
            </h2>
            <p className="mt-2 text-base text-stone-400">
              Start free with up to 3 formulas and 2 sub-recipes. Upgrade or cancel anytime.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`flex flex-col justify-between rounded-2xl border p-6 ${
                  plan.highlighted
                    ? 'border-amber-500/60 bg-stone-900/90 shadow-lg shadow-amber-500/5'
                    : 'border-stone-800 bg-stone-900/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold uppercase tracking-wider ${
                        plan.highlighted ? 'text-amber-500' : 'text-stone-400'
                      }`}
                    >
                      {plan.name}
                    </span>
                    {plan.badge && (
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-4xl font-bold text-stone-100">{plan.price}</span>
                    <span className="text-sm text-stone-400">{plan.cadence}</span>
                  </div>
                  <p className="mt-2 text-sm text-stone-400">{plan.tagline}</p>

                  <ul className="mt-6 space-y-2.5 border-t border-stone-800 pt-5 text-sm text-stone-300">
                    {plan.features.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={plan.href}
                  className={`mt-8 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                    plan.highlighted
                      ? 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                      : 'border border-stone-700 bg-stone-950 text-stone-100 hover:border-stone-500'
                  }`}
                >
                  {plan.cta}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ Section */}
        <section className="border-t border-stone-900/80 mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold tracking-tight text-stone-100">
            Common questions
          </h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {FAQS.map((item) => (
              <div
                key={item.q}
                className="rounded-2xl border border-stone-800 bg-stone-900/40 p-6"
              >
                <h3 className="text-base font-semibold text-stone-100">{item.q}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-400">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mx-auto max-w-6xl px-6 pb-20 pt-4">
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-8 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-2xl font-bold text-stone-100">
                Ready to run your next bake day without spreadsheets?
              </h2>
              <p className="mt-1 text-sm text-stone-300">
                Open the Formula Bench free—no credit card required.
              </p>
            </div>
            <Link
              href="/bench"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-stone-950 transition hover:bg-amber-400"
            >
              Try Formula Bench Free
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-stone-900">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-stone-400 sm:flex-row">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-stone-200 font-semibold">
              <BrandMark size="sm" />
              <span>FlourBench</span>
            </div>
            <span className="text-stone-600">&middot;</span>
            <span>&copy; {new Date().getFullYear()} All rights reserved.</span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <a
              href="mailto:bernellsbaking@gmail.com?subject=FlourBench%20Support"
              className="transition hover:text-stone-200"
            >
              Support
            </a>
            <Link href="/terms" className="transition hover:text-stone-200">
              Terms of Service
            </Link>
            <Link href="/privacy" className="transition hover:text-stone-200">
              Privacy Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}