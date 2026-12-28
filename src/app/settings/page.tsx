'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  getEffectiveTier,
  getPlanLimits,
  hasFeatureAccess,
} from '@/lib/plans';
import { UpgradeGate } from '@/components/UpgradeGate';

type ActiveTab = 'profile' | 'pin' | 'team' | 'billing';
type AppLang = 'en' | 'es';
type TempUnit = 'F' | 'C';
type UnitSystem = 'metric' | 'imperial' | 'dual';
type MemberRole = 'owner' | 'manager' | 'bench_kiosk';
type PlanKey = 'cottage' | 'retail' | 'wholesale';

interface BakeryProfile {
  id: string;
  name: string;
  businessAddress: string;
  showCottageDisclaimer: boolean;
  cottageFoodDisclaimer: string;
  defaultLanguage: AppLang;
  defaultTempUnit: TempUnit;
  defaultUnitSystem: UnitSystem;
  subscriptionTier: string;
  subscriptionStatus: string;
  stripeCustomerId: string | null;
  currentPeriodEnd: string | null;
}

interface TeamMember {
  id: string;
  userId: string;
  displayName: string;
  role: MemberRole;
  kioskDeviceLabel: string;
}

interface BakeryInvite {
  id: string;
  code: string;
  role: MemberRole;
  label: string;
  expiresAt: string;
  usedAt: string | null;
}

const PLAN_OPTIONS: {
  key: PlanKey;
  name: string;
  price: string;
  tagline: string;
  features: string[];
  popular?: boolean;
}[] = [
  {
    key: 'cottage',
    name: 'Cottage',
    price: '$19',
    tagline: 'For home & cottage-law bakers',
    features: [
      'Unlimited formulas & sub-recipes',
      'Custom dough process stages & timers',
      'Print-ready FDA & cottage food labels',
      'Full recipe costing & margin calculator',
    ],
  },
  {
    key: 'retail',
    name: 'Retail',
    price: '$49',
    tagline: 'For brick-and-mortar retail bakeries',
    popular: true,
    features: [
      'Everything in Cottage',
      'Production planner & live bowl sync',
      'Manager PIN lock & EN/ES support',
      'Up to 3 team & bench kiosk seats',
    ],
  },
  {
    key: 'wholesale',
    name: 'Wholesale',
    price: '$99',
    tagline: 'For multi-station & wholesale shops',
    features: [
      'Everything in Retail',
      'Unlimited team & bench kiosk seats',
      'Founding rate locked in + upcoming v2 ops',
      'Priority onboarding & support',
    ],
  },
];

function normalizeLang(val: string | null | undefined): AppLang {
  return val === 'es' ? 'es' : 'en';
}

function normalizeTempUnit(val: string | null | undefined): TempUnit {
  return val === 'C' ? 'C' : 'F';
}

function normalizeUnitSystem(val: string | null | undefined): UnitSystem {
  if (val === 'imperial' || val === 'dual') return val;
  return 'metric';
}

function normalizeRole(val: string | null | undefined): MemberRole {
  if (val === 'manager' || val === 'bench_kiosk') return val;
  return 'owner';
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `BKR-${suffix}`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

async function hashPin(pin: string, bakeryId: string): Promise<string> {
  const data = new TextEncoder().encode(`${bakeryId}:${pin}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('profile');

  // Profile state
  const [profile, setProfile] = useState<BakeryProfile | null>(null);

  // Manager PIN state
  const [hasPinSet, setHasPinSet] = useState<boolean>(false);
  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');

  // Team & Invites state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<BakeryInvite[]>([]);
  const [inviteRole, setInviteRole] = useState<MemberRole>('bench_kiosk');
  const [inviteLabel, setInviteLabel] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Billing action state
  const [billingLoadingPlan, setBillingLoadingPlan] = useState<string | null>(
    null
  );

  // UI state
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Read ?tab=... and ?billing=success | ?billing=canceled from URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const billingParam = params.get('billing');

    if (
      tabParam === 'profile' ||
      tabParam === 'pin' ||
      tabParam === 'team' ||
      tabParam === 'billing'
    ) {
      setActiveTab(tabParam);
    }

    if (billingParam === 'success') {
      setActiveTab('billing');
      setStatusMsg(
        'Subscription updated! Your FlourBench plan is now active.'
      );
    } else if (billingParam === 'canceled') {
      setActiveTab('billing');
      setError('Checkout was canceled. No charges were made.');
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadAll() {
      setLoading(true);
      setError(null);

      try {
        const [{ data: userData }, { data: resolvedBakeryId, error: bakeryErr }] =
          await Promise.all([
            supabase.auth.getUser(),
            supabase.rpc('ensure_user_bakery', { default_name: 'My Bakery' }),
          ]);

        if (!active) return;
        setCurrentUserId(userData.user?.id ?? null);

        if (bakeryErr || !resolvedBakeryId) {
          throw new Error(
            bakeryErr?.message ||
              'Could not load your bakery workspace. Please sign in at /login.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        const [bakeryRes, finRes, membersRes, invitesRes] = await Promise.all([
          supabase
            .from('bakeries')
            .select(
              'id, name, business_address, show_cottage_disclaimer, cottage_food_disclaimer, default_language, default_temp_unit, default_unit_system, subscription_tier, subscription_status, stripe_customer_id, current_period_end'
            )
            .eq('id', activeBakeryId)
            .single(),
          supabase
            .from('bakery_financial_settings')
            .select('manager_pin_hash')
            .eq('bakery_id', activeBakeryId)
            .maybeSingle(),
          supabase
            .from('bakery_members')
            .select('id, user_id, display_name, role, kiosk_device_label')
            .eq('bakery_id', activeBakeryId)
            .order('created_at', { ascending: true }),
          supabase
            .from('bakery_invites')
            .select('id, code, role, label, expires_at, used_at')
            .eq('bakery_id', activeBakeryId)
            .is('used_at', null)
            .order('created_at', { ascending: false }),
        ]);

        if (!active) return;

        const firstErr = bakeryRes.error || finRes.error || membersRes.error;
        if (firstErr) throw new Error(firstErr.message);

        if (bakeryRes.data) {
          setProfile({
            id: bakeryRes.data.id,
            name: bakeryRes.data.name ?? 'My Bakery',
            businessAddress: bakeryRes.data.business_address ?? '',
            showCottageDisclaimer: Boolean(
              bakeryRes.data.show_cottage_disclaimer
            ),
            cottageFoodDisclaimer:
              bakeryRes.data.cottage_food_disclaimer ??
              'Made in a home kitchen that is not subject to routine government food safety inspection.',
            defaultLanguage: normalizeLang(bakeryRes.data.default_language),
            defaultTempUnit: normalizeTempUnit(
              bakeryRes.data.default_temp_unit
            ),
            defaultUnitSystem: normalizeUnitSystem(
              bakeryRes.data.default_unit_system
            ),
            subscriptionTier: bakeryRes.data.subscription_tier ?? 'free',
            subscriptionStatus: bakeryRes.data.subscription_status ?? 'inactive',
            stripeCustomerId: bakeryRes.data.stripe_customer_id ?? null,
            currentPeriodEnd: bakeryRes.data.current_period_end ?? null,
          });
        }

        setHasPinSet(Boolean(finRes.data?.manager_pin_hash));

        setMembers(
          (membersRes.data ?? []).map((m) => ({
            id: m.id,
            userId: m.user_id,
            displayName: m.display_name ?? '',
            role: normalizeRole(m.role),
            kioskDeviceLabel: m.kiosk_device_label ?? '',
          }))
        );

        if (!invitesRes.error && invitesRes.data) {
          setInvites(
            invitesRes.data.map((inv) => ({
              id: inv.id,
              code: inv.code,
              role: normalizeRole(inv.role),
              label: inv.label ?? '',
              expiresAt: inv.expires_at ?? '',
              usedAt: inv.used_at ?? null,
            }))
          );
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load settings.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAll();
    return () => {
      active = false;
    };
  }, [supabase]);

  // Plan & feature gating calculations
  const effectiveTier = getEffectiveTier(
    profile?.subscriptionTier,
    profile?.subscriptionStatus
  );
  const planLimits = getPlanLimits(effectiveTier);
  const canUsePin = hasFeatureAccess(effectiveTier, 'manager_pin');
  const canInviteTeam = hasFeatureAccess(effectiveTier, 'team_invites');
  const canUseSpanish = hasFeatureAccess(effectiveTier, 'spanish_ui');

  const usedSeats = members.length + invites.length;
  const hasFiniteSeatCap = Number.isFinite(planLimits.maxTeamSeats);
  const atSeatLimit = hasFiniteSeatCap && usedSeats >= planLimits.maxTeamSeats;

  const isActivePaidPlan = effectiveTier !== 'free';

  const handleSaveProfile = async () => {
    if (!bakeryId || !profile) return;
    if (!profile.name.trim()) {
      setError('Bakery name cannot be empty.');
      return;
    }

    const safeLang: AppLang =
      profile.defaultLanguage === 'es' && !canUseSpanish
        ? 'en'
        : profile.defaultLanguage;

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: updErr } = await supabase
        .from('bakeries')
        .update({
          name: profile.name.trim(),
          business_address: profile.businessAddress.trim() || null,
          show_cottage_disclaimer: profile.showCottageDisclaimer,
          cottage_food_disclaimer:
            profile.cottageFoodDisclaimer.trim() || null,
          default_language: safeLang,
          default_temp_unit: profile.defaultTempUnit,
          default_unit_system: profile.defaultUnitSystem,
          updated_at: new Date().toISOString(),
        })
        .eq('id', bakeryId);

      if (updErr) throw new Error(updErr.message);
      setStatusMsg('Bakery profile & defaults saved.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save bakery profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSavePin = async () => {
    if (!bakeryId) return;
    if (!canUsePin) {
      setError('Manager PIN requires the Retail or Wholesale plan.');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setError('Manager PIN must be exactly 4 digits (0–9).');
      return;
    }
    if (newPin !== confirmPin) {
      setError('PIN entries do not match.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const hashed = await hashPin(newPin, bakeryId);
      const nowIso = new Date().toISOString();

      const { error: upsertErr } = await supabase
        .from('bakery_financial_settings')
        .upsert(
          {
            bakery_id: bakeryId,
            manager_pin_hash: hashed,
            updated_at: nowIso,
          },
          { onConflict: 'bakery_id' }
        );

      if (upsertErr) throw new Error(upsertErr.message);

      setHasPinSet(true);
      setNewPin('');
      setConfirmPin('');
      setStatusMsg('4-digit Manager PIN saved.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save Manager PIN.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePin = async () => {
    if (!bakeryId) return;
    if (
      !window.confirm(
        'Remove the Manager PIN? Costing & Margins will be unlocked on shared devices.'
      )
    ) {
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: updErr } = await supabase
        .from('bakery_financial_settings')
        .update({
          manager_pin_hash: null,
          updated_at: new Date().toISOString(),
        })
        .eq('bakery_id', bakeryId);

      if (updErr) throw new Error(updErr.message);

      setHasPinSet(false);
      setStatusMsg('Manager PIN removed.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to remove Manager PIN.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMember = async (member: TeamMember) => {
    if (!bakeryId) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: updErr } = await supabase
        .from('bakery_members')
        .update({
          display_name: member.displayName.trim() || null,
          role: member.role,
          kiosk_device_label: member.kioskDeviceLabel.trim() || null,
        })
        .eq('id', member.id)
        .eq('bakery_id', bakeryId);

      if (updErr) throw new Error(updErr.message);
      setStatusMsg(`Updated ${member.displayName || 'team member'}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update team member.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!bakeryId) return;
    if (!canInviteTeam) {
      setError('Team & bench kiosk invites require the Retail or Wholesale plan.');
      return;
    }
    if (atSeatLimit) {
      setError(
        `Your ${planLimits.label} plan includes up to ${planLimits.maxTeamSeats} seats (including pending invites). Upgrade to Wholesale for unlimited seats.`
      );
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const code = generateInviteCode();
      const { data: inserted, error: insErr } = await supabase
        .from('bakery_invites')
        .insert({
          bakery_id: bakeryId,
          code,
          role: inviteRole,
          label: inviteLabel.trim() || null,
          created_by: currentUserId,
        })
        .select('id, code, role, label, expires_at, used_at')
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || 'Failed to create invite link.');
      }

      const created: BakeryInvite = {
        id: inserted.id,
        code: inserted.code,
        role: normalizeRole(inserted.role),
        label: inserted.label ?? '',
        expiresAt: inserted.expires_at ?? '',
        usedAt: inserted.used_at ?? null,
      };

      setInvites((prev) => [created, ...prev]);
      setInviteLabel('');
      setStatusMsg(
        `Invite ${created.code} created! Copy the link below to share.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create invite.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInviteLink = async (code: string) => {
    try {
      const url = `${window.location.origin}/join?code=${encodeURIComponent(
        code
      )}`;
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      setError('Could not copy to clipboard. Share the code manually.');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!bakeryId) return;
    setError(null);

    const { error: delErr } = await supabase
      .from('bakery_invites')
      .delete()
      .eq('id', inviteId)
      .eq('bakery_id', bakeryId);

    if (delErr) {
      setError(delErr.message);
      return;
    }

    setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    setStatusMsg('Invite revoked.');
  };

  const handleStartCheckout = async (plan: PlanKey) => {
    setBillingLoadingPlan(plan);
    setError(null);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start Stripe Checkout.');
      }
      window.location.href = data.url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to start checkout.'
      );
      setBillingLoadingPlan(null);
    }
  };

  const handleOpenBillingPortal = async () => {
    setBillingLoadingPlan('portal');
    setError(null);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not open billing portal.');
      }
      window.location.href = data.url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to open billing portal.'
      );
      setBillingLoadingPlan(null);
    }
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              FlourBench · Bakery Settings
            </h1>
            <p className="text-sm text-stone-400">
              Manage bakery identity, label defaults, Manager PIN security, team invites, and billing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Bakery Profile
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('pin');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'pin'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Manager PIN {hasPinSet ? '🔒' : !canUsePin ? '· Retail' : ''}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('team');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'team'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Team &amp; Invites ({members.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('billing');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'billing'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Billing &amp; Plan
            </button>
          </div>
        </header>

        {error && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm">
            {error}
          </div>
        )}

        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm">
            {statusMsg}
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
            Loading bakery settings...
          </div>
        ) : activeTab === 'profile' && profile ? (
          /* TAB 1: BAKERY PROFILE & DEFAULTS */
          <section className="bg-stone-900 border border-stone-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-stone-100">
                  Bakery Identity &amp; Shop Defaults
                </h2>
                <p className="text-xs text-stone-400">
                  Plan:{' '}
                  <span className="uppercase font-semibold text-amber-300">
                    {profile.subscriptionTier}
                  </span>{' '}
                  ({profile.subscriptionStatus})
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Bakery Name
                </label>
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) =>
                    setProfile({ ...profile, name: e.target.value })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Business Address (Printed on FDA Labels)
                </label>
                <input
                  type="text"
                  placeholder="123 Main St, Mohegan Lake, NY 10547"
                  value={profile.businessAddress}
                  onChange={(e) =>
                    setProfile({ ...profile, businessAddress: e.target.value })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Default Language
                </label>
                <select
                  value={canUseSpanish ? profile.defaultLanguage : 'en'}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      defaultLanguage: normalizeLang(e.target.value),
                    })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                >
                  <option value="en">English (EN)</option>
                  <option value="es" disabled={!canUseSpanish}>
                    Spanish (ES){!canUseSpanish ? ' — Retail+' : ''}
                  </option>
                </select>
                {!canUseSpanish && (
                  <p className="mt-1 text-[11px] text-stone-500">
                    Bilingual EN/ES bench mode unlocks on the Retail plan.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Default Temperature Unit
                </label>
                <select
                  value={profile.defaultTempUnit}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      defaultTempUnit: normalizeTempUnit(e.target.value),
                    })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                >
                  <option value="F">Fahrenheit (°F)</option>
                  <option value="C">Celsius (°C)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Default Weight System
                </label>
                <select
                  value={profile.defaultUnitSystem}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      defaultUnitSystem: normalizeUnitSystem(e.target.value),
                    })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                >
                  <option value="metric">Metric (g / kg)</option>
                  <option value="imperial">Imperial (oz / lb)</option>
                  <option value="dual">Dual (Metric + Imperial)</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-stone-800 space-y-3">
              <label className="flex items-center gap-2 text-sm text-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.showCottageDisclaimer}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      showCottageDisclaimer: e.target.checked,
                    })
                  }
                  className="accent-amber-500"
                />
                Include Cottage Food / Home Processor Disclaimer on FDA Labels
              </label>

              {profile.showCottageDisclaimer && (
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Disclaimer Text
                  </label>
                  <textarea
                    rows={3}
                    value={profile.cottageFoodDisclaimer}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        cottageFoodDisclaimer: e.target.value,
                      })
                    }
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-xs text-stone-100"
                  />
                </div>
              )}
            </div>
          </section>
        ) : activeTab === 'pin' ? (
          /* TAB 2: MANAGER PIN LOCK */
          !canUsePin ? (
            <div className="space-y-4">
              <UpgradeGate
                requiredTier="retail"
                title="Lock Wages & Margins with Manager PIN"
                description="Protect food costs, staff wages, and P&L numbers on shared kitchen tablets with a 4-digit Manager PIN. Included on the Retail plan."
              />
              {hasPinSet && (
                <div className="max-w-2xl mx-auto flex items-center justify-between rounded-xl bg-stone-900 border border-stone-800 p-4">
                  <p className="text-xs text-stone-400">
                    An existing Manager PIN is still active on this bakery. You can remove it anytime.
                  </p>
                  <button
                    type="button"
                    onClick={handleRemovePin}
                    disabled={saving}
                    className="px-3.5 py-2 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-800 text-xs font-medium text-red-200 cursor-pointer shrink-0"
                  >
                    Remove PIN
                  </button>
                </div>
              )}
            </div>
          ) : (
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-6 space-y-5 max-w-xl">
              <div className="flex items-center justify-between border-b border-stone-800 pb-3">
                <div>
                  <h2 className="text-lg font-semibold text-stone-100">
                    Manager PIN Lock
                  </h2>
                  <p className="text-xs text-stone-400">
                    Protects wages, margins, and daily P&amp;L on shared kitchen tablets.
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                    hasPinSet
                      ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                      : 'bg-stone-950 border-stone-700 text-stone-400'
                  }`}
                >
                  {hasPinSet ? 'PIN Active' : 'No PIN Set'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    {hasPinSet ? 'New 4-Digit PIN' : 'Set 4-Digit PIN'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={newPin}
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, '')
                        .slice(0, 4);
                      setNewPin(digits);
                    }}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-lg tracking-[0.5em] text-center font-mono text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Confirm 4-Digit PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={confirmPin}
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, '')
                        .slice(0, 4);
                      setConfirmPin(digits);
                    }}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-lg tracking-[0.5em] text-center font-mono text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {hasPinSet ? (
                  <button
                    type="button"
                    onClick={handleRemovePin}
                    disabled={saving}
                    className="px-3.5 py-2 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-800 text-xs font-medium text-red-200 cursor-pointer"
                  >
                    Remove PIN
                  </button>
                ) : (
                  <div />
                )}

                <button
                  type="button"
                  onClick={handleSavePin}
                  disabled={saving || newPin.length !== 4}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                >
                  {saving
                    ? 'Saving...'
                    : hasPinSet
                    ? 'Update PIN'
                    : 'Save Manager PIN'}
                </button>
              </div>
            </section>
          )
        ) : activeTab === 'billing' && profile ? (
          /* TAB 4: BILLING & SUBSCRIPTION */
          <div className="space-y-6">
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-stone-400 font-semibold">
                  Current Plan
                </div>
                <div className="mt-1 flex items-center gap-2.5">
                  <span className="text-2xl font-bold uppercase text-amber-400">
                    {profile.subscriptionTier}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                      isActivePaidPlan
                        ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                        : 'bg-stone-950 border-stone-700 text-stone-400'
                    }`}
                  >
                    {profile.subscriptionStatus}
                  </span>
                </div>
                {profile.currentPeriodEnd && isActivePaidPlan && (
                  <p className="mt-1 text-xs text-stone-400">
                    Renews on {formatShortDate(profile.currentPeriodEnd)}
                  </p>
                )}
              </div>

              {profile.stripeCustomerId && (
                <button
                  type="button"
                  onClick={handleOpenBillingPortal}
                  disabled={billingLoadingPlan !== null}
                  className="px-4 py-2.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 disabled:opacity-50 text-sm font-semibold text-stone-100 cursor-pointer"
                >
                  {billingLoadingPlan === 'portal'
                    ? 'Opening Portal...'
                    : 'Manage Billing & Invoices'}
                </button>
              )}
            </section>

            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {PLAN_OPTIONS.map((plan) => {
                const isCurrent =
                  profile.subscriptionTier === plan.key && isActivePaidPlan;
                const isBusy = billingLoadingPlan === plan.key;

                return (
                  <div
                    key={plan.key}
                    className={`rounded-xl border p-6 flex flex-col justify-between bg-stone-900 ${
                      isCurrent
                        ? 'border-emerald-500/70'
                        : plan.popular
                        ? 'border-amber-500/70'
                        : 'border-stone-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-bold text-stone-100">
                          {plan.name}
                        </h3>
                        {isCurrent ? (
                          <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700">
                            Current
                          </span>
                        ) : plan.popular ? (
                          <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            Popular
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-1 text-xs text-stone-400">
                        {plan.tagline}
                      </p>

                      <div className="mt-4 flex items-baseline gap-1">
                        <span className="text-3xl font-extrabold text-stone-100">
                          {plan.price}
                        </span>
                        <span className="text-xs text-stone-400">/ month</span>
                      </div>

                      <ul className="mt-5 space-y-2 text-xs text-stone-300">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <span className="text-amber-400 font-bold">✓</span>
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isCurrent || billingLoadingPlan !== null}
                      onClick={() => handleStartCheckout(plan.key)}
                      className={`mt-6 w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition cursor-pointer disabled:opacity-50 ${
                        isCurrent
                          ? 'bg-stone-800 text-stone-400 cursor-default'
                          : plan.popular
                          ? 'bg-amber-500 hover:bg-amber-400 text-stone-950'
                          : 'bg-stone-800 hover:bg-stone-700 text-stone-100 border border-stone-700'
                      }`}
                    >
                      {isCurrent
                        ? 'Active Plan'
                        : isBusy
                        ? 'Redirecting to Stripe...'
                        : isActivePaidPlan
                        ? `Switch to ${plan.name}`
                        : `Upgrade to ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </section>
          </div>
        ) : (
          /* TAB 3: TEAM MEMBERS & INVITES */
          <div className="space-y-6">
            {/* Invite Generator (Gated to Retail+, capped at 3 seats on Retail) */}
            {!canInviteTeam ? (
              <UpgradeGate
                requiredTier="retail"
                compact
                title="Invite Bakers & Shared Kitchen Kiosks"
                description="Generate 7-day join links for bakers, managers, and shaping-bench iPads. Retail includes up to 3 seats; Wholesale includes unlimited seats."
              />
            ) : (
              <section className="bg-stone-900 border border-amber-500/40 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-3">
                  <div>
                    <h2 className="text-lg font-semibold text-amber-400">
                      Invite Bakers &amp; Bench Kiosks
                    </h2>
                    <p className="text-xs text-stone-400">
                      Generate a 7-day invite link to text, email, or open directly on a shared kitchen tablet.
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                      atSeatLimit
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-stone-950 border-stone-700 text-stone-300'
                    }`}
                  >
                    {hasFiniteSeatCap
                      ? `Seats used: ${usedSeats} / ${planLimits.maxTeamSeats}`
                      : `Seats used: ${usedSeats} (Unlimited)`}
                  </span>
                </div>

                {atSeatLimit ? (
                  <UpgradeGate
                    requiredTier="wholesale"
                    compact
                    title="You’ve Reached Your 3-Seat Retail Limit"
                    description="Revoke an unused invite below or upgrade to Wholesale for unlimited bakers, managers, and bench kiosk tablets."
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <label className="block text-xs text-stone-400 mb-1">
                        Baker Name or Kiosk Label (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., AM Baker or Shaping Bench iPad"
                        value={inviteLabel}
                        onChange={(e) => setInviteLabel(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs text-stone-400 mb-1">
                        Assigned Role
                      </label>
                      <select
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(normalizeRole(e.target.value))
                        }
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                      >
                        <option value="bench_kiosk">Bench Kiosk / Baker</option>
                        <option value="manager">Manager</option>
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="button"
                        onClick={handleCreateInvite}
                        disabled={saving}
                        className="w-full py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                      >
                        {saving ? 'Creating...' : '+ Generate Link'}
                      </button>
                    </div>
                  </div>
                )}

                {invites.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <div className="text-xs uppercase tracking-wider text-stone-400 font-semibold">
                      Pending Invites ({invites.length})
                    </div>
                    <div className="divide-y divide-stone-800 border border-stone-800 rounded-lg bg-stone-950">
                      {invites.map((inv) => (
                        <div
                          key={inv.id}
                          className="p-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono text-sm font-bold text-amber-300">
                              {inv.code}
                            </span>
                            <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-stone-800 text-stone-300">
                              {inv.role.replace('_', ' ')}
                            </span>
                            {inv.label && (
                              <span className="text-xs text-stone-300">
                                {inv.label}
                              </span>
                            )}
                            <span className="text-xs text-stone-500">
                              · Expires {formatShortDate(inv.expiresAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopyInviteLink(inv.code)}
                              className="px-3 py-1 rounded bg-stone-800 hover:bg-stone-700 text-xs font-medium text-amber-300 cursor-pointer"
                            >
                              {copiedCode === inv.code
                                ? 'Copied Link!'
                                : 'Copy Join Link'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="px-2.5 py-1 rounded bg-stone-900 hover:bg-red-950 border border-stone-800 text-xs text-stone-400 hover:text-red-300 cursor-pointer"
                            >
                              Revoke
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Active Team Members */}
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-6 space-y-4">
              <div className="border-b border-stone-800 pb-3">
                <h2 className="text-lg font-semibold text-stone-100">
                  Active Team Members &amp; Bench Kiosks
                </h2>
                <p className="text-xs text-stone-400">
                  Set display names (used automatically on Shift Notes) and manage roles.
                </p>
              </div>

              {members.length === 0 ? (
                <p className="text-sm text-stone-400">
                  No team members found for this bakery yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {members.map((member) => {
                    const isMe = member.userId === currentUserId;
                    return (
                      <div
                        key={member.id}
                        className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-stone-950 border border-stone-800 rounded-lg p-3.5"
                      >
                        <div className="md:col-span-4">
                          <label className="block text-xs text-stone-400 mb-1">
                            Display Name {isMe ? '(You)' : ''}
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., Head Baker"
                            value={member.displayName}
                            onChange={(e) =>
                              setMembers((prev) =>
                                prev.map((m) =>
                                  m.id === member.id
                                    ? { ...m, displayName: e.target.value }
                                    : m
                                )
                              )
                            }
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          />
                        </div>

                        <div className="md:col-span-3">
                          <label className="block text-xs text-stone-400 mb-1">
                            Role
                          </label>
                          <select
                            value={member.role}
                            onChange={(e) =>
                              setMembers((prev) =>
                                prev.map((m) =>
                                  m.id === member.id
                                    ? {
                                        ...m,
                                        role: normalizeRole(e.target.value),
                                      }
                                    : m
                                )
                              )
                            }
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          >
                            <option value="owner">Owner</option>
                            <option value="manager">Manager</option>
                            <option value="bench_kiosk">Bench Kiosk</option>
                          </select>
                        </div>

                        <div className="md:col-span-3">
                          <label className="block text-xs text-stone-400 mb-1">
                            Kiosk Device Label (Opt.)
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., Shaping Bench iPad"
                            value={member.kioskDeviceLabel}
                            onChange={(e) =>
                              setMembers((prev) =>
                                prev.map((m) =>
                                  m.id === member.id
                                    ? { ...m, kioskDeviceLabel: e.target.value }
                                    : m
                                )
                              )
                            }
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          />
                        </div>

                        <div className="md:col-span-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleSaveMember(member)}
                            disabled={saving}
                            className="w-full px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-semibold text-stone-950 cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}