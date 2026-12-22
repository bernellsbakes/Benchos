'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/', label: 'Formula Bench' },
  { href: '/planner', label: 'Bake Day Planner' },
  { href: '/sub-recipes', label: 'Sub-Recipes' },
  { href: '/costing', label: 'Costing & Margins' },
  { href: '/labels', label: 'Labels & Bench' },
  { href: '/operations', label: 'Operations' },
  { href: '/settings', label: 'Settings' },
];

export default function TopNav() {
  const pathname = usePathname();

  if (pathname === '/login') {
    return null;
  }

  return (
    <nav className="print:hidden sticky top-0 z-50 border-b border-stone-800 bg-stone-950/95 backdrop-blur">
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-2.5 min-h-14 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="text-base font-bold tracking-tight text-amber-400"
        >
          BenchOS
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition ${
                  isActive
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}