'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

interface JoinedBakeryResult {
  bakery_id: string;
  bakery_name: string;
  role: string;
}

export default function JoinBakeryPage() {
  const supabase = useMemo(() => createClient(), []);

  const [inviteCode, setInviteCode] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [joined, setJoined] = useState<JoinedBakeryResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const codeParam = params.get('code');
      if (codeParam) {
        setInviteCode(codeParam.trim().toUpperCase());
      }
    } catch {
      // Ignore URL parsing errors
    }

    let active = true;
    async function checkUser() {
      setCheckingAuth(true);
      try {
        const { data } = await supabase.auth.getUser();
        if (!active) return;
        const email = data.user?.email ?? null;
        setUserEmail(email);
        if (email) {
          setDisplayName((prev) => prev || email.split('@')[0]);
        }
      } finally {
        if (active) setCheckingAuth(false);
      }
    }

    checkUser();
    return () => {
      active = false;
    };
  }, [supabase]);

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = inviteCode.trim().toUpperCase();
    if (!cleanedCode) {
      setError('Enter your invite code to continue.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'accept_bakery_invite',
        {
          p_code: cleanedCode,
          p_display_name: displayName.trim() || null,
        }
      );

      if (rpcErr) {
        throw new Error(rpcErr.message);
      }

      const result = data as JoinedBakeryResult | null;
      if (!result?.bakery_id) {
        throw new Error('Could not confirm bakery membership.');
      }

      setJoined(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to accept invite. Check your code and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8 flex items-center justify-center">
      <div className="w-full max-w-md bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-5 shadow-xl">
        <div className="space-y-1 text-center">
          <div className="text-xs uppercase tracking-widest font-bold text-amber-400">
            FlourBench Team Invite
          </div>
          <h1 className="text-2xl font-bold text-stone-100">
            Join Your Bakery
          </h1>
          <p className="text-xs text-stone-400">
            Enter the invite code from your bakery owner or manager to connect to your shared bench workspace.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-xs">
            {error}
          </div>
        )}

        {checkingAuth ? (
          <div className="p-4 text-center text-sm text-stone-400">
            Checking your account...
          </div>
        ) : joined ? (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-800 space-y-1">
              <div className="text-sm font-semibold text-emerald-300">
                Welcome to {joined.bakery_name}!
              </div>
              <div className="text-xs text-stone-300">
                Your account is now connected as{' '}
                <span className="font-mono uppercase text-amber-300">
                  {joined.role.replace('_', ' ')}
                </span>
                .
              </div>
            </div>

            <Link
              href="/planner"
              className="block w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-sm font-semibold text-stone-950 transition"
            >
              Open Bake Day Planner
            </Link>
          </div>
        ) : !userEmail ? (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-xl bg-stone-950 border border-stone-800 text-xs text-stone-300 space-y-2">
              <p>
                Sign in or create a free FlourBench account first, then return to this link to join your bakery.
              </p>
              {inviteCode && (
                <p className="font-mono text-amber-300 text-sm">
                  Invite Code: {inviteCode}
                </p>
              )}
            </div>
            <Link
              href="/login"
              className="block w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-sm font-semibold text-stone-950 transition"
            >
              Go to Sign In / Sign Up
            </Link>
          </div>
        ) : (
          <form onSubmit={handleAcceptInvite} className="space-y-4">
            <div className="text-xs text-stone-400 bg-stone-950 border border-stone-800 rounded-lg px-3 py-2">
              Signed in as{' '}
              <span className="text-stone-200 font-medium">{userEmail}</span>
            </div>

            <div>
              <label className="block text-xs text-stone-400 mb-1">
                Invite Code
              </label>
              <input
                type="text"
                placeholder="e.g., BKR-7X9K"
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value.toUpperCase());
                  setError(null);
                }}
                className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2.5 text-base font-mono tracking-widest text-center text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-stone-400 mb-1">
                Your Name (shown on Shift Notes)
              </label>
              <input
                type="text"
                placeholder="e.g., Maria"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !inviteCode.trim()}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 transition cursor-pointer"
            >
              {submitting ? 'Joining Bakery...' : 'Accept Invite & Join'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}