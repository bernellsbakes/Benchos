'use client';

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
];

export function TopNav() {
  const pathname = usePathname() ?? '';

  // Keep the public landing page and auth/invite flows free of the internal app bar
  if (
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/join')
  ) {
    return null;
  }

  return (
    <nav className="sticky top-0 z-30 border-b border-stone-800 bg-stone-950/95 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 text-stone-100 hover:opacity-90"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-500 text-xs font-extrabold text-stone-950">
            B
          </span>
          <span className="text-sm font-bold tracking-tight">BenchOS</span>
        </Link>

        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:justify-end">
          {NAV_ITEMS.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-300 hover:bg-stone-800 hover:text-stone-100'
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

export default TopNav;