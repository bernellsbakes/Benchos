'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { Lock, X } from 'lucide-react';
import { PLAN_LIMITS, type PlanTier } from '@/lib/plans';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  requiredTier: Exclude<PlanTier, 'free'>;
  title: string;
  description: string;
}

export function UpgradeModal({
  isOpen,
  onClose,
  requiredTier,
  title,
  description,
}: UpgradeModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const plan = PLAN_LIMITS[requiredTier];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-stone-700 bg-stone-900 p-6 text-stone-100 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <Lock className="h-3.5 w-3.5" />
            {plan.label} Plan · ${plan.priceMonthly}/mo
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-bold text-stone-100">{title}</h2>
          <p className="text-sm leading-relaxed text-stone-400">
            {description}
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-800 px-4 py-2 text-sm font-medium text-stone-200 hover:bg-stone-700 transition cursor-pointer"
          >
            Not Now
          </button>
          <Link
            href="/settings"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400 transition"
          >
            Upgrade to {plan.label}
          </Link>
        </div>
      </div>
    </div>
  );
}