import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock, Layers, ShieldCheck } from 'lucide-react';
import BrandMark from '@/components/BrandMark';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-stone-950 text-stone-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-stone-800/80 bg-stone-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 md:px-8">
          <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
            <BrandMark size="sm" />
            <span className="text-base font-bold tracking-tight text-stone-100 group-hover:text-amber-400 transition">
              FlourBench
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-stone-300">
            <a href="#features" className="hover:text-stone-100 transition">
              Features
            </a>
            <a href="#pricing" className="hover:text-stone-100 transition">
              Pricing
            </a>
            <Link href="/bench" className="hover:text-stone-100 transition">
              Formula Bench
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-sm font-medium text-stone-200 hover:bg-stone-800 transition"
            >
              Log In
            </Link>
            <Link
              href="/bench"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400 transition"
            >
              Open Bench
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto max-w-6xl px-4 py-14 md:px-8 md:py-20 space-y-20">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-300">
              Built for artisan sourdough &amp; pastry production
            </div>

            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight leading-[1.05] text-stone-50">
              From handwritten formulas to a dialed-in bake day.
            </h1>

            <p className="text-base sm:text-lg leading-relaxed text-stone-400 max-w-2xl">
              FlourBench replaces scattered spreadsheets and flour-dusted
              notebooks with one fast operating system—baker&apos;s math,
              multi-stage dough timers, photo-to-gram importing, DDT ice splits,
              live tablet checklists, FDA thermal labels, and PIN-protected
              margins.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 text-sm font-bold text-stone-950 hover:bg-amber-400 transition"
              >
                Try Formula Bench Free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#pricing"
                className="rounded-xl border border-stone-700 bg-stone-900 px-5 py-3.5 text-sm font-semibold text-stone-200 hover:bg-stone-800 transition"
              >
                View Pricing
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-400 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                No credit card required to test the Formula Bench
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Syncs live across phones, bench tablets, and desktop
              </span>
            </div>
          </div>

          {/* Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-stone-800 bg-stone-900/90 p-6 shadow-2xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    Formula Bench Preview
                  </div>
                  <div className="text-lg font-bold text-stone-100 mt-0.5">
                    Country Sourdough · 40 × 900g
                  </div>
                </div>
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                  76% True Hyd.
                </span>
              </div>

              <dl className="divide-y divide-stone-800 text-sm">
                <div className="flex justify-between py-2">
                  <dt className="text-stone-400">High-Extraction Bread Flour</dt>
                  <dd className="font-mono font-semibold text-amber-400">
                    15,059 g
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-stone-400">Whole Wheat Flour</dt>
                  <dd className="font-mono font-semibold text-amber-400">
                    2,658 g
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-stone-400">Water (Ice-Split Ready)</dt>
                  <dd className="font-mono font-semibold text-amber-400">
                    13,465 g
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-stone-400">Liquid Levain (100% Hyd.)</dt>
                  <dd className="font-mono font-semibold text-amber-400">
                    3,543 g
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-stone-400">Fine Sea Salt</dt>
                  <dd className="font-mono font-semibold text-amber-400">
                    390 g
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-stone-800 bg-stone-950 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                    Smart Ice Split
                  </div>
                  <div className="text-lg font-bold text-stone-100 mt-0.5">
                    1,240 g Ice
                  </div>
                  <div className="text-[11px] text-stone-500">
                    12,225 g Tap Water
                  </div>
                </div>
                <div className="rounded-xl border border-stone-800 bg-stone-950 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Overnight Levain
                  </div>
                  <div className="text-lg font-bold text-stone-100 mt-0.5">
                    3,898 g Total
                  </div>
                  <div className="text-[11px] text-stone-500">
                    Includes +10% buffer
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-stone-950 px-4 py-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                    Active Stage · 4/8
                  </div>
                  <div className="text-xs font-medium text-stone-200">
                    Coil Fold 2 — Target 78°F dough
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xl font-bold text-amber-400">18:42</div>
                  <div className="text-[10px] text-stone-500">+5m · Next Stage</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-stone-800 bg-stone-900/60 p-6 space-y-2">
            <Clock className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold text-stone-100">
              1. Build, Scale &amp; Time Your Dough
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              Snap a recipe photo or enter Baker&apos;s %, lock in DDT water
              temp, and start custom fold and bake timers.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-800 bg-stone-900/60 p-6 space-y-2">
            <Layers className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold text-stone-100">
              2. Plan Bowls &amp; Sync Live
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              Split multi-day doughs, levains, and sub-recipes across mixer
              bowls with real-time tablet checklists.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-800 bg-stone-900/60 p-6 space-y-2">
            <ShieldCheck className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold text-stone-100">
              3. Cost, Label &amp; Print
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              Track real unit margins behind a Manager PIN, print EN/ES bench
              sheets, and export FDA thermal labels.
            </p>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-stone-100">
              Simple plans that scale with your ovens
            </h2>
            <p className="text-sm text-stone-400">
              Start free with up to 3 formulas and 2 sub-recipes. Upgrade anytime.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-stone-800 bg-stone-900 p-6 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Free
              </div>
              <div className="text-3xl font-black text-stone-100">$0</div>
              <p className="text-xs text-stone-400">
                Up to 3 formulas, 2 sub-recipes, and visual previews.
              </p>
            </div>
            <div className="rounded-2xl border border-amber-500/50 bg-stone-900 p-6 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Cottage
              </div>
              <div className="text-3xl font-black text-stone-100">
                $19<span className="text-sm font-normal text-stone-400">/mo</span>
              </div>
              <p className="text-xs text-stone-400">
                Unlimited formulas, recipe costing, margins, and FDA labels.
              </p>
            </div>
            <div className="rounded-2xl border border-stone-800 bg-stone-900 p-6 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-300">
                Retail
              </div>
              <div className="text-3xl font-black text-stone-100">
                $49<span className="text-sm font-normal text-stone-400">/mo</span>
              </div>
              <p className="text-xs text-stone-400">
                Bake Day Planner, Operations Hub, equipment profiles &amp; checklists.
              </p>
            </div>
            <div className="rounded-2xl border border-stone-800 bg-stone-900 p-6 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-300">
                Wholesale
              </div>
              <div className="text-3xl font-black text-stone-100">
                $99<span className="text-sm font-normal text-stone-400">/mo</span>
              </div>
              <p className="text-xs text-stone-400">
                Multi-seat team access and high-volume production tools.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-stone-800/80 py-8 px-4 md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 text-xs text-stone-500">
          <div className="flex items-center gap-2">
            <BrandMark size="sm" />
            <span>FlourBench</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-stone-300 underline">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-stone-300 underline">
              Privacy Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}