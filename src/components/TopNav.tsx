'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/bench', label: 'Formula Bench' },
  { href: '/planner', label: 'Planner' },
  { href: '/sub-recipes', label: 'Sub-Recipes' },
  { href: '/costing', label: 'Costing' },
  { href: '/labels', label: 'Labels' },
  { href: '/operations', label: 'Operations' },
  { href: '/settings', label: 'Settings' },
] as const;

const HIDDEN_ROUTES = ['/', '/login', '/join', '/terms', '/privacy'];

export default function TopNav() {
  const pathname = usePathname();

  if (
    !pathname ||
    HIDDEN_ROUTES.some(
      (route) => pathname === route || pathname.startsWith(`${route}/`)
    )
  ) {
    return null;
  }

  return (
    <header className="print:hidden sticky top-0 z-40 w-full border-b border-stone-800 bg-stone-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 md:px-8">
        <Link
          href="/bench"
          className="flex items-center gap-2.5 shrink-0 group"
        >
          <img
            src="/icon.svg"
            alt="FlourBench"
            className="h-8 w-8 rounded-lg shrink-0"
          />
          <span className="text-base font-bold tracking-tight text-stone-100 group-hover:text-amber-400 transition">
            FlourBench
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${
                  isActive
                    ? 'bg-amber-500 font-semibold text-stone-950'
                    : 'font-medium text-stone-300 hover:bg-stone-800/80 hover:text-stone-100'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}