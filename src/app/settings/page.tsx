'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type ActiveTab = 'profile' | 'pin' | 'team';
type AppLang = 'en' | 'es';
type TempUnit = 'F' | 'C';
type UnitSystem = 'metric' | 'imperial' | 'dual';
type MemberRole = 'owner' | 'manager' | 'bench_kiosk';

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
}

interface TeamMember {
  id: string;
  userId: string;
  displayName: string;
  role: MemberRole;
  kioskDeviceLabel: string;
}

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

  // Team state
  const [members, setMembers] = useState<TeamMember[]>([]);

  // UI state
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

        const [bakeryRes, finRes, membersRes] = await Promise.all([
          supabase
            .from('bakeries')
            .select(
              'id, name, business_address, show_cottage_disclaimer, cottage_food_disclaimer, default_language, default_temp_unit, default_unit_system, subscription_tier, subscription_status'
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
            subscriptionStatus: bakeryRes.data.subscription_status ?? 'active',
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

  const handleSaveProfile = async () => {
    if (!bakeryId || !profile) return;
    if (!profile.name.trim()) {
      setError('Bakery name cannot be empty.');
      return;
    }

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
          default_language: profile.defaultLanguage,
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

      const { data: existing, error: checkErr } = await supabase
        .from('bakery_financial_settings')
        .select('bakery_id')
        .eq('bakery_id', bakeryId)
        .maybeSingle();

      if (checkErr) throw new Error(checkErr.message);

      if (existing) {
        const { error: updErr } = await supabase
          .from('bakery_financial_settings')
          .update({
            manager_pin_hash: hashed,
            updated_at: nowIso,
          })
          .eq('bakery_id', bakeryId);
        if (updErr) throw new Error(updErr.message);
      } else {
        const { error: insErr } = await supabase
          .from('bakery_financial_settings')
          .insert({
            bakery_id: bakeryId,
            manager_pin_hash: hashed,
            updated_at: nowIso,
          });
        if (insErr) throw new Error(insErr.message);
      }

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

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              BenchOS · Bakery Settings
            </h1>
            <p className="text-sm text-stone-400">
              Manage bakery identity, label defaults, Manager PIN security, and bench team roles.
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
              Manager PIN {hasPinSet ? '🔒' : ''}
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
              Team ({members.length})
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
                  Plan: <span className="uppercase font-semibold text-amber-300">{profile.subscriptionTier}</span> ({profile.subscriptionStatus})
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
                  value={profile.defaultLanguage}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      defaultLanguage: normalizeLang(e.target.value),
                    })
                  }
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                >
                  <option value="en">English (EN)</option>
                  <option value="es">Spanish (ES)</option>
                </select>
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
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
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
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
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
        ) : (
          /* TAB 3: TEAM & KIOSK DEVICES */
          <section className="bg-stone-900 border border-stone-800 rounded-xl p-6 space-y-4">
            <div className="border-b border-stone-800 pb-3">
              <h2 className="text-lg font-semibold text-stone-100">
                Team Members &amp; Bench Kiosks
              </h2>
              <p className="text-xs text-stone-400">
                Set display names (used automatically on Shift Notes) and assign roles.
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
                                  ? { ...m, role: normalizeRole(e.target.value) }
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
        )}
      </div>
    </main>
  );
}