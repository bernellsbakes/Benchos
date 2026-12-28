import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import TopNav from '@/components/TopNav';
import { DoughTimerProvider } from '@/components/DoughTimerProvider';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'FlourBench — Artisan Bakery Operating System',
  description:
    "Artisan baker's math, DDT & ice-water calculations, custom dough timers, bake day planning, costing, and FDA Big 9 allergen labels.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-stone-950 text-stone-100`}
      >
        <DoughTimerProvider>
          <TopNav />
          {children}
        </DoughTimerProvider>
      </body>
    </html>
  );
}