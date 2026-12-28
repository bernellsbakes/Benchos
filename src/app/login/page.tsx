'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Lock, Mail, Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/bench';
  }
  return raw;
}

function LoginForm() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get('next'));

  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Enter both your email address and password.');
      setLoading(false);
      return;
    }

    try {
      if (mode === 'login') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInErr) throw signInErr;

        router.push(nextPath);
        router.refresh();
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${nextPath}`,
          },
        });
        if (signUpErr) throw signUpErr;

        if (data.session) {
          router.push(nextPath);
          router.refresh();
        } else {
          setNotice(
            'Account created! Check your email for the confirmation link, then log in.'
          );
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Authentication failed. Try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-sm space-y-6">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Calculator
          </Link>
        </div>

        <div className="flex items-center gap-3.5">
          <img
            src="/icon.svg"
            alt="FlourBench"
            className="h-11 w-11 rounded-xl shrink-0"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-stone-900">
              {mode === 'signup'
                ? 'Create your FlourBench account'
                : 'Log in to FlourBench'}
            </h1>
            <p className="text-xs text-stone-500 mt-0.5">
              Save formulas, sync bench iPads, and print FDA labels.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                placeholder="baker@yourbakery.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 pl-9 pr-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                id="password"
                type="password"
                autoComplete={
                  mode === 'signup' ? 'new-password' : 'current-password'
                }
                required
                minLength={6}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 pl-9 pr-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 px-4 py-3 text-sm font-bold text-stone-950 transition cursor-pointer"
          >
            {mode === 'signup' && <Sparkles className="h-4 w-4" />}
            {loading
              ? mode === 'signup'
                ? 'Creating account...'
                : 'Logging in...'
              : mode === 'signup'
              ? 'Create Free Account'
              : 'Log In'}
          </button>
        </form>

        <div className="text-center text-xs text-stone-500">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setNotice(null);
                }}
                className="font-semibold text-amber-600 hover:text-amber-500 cursor-pointer"
              >
                Log in
              </button>
            </>
          ) : (
            <>
              New to FlourBench?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setNotice(null);
                }}
                className="font-semibold text-amber-600 hover:text-amber-500 cursor-pointer"
              >
                Create Free Account
              </button>
            </>
          )}
        </div>

        <div className="border-t border-stone-100 pt-4 text-center text-xs text-stone-400 space-x-3">
          <Link href="/terms" className="hover:text-stone-600 underline">
            Terms of Service
          </Link>
          <span>·</span>
          <Link href="/privacy" className="hover:text-stone-600 underline">
            Privacy Policy
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-stone-50 flex items-center justify-center p-4 text-sm text-stone-500">
          Loading...
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}