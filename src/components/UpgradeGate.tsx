'use client';

import Link from 'next/link';
import { PLAN_LIMITS, type PlanTier } from '@/lib/plans';

interface UpgradeGateProps {
  requiredTier: Exclude<PlanTier, 'free'>;
  title: string;
  description: string;
  compact?: boolean;
}

export function UpgradeGate({
  requiredTier,
  title,
  description,
  compact = false,
}: UpgradeGateProps) {
  const plan = PLAN_LIMITS[requiredTier];

  return (
    <section
      className={`rounded-xl bg-stone-900 border border-amber-500/40 ${
        compact ? 'p-5' : 'p-8 max-w-2xl mx-auto my-8'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
            {plan.label} Plan · ${plan.priceMonthly}/mo
          </span>
          <h2 className="text-lg font-bold text-stone-100">{title}</h2>
          <p className="text-sm text-stone-400 max-w-lg">{description}</p>
        </div>

        <Link
          href="/settings?tab=billing"
          className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-sm font-semibold text-stone-950 transition shrink-0"
        >
          Upgrade to {plan.label}
        </Link>
      </div>
    </section>
  );
}