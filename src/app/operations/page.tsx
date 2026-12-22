'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type ActiveTab = 'shift_notes' | 'equipment';
type EquipmentType = 'mixer' | 'oven' | 'rack';
type NotePriority = 'info' | 'warning' | 'urgent';

const RESOLVED_PAGE_SIZE = 30;

interface EquipmentProfile {
  id: string;
  name: string;
  equipmentType: EquipmentType;
  maxBowlCapacityKg: number | null;
  minFillWarningPct: number | null;
  defaultFrictionFactorF: number | null;
  deckCount: number | null;
  unitsPerDeck: number | null;
  bakeCycleMins: number | null;
  pansPerRack: number | null;
  createdAt: string;
}

interface ShiftNote {
  id: string;
  authorId: string | null;
  authorName: string;
  message: string;
  priority: NotePriority;
  pinned: boolean;
  resolved: boolean;
  createdAt: string;
}

function normalizeEquipmentType(val: string | null | undefined): EquipmentType {
  if (val === 'oven' || val === 'rack') return val;
  return 'mixer';
}

function normalizePriority(val: string | null | undefined): NotePriority {
  if (val === 'warning' || val === 'urgent') return val;
  return 'info';
}

function formatEquipmentTypeLabel(type: EquipmentType): string {
  if (type === 'oven') return 'Deck / Convection Oven';
  if (type === 'rack') return 'Speed Rack';
  return 'Spiral / Planetary Mixer';
}

function priorityBadgeClass(priority: NotePriority): string {
  if (priority === 'urgent') {
    return 'bg-red-950/80 border-red-700 text-red-200';
  }
  if (priority === 'warning') {
    return 'bg-amber-950/80 border-amber-700 text-amber-200';
  }
  return 'bg-sky-950/70 border-sky-800 text-sky-200';
}

function formatTimestamp(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function mapNoteRow(row: {
  id: string;
  author_id?: string | null;
  author_name?: string | null;
  message?: string | null;
  priority?: string | null;
  pinned?: boolean | null;
  resolved?: boolean | null;
  created_at?: string | null;
}): ShiftNote {
  return {
    id: row.id,
    authorId: row.author_id ?? null,
    authorName: row.author_name || 'Baker',
    message: row.message || '',
    priority: normalizePriority(row.priority),
    pinned: Boolean(row.pinned),
    resolved: Boolean(row.resolved),
    createdAt: row.created_at ?? '',
  };
}

function DecimalInput({
  value,
  onChange,
  placeholder = '0',
  min = 0,
  integerOnly = false,
  suffix,
}: {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  min?: number;
  integerOnly?: boolean;
  suffix?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused ? draft : value === 0 ? '' : String(value);

  return (
    <div className="relative">
      <input
        type="text"
        inputMode={integerOnly ? 'numeric' : 'decimal'}
        placeholder={placeholder}
        value={displayValue}
        onFocus={() => {
          setFocused(true);
          setDraft(value === 0 ? '' : String(value));
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = integerOnly ? parseInt(draft, 10) : parseFloat(draft);
          if (Number.isFinite(parsed)) {
            onChange(Math.max(min, parsed));
          } else {
            onChange(min);
          }
        }}
        onChange={(e) => {
          const raw = e.target.value;
          const pattern = integerOnly ? /^\d*$/ : /^\d*\.?\d*$/;
          if (raw === '' || pattern.test(raw)) {
            setDraft(raw);
            if (raw === '' || raw === '.') {
              onChange(min);
            } else {
              const parsed = integerOnly ? parseInt(raw, 10) : parseFloat(raw);
              if (Number.isFinite(parsed)) {
                onChange(Math.max(min, parsed));
              }
            }
          }
        }}
        className={`w-full rounded-md bg-stone-950 border border-stone-700 py-1.5 pl-2.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500 ${
          suffix ? 'pr-8' : 'pr-2.5'
        }`}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-500">
          {suffix}
        </span>
      )}
    </div>
  );
}

export default function OperationsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('shift_notes');

  // Data
  const [equipment, setEquipment] = useState<EquipmentProfile[]>([]);
  const [activeNotes, setActiveNotes] = useState<ShiftNote[]>([]);
  const [resolvedNotes, setResolvedNotes] = useState<ShiftNote[]>([]);
  const [resolvedLoaded, setResolvedLoaded] = useState<boolean>(false);
  const [hasMoreResolved, setHasMoreResolved] = useState<boolean>(false);
  const [loadingResolved, setLoadingResolved] = useState<boolean>(false);

  // Shift Note Composer State
  const [authorName, setAuthorName] = useState<string>('');
  const [noteMessage, setNoteMessage] = useState<string>('');
  const [notePriority, setNotePriority] = useState<NotePriority>('info');
  const [notePinned, setNotePinned] = useState<boolean>(false);
  const [showResolvedNotes, setShowResolvedNotes] = useState<boolean>(false);
  const [priorityFilter, setPriorityFilter] = useState<'all' | NotePriority>(
    'all'
  );

  // Equipment Editor State
  const [editingEquipId, setEditingEquipId] = useState<string | null>(null);
  const [equipName, setEquipName] = useState<string>('');
  const [equipType, setEquipType] = useState<EquipmentType>('mixer');
  const [maxBowlCapacityKg, setMaxBowlCapacityKg] = useState<number>(50);
  const [minFillWarningPct, setMinFillWarningPct] = useState<number>(15);
  const [defaultFrictionFactorF, setDefaultFrictionFactorF] =
    useState<number>(24);
  const [deckCount, setDeckCount] = useState<number>(3);
  const [unitsPerDeck, setUnitsPerDeck] = useState<number>(12);
  const [bakeCycleMins, setBakeCycleMins] = useState<number>(35);
  const [pansPerRack, setPansPerRack] = useState<number>(20);

  // UI Status
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEquipIntoEditor = (item: EquipmentProfile) => {
    setEditingEquipId(item.id);
    setEquipName(item.name);
    setEquipType(item.equipmentType);
    setMaxBowlCapacityKg(item.maxBowlCapacityKg ?? 50);
    setMinFillWarningPct(item.minFillWarningPct ?? 15);
    setDefaultFrictionFactorF(item.defaultFrictionFactorF ?? 24);
    setDeckCount(item.deckCount ?? 3);
    setUnitsPerDeck(item.unitsPerDeck ?? 12);
    setBakeCycleMins(item.bakeCycleMins ?? 35);
    setPansPerRack(item.pansPerRack ?? 20);
    setStatusMsg(null);
    setError(null);
  };

  const resetNewEquipment = (type: EquipmentType = 'mixer') => {
    setEditingEquipId(null);
    setEquipName('');
    setEquipType(type);
    setMaxBowlCapacityKg(50);
    setMinFillWarningPct(15);
    setDefaultFrictionFactorF(24);
    setDeckCount(3);
    setUnitsPerDeck(12);
    setBakeCycleMins(35);
    setPansPerRack(20);
    setStatusMsg(null);
    setError(null);
  };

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

        const currentUser = userData.user;
        setUserId(currentUser?.id ?? null);

        if (bakeryErr || !resolvedBakeryId) {
          throw new Error(
            bakeryErr?.message ||
              'Could not load your bakery workspace. Please sign in at /login.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        const [equipRes, activeNotesRes, memberRes] = await Promise.all([
          supabase
            .from('equipment_profiles')
            .select(
              'id, name, equipment_type, max_bowl_capacity_kg, min_fill_warning_pct, default_friction_factor_f, deck_count, units_per_deck, bake_cycle_mins, pans_per_rack, created_at'
            )
            .eq('bakery_id', activeBakeryId)
            .order('equipment_type', { ascending: true })
            .order('name', { ascending: true }),
          supabase
            .from('shift_notes')
            .select(
              'id, author_id, author_name, message, priority, pinned, resolved, created_at'
            )
            .eq('bakery_id', activeBakeryId)
            .eq('resolved', false)
            .order('pinned', { ascending: false })
            .order('created_at', { ascending: false }),
          currentUser?.id
            ? supabase
                .from('bakery_members')
                .select('display_name')
                .eq('bakery_id', activeBakeryId)
                .eq('user_id', currentUser.id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (!active) return;

        const firstErr = equipRes.error || activeNotesRes.error;
        if (firstErr) throw new Error(firstErr.message);

        const defaultName =
          memberRes.data?.display_name?.trim() ||
          currentUser?.email?.split('@')[0] ||
          'Head Baker';
        setAuthorName(defaultName);

        const loadedEquip: EquipmentProfile[] = (equipRes.data ?? []).map(
          (row) => ({
            id: row.id,
            name: row.name,
            equipmentType: normalizeEquipmentType(row.equipment_type),
            maxBowlCapacityKg:
              row.max_bowl_capacity_kg != null
                ? Number(row.max_bowl_capacity_kg)
                : null,
            minFillWarningPct:
              row.min_fill_warning_pct != null
                ? Number(row.min_fill_warning_pct)
                : null,
            defaultFrictionFactorF:
              row.default_friction_factor_f != null
                ? Number(row.default_friction_factor_f)
                : null,
            deckCount: row.deck_count != null ? Number(row.deck_count) : null,
            unitsPerDeck:
              row.units_per_deck != null ? Number(row.units_per_deck) : null,
            bakeCycleMins:
              row.bake_cycle_mins != null ? Number(row.bake_cycle_mins) : null,
            pansPerRack:
              row.pans_per_rack != null ? Number(row.pans_per_rack) : null,
            createdAt: row.created_at ?? '',
          })
        );

        const loadedActiveNotes: ShiftNote[] = (activeNotesRes.data ?? []).map(
          mapNoteRow
        );

        setEquipment(loadedEquip);
        setActiveNotes(loadedActiveNotes);

        if (loadedEquip.length > 0) {
          loadEquipIntoEditor(loadedEquip[0]);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load operations data.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAll();
  }, [supabase]);

  const loadResolvedPage = async (offset: number) => {
    if (!bakeryId || loadingResolved) return;
    setLoadingResolved(true);
    setError(null);

    try {
      const { data, error: resErr } = await supabase
        .from('shift_notes')
        .select(
          'id, author_id, author_name, message, priority, pinned, resolved, created_at'
        )
        .eq('bakery_id', bakeryId)
        .eq('resolved', true)
        .order('created_at', { ascending: false })
        .range(offset, offset + RESOLVED_PAGE_SIZE);

      if (resErr) throw new Error(resErr.message);

      const rows = data ?? [];
      const more = rows.length > RESOLVED_PAGE_SIZE;
      const page = more ? rows.slice(0, RESOLVED_PAGE_SIZE) : rows;
      const mapped = page.map(mapNoteRow);

      setResolvedNotes((prev) => {
        if (offset === 0) return mapped;
        const seen = new Set(prev.map((n) => n.id));
        return [...prev, ...mapped.filter((n) => !seen.has(n.id))];
      });
      setHasMoreResolved(more);
      setResolvedLoaded(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load resolved shift notes.'
      );
    } finally {
      setLoadingResolved(false);
    }
  };

  const handleToggleShowResolved = (checked: boolean) => {
    setShowResolvedNotes(checked);
    if (checked && !resolvedLoaded) {
      loadResolvedPage(0);
    }
  };

  const visibleNotes = useMemo(() => {
    const combined = showResolvedNotes
      ? [...activeNotes, ...resolvedNotes]
      : activeNotes;

    return combined
      .filter((n) =>
        priorityFilter === 'all' ? true : n.priority === priorityFilter
      )
      .sort((a, b) => {
        if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [activeNotes, resolvedNotes, showResolvedNotes, priorityFilter]);

  const handlePostNote = async () => {
    if (!bakeryId) return;
    const trimmedMsg = noteMessage.trim();
    if (!trimmedMsg) {
      setError('Write a shift note message before posting.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const cleanAuthor = authorName.trim() || 'Baker';
      const { data: inserted, error: insErr } = await supabase
        .from('shift_notes')
        .insert({
          bakery_id: bakeryId,
          author_id: userId,
          author_name: cleanAuthor,
          message: trimmedMsg,
          priority: notePriority,
          pinned: notePinned,
          resolved: false,
        })
        .select(
          'id, author_id, author_name, message, priority, pinned, resolved, created_at'
        )
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || 'Failed to post shift note.');
      }

      const created = mapNoteRow({
        ...inserted,
        author_name: inserted.author_name || cleanAuthor,
        created_at: inserted.created_at ?? new Date().toISOString(),
      });

      setActiveNotes((prev) => [created, ...prev]);
      setNoteMessage('');
      setNotePriority('info');
      setNotePinned(false);
      setStatusMsg('Shift note posted.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to post shift note.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateNoteFlag = async (
    note: ShiftNote,
    patch: Partial<Pick<ShiftNote, 'pinned' | 'resolved'>>
  ) => {
    if (!bakeryId) return;
    setError(null);

    const updatedNote: ShiftNote = { ...note, ...patch };
    const prevActive = activeNotes;
    const prevResolved = resolvedNotes;

    if (patch.resolved !== undefined && patch.resolved !== note.resolved) {
      if (patch.resolved) {
        setActiveNotes((prev) => prev.filter((n) => n.id !== note.id));
        if (resolvedLoaded) {
          setResolvedNotes((prev) => [
            updatedNote,
            ...prev.filter((n) => n.id !== note.id),
          ]);
        }
      } else {
        setResolvedNotes((prev) => prev.filter((n) => n.id !== note.id));
        setActiveNotes((prev) => [
          updatedNote,
          ...prev.filter((n) => n.id !== note.id),
        ]);
      }
    } else if (note.resolved) {
      setResolvedNotes((prev) =>
        prev.map((n) => (n.id === note.id ? updatedNote : n))
      );
    } else {
      setActiveNotes((prev) =>
        prev.map((n) => (n.id === note.id ? updatedNote : n))
      );
    }

    const { error: updErr } = await supabase
      .from('shift_notes')
      .update(patch)
      .eq('id', note.id)
      .eq('bakery_id', bakeryId);

    if (updErr) {
      setError(updErr.message);
      setActiveNotes(prevActive);
      setResolvedNotes(prevResolved);
    }
  };

  const handleDeleteNote = async (note: ShiftNote) => {
    if (!bakeryId) return;
    if (!window.confirm('Delete this shift note permanently?')) return;
    setError(null);

    const { error: delErr } = await supabase
      .from('shift_notes')
      .delete()
      .eq('id', note.id)
      .eq('bakery_id', bakeryId);

    if (delErr) {
      setError(delErr.message);
      return;
    }

    if (note.resolved) {
      setResolvedNotes((prev) => prev.filter((n) => n.id !== note.id));
    } else {
      setActiveNotes((prev) => prev.filter((n) => n.id !== note.id));
    }
    setStatusMsg('Shift note deleted.');
  };

  const handleSaveEquipment = async () => {
    if (!bakeryId) return;
    const trimmedName = equipName.trim();
    if (!trimmedName) {
      setError('Enter a name for this equipment profile.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const payload = {
        name: trimmedName,
        equipment_type: equipType,
        max_bowl_capacity_kg:
          equipType === 'mixer' ? Math.max(1, maxBowlCapacityKg) : null,
        min_fill_warning_pct:
          equipType === 'mixer' ? Math.max(0, minFillWarningPct) : null,
        default_friction_factor_f:
          equipType === 'mixer' ? Math.max(0, defaultFrictionFactorF) : null,
        deck_count:
          equipType === 'oven' ? Math.max(1, Math.round(deckCount)) : null,
        units_per_deck:
          equipType === 'oven' ? Math.max(1, Math.round(unitsPerDeck)) : null,
        bake_cycle_mins:
          equipType === 'oven' ? Math.max(1, Math.round(bakeCycleMins)) : null,
        pans_per_rack:
          equipType === 'rack' ? Math.max(1, Math.round(pansPerRack)) : null,
      };

      let savedRow: EquipmentProfile;

      if (editingEquipId) {
        const { data: updated, error: updErr } = await supabase
          .from('equipment_profiles')
          .update(payload)
          .eq('id', editingEquipId)
          .eq('bakery_id', bakeryId)
          .select(
            'id, name, equipment_type, max_bowl_capacity_kg, min_fill_warning_pct, default_friction_factor_f, deck_count, units_per_deck, bake_cycle_mins, pans_per_rack, created_at'
          )
          .single();

        if (updErr || !updated) {
          throw new Error(updErr?.message || 'Failed to update equipment.');
        }

        savedRow = {
          id: updated.id,
          name: updated.name,
          equipmentType: normalizeEquipmentType(updated.equipment_type),
          maxBowlCapacityKg:
            updated.max_bowl_capacity_kg != null
              ? Number(updated.max_bowl_capacity_kg)
              : null,
          minFillWarningPct:
            updated.min_fill_warning_pct != null
              ? Number(updated.min_fill_warning_pct)
              : null,
          defaultFrictionFactorF:
            updated.default_friction_factor_f != null
              ? Number(updated.default_friction_factor_f)
              : null,
          deckCount:
            updated.deck_count != null ? Number(updated.deck_count) : null,
          unitsPerDeck:
            updated.units_per_deck != null
              ? Number(updated.units_per_deck)
              : null,
          bakeCycleMins:
            updated.bake_cycle_mins != null
              ? Number(updated.bake_cycle_mins)
              : null,
          pansPerRack:
            updated.pans_per_rack != null
              ? Number(updated.pans_per_rack)
              : null,
          createdAt: updated.created_at ?? '',
        };
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('equipment_profiles')
          .insert({
            bakery_id: bakeryId,
            ...payload,
          })
          .select(
            'id, name, equipment_type, max_bowl_capacity_kg, min_fill_warning_pct, default_friction_factor_f, deck_count, units_per_deck, bake_cycle_mins, pans_per_rack, created_at'
          )
          .single();

        if (insErr || !inserted) {
          throw new Error(insErr?.message || 'Failed to create equipment.');
        }

        savedRow = {
          id: inserted.id,
          name: inserted.name,
          equipmentType: normalizeEquipmentType(inserted.equipment_type),
          maxBowlCapacityKg:
            inserted.max_bowl_capacity_kg != null
              ? Number(inserted.max_bowl_capacity_kg)
              : null,
          minFillWarningPct:
            inserted.min_fill_warning_pct != null
              ? Number(inserted.min_fill_warning_pct)
              : null,
          defaultFrictionFactorF:
            inserted.default_friction_factor_f != null
              ? Number(inserted.default_friction_factor_f)
              : null,
          deckCount:
            inserted.deck_count != null ? Number(inserted.deck_count) : null,
          unitsPerDeck:
            inserted.units_per_deck != null
              ? Number(inserted.units_per_deck)
              : null,
          bakeCycleMins:
            inserted.bake_cycle_mins != null
              ? Number(inserted.bake_cycle_mins)
              : null,
          pansPerRack:
            inserted.pans_per_rack != null
              ? Number(inserted.pans_per_rack)
              : null,
          createdAt: inserted.created_at ?? '',
        };
      }

      setEquipment((prev) => {
        const exists = prev.some((e) => e.id === savedRow.id);
        const next = exists
          ? prev.map((e) => (e.id === savedRow.id ? savedRow : e))
          : [...prev, savedRow];
        return next.sort((a, b) => {
          if (a.equipmentType !== b.equipmentType) {
            return a.equipmentType.localeCompare(b.equipmentType);
          }
          return a.name.localeCompare(b.name);
        });
      });
      setEditingEquipId(savedRow.id);
      setStatusMsg(
        savedRow.equipmentType === 'mixer'
          ? `Saved "${savedRow.name}"! It is now selectable in the Bake Day Planner.`
          : `Saved "${savedRow.name}"!`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save equipment profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEquipment = async () => {
    if (!bakeryId || !editingEquipId) return;
    if (!window.confirm('Delete this equipment profile?')) return;

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: delErr } = await supabase
        .from('equipment_profiles')
        .delete()
        .eq('id', editingEquipId)
        .eq('bakery_id', bakeryId);

      if (delErr) throw new Error(delErr.message);

      const remaining = equipment.filter((e) => e.id !== editingEquipId);
      setEquipment(remaining);
      if (remaining.length > 0) {
        loadEquipIntoEditor(remaining[0]);
      } else {
        resetNewEquipment('mixer');
      }
      setStatusMsg('Equipment profile deleted.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to delete equipment profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              BenchOS · Operations Hub
            </h1>
            <p className="text-sm text-stone-400">
              Coordinate AM/PM shift handoffs and configure mixers, deck ovens, and speed racks.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('shift_notes');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'shift_notes'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Shift Handoff Log ({activeNotes.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('equipment');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'equipment'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Equipment Profiles ({equipment.length})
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
            Loading shift notes and equipment profiles...
          </div>
        ) : activeTab === 'shift_notes' ? (
          /* TAB 1: SHIFT HANDOFF NOTES */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Composer */}
            <section className="lg:col-span-5 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4 h-fit">
              <h2 className="text-lg font-semibold text-stone-100">
                Post Shift Handoff Note
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Posted By
                  </label>
                  <input
                    type="text"
                    placeholder="Your name"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Priority
                  </label>
                  <select
                    value={notePriority}
                    onChange={(e) =>
                      setNotePriority(normalizePriority(e.target.value))
                    }
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Bench Note
                </label>
                <textarea
                  rows={4}
                  placeholder="e.g., Levain was fed 30 mins early — check peak around 3:30 AM. Deck 2 steam solenoid sticking slightly."
                  value={noteMessage}
                  onChange={(e) => setNoteMessage(e.target.value)}
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notePinned}
                    onChange={(e) => setNotePinned(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Pin to top of board
                </label>
                <button
                  type="button"
                  onClick={handlePostNote}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                >
                  {saving ? 'Posting...' : 'Post Note'}
                </button>
              </div>
            </section>

            {/* Shift Board */}
            <section className="lg:col-span-7 space-y-4">
              <div className="bg-stone-900 border border-stone-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-400">Priority:</span>
                  {(['all', 'urgent', 'warning', 'info'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriorityFilter(p)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition cursor-pointer ${
                        priorityFilter === p
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-stone-950 border border-stone-800 text-stone-300 hover:border-stone-700'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showResolvedNotes}
                    onChange={(e) =>
                      handleToggleShowResolved(e.target.checked)
                    }
                    className="accent-amber-500"
                  />
                  Show resolved notes
                </label>
              </div>

              {visibleNotes.length === 0 && !loadingResolved ? (
                <div className="p-8 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400 text-center">
                  No shift notes match this filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleNotes.map((note) => (
                    <article
                      key={note.id}
                      className={`rounded-xl border p-4 space-y-2.5 transition ${
                        note.resolved
                          ? 'bg-stone-900/50 border-stone-800/70 opacity-65'
                          : note.pinned
                          ? 'bg-stone-900 border-amber-500/50'
                          : 'bg-stone-900 border-stone-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[11px] uppercase tracking-wider font-bold px-2 py-0.5 rounded border ${priorityBadgeClass(
                              note.priority
                            )}`}
                          >
                            {note.priority}
                          </span>
                          {note.pinned && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/40">
                              Pinned
                            </span>
                          )}
                          {note.resolved && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                              Resolved
                            </span>
                          )}
                          <span className="text-xs font-medium text-stone-300">
                            {note.authorName}
                          </span>
                          <span className="text-xs text-stone-500">
                            · {formatTimestamp(note.createdAt)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateNoteFlag(note, {
                                pinned: !note.pinned,
                              })
                            }
                            className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-xs text-stone-200 cursor-pointer"
                          >
                            {note.pinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateNoteFlag(note, {
                                resolved: !note.resolved,
                              })
                            }
                            className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-xs text-stone-200 cursor-pointer"
                          >
                            {note.resolved ? 'Reopen' : 'Resolve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteNote(note)}
                            className="px-2 py-1 rounded bg-stone-950 hover:bg-red-950 text-xs text-stone-400 hover:text-red-300 border border-stone-800 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      <p
                        className={`text-sm whitespace-pre-wrap leading-relaxed ${
                          note.resolved
                            ? 'line-through text-stone-400'
                            : 'text-stone-100'
                        }`}
                      >
                        {note.message}
                      </p>
                    </article>
                  ))}

                  {showResolvedNotes && loadingResolved && (
                    <div className="p-4 text-center text-xs text-stone-400">
                      Loading resolved notes...
                    </div>
                  )}

                  {showResolvedNotes && hasMoreResolved && !loadingResolved && (
                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        onClick={() => loadResolvedPage(resolvedNotes.length)}
                        className="px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 border border-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                      >
                        Load Older Resolved Notes
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* TAB 2: EQUIPMENT PROFILES */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Sidebar: Saved Equipment */}
            <aside className="lg:col-span-4 bg-stone-900 border border-stone-800 rounded-xl p-4 space-y-3 h-fit">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-stone-100">
                  Saved Equipment
                </h2>
                <button
                  type="button"
                  onClick={() => resetNewEquipment('mixer')}
                  className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-stone-950 cursor-pointer"
                >
                  + New
                </button>
              </div>

              {equipment.length === 0 ? (
                <p className="text-xs text-stone-400 py-2">
                  No equipment profiles yet. Add your spiral mixer, deck oven, or speed racks to sync capacity with the Bake Day Planner.
                </p>
              ) : (
                <div className="space-y-2">
                  {equipment.map((item) => {
                    const isSelected = editingEquipId === item.id;
                    let summary = '';
                    if (item.equipmentType === 'mixer') {
                      summary = `Max ${item.maxBowlCapacityKg ?? 0} kg · Friction ${
                        item.defaultFrictionFactorF ?? 0
                      }°F`;
                    } else if (item.equipmentType === 'oven') {
                      const totalCap =
                        (item.deckCount ?? 0) * (item.unitsPerDeck ?? 0);
                      summary = `${item.deckCount ?? 0} decks × ${
                        item.unitsPerDeck ?? 0
                      } (${totalCap}/load) · ${item.bakeCycleMins ?? 0} min`;
                    } else {
                      summary = `${item.pansPerRack ?? 0} sheet pans / rack`;
                    }

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => loadEquipIntoEditor(item)}
                        className={`w-full text-left p-3 rounded-lg border transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-500'
                            : 'bg-stone-950 border-stone-800 hover:border-stone-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm text-stone-100">
                            {item.name}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-stone-800 text-stone-300">
                            {item.equipmentType}
                          </span>
                        </div>
                        <div className="text-xs text-stone-400 mt-1">
                          {summary}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Equipment Editor */}
            <section className="lg:col-span-8 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                <h2 className="text-lg font-semibold text-stone-100">
                  {editingEquipId
                    ? 'Edit Equipment Profile'
                    : 'Create Equipment Profile'}
                </h2>
                <div className="flex items-center gap-2">
                  {editingEquipId && (
                    <button
                      type="button"
                      onClick={handleDeleteEquipment}
                      disabled={saving}
                      className="px-3 py-1.5 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-800 text-xs font-medium text-red-200 cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveEquipment}
                    disabled={saving}
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save Equipment'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Equipment Name
                  </label>
                  <input
                    type="text"
                    placeholder={
                      equipType === 'mixer'
                        ? 'e.g., 50 kg Spiral Mixer'
                        : equipType === 'oven'
                        ? 'e.g., 3-Deck Stone Hearth Oven'
                        : 'e.g., Full-Size 20-Pan Speed Rack'
                    }
                    value={equipName}
                    onChange={(e) => setEquipName(e.target.value)}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Equipment Type
                  </label>
                  <select
                    value={equipType}
                    onChange={(e) =>
                      setEquipType(normalizeEquipmentType(e.target.value))
                    }
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="mixer">Mixer (Bowl Capacity &amp; Friction)</option>
                    <option value="oven">Oven (Decks &amp; Bake Cycle)</option>
                    <option value="rack">Rack (Pan Capacity)</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg bg-stone-950 border border-stone-800 p-4 space-y-4">
                <div className="text-xs uppercase tracking-wider font-semibold text-amber-400">
                  {formatEquipmentTypeLabel(equipType)} Specs
                </div>

                {equipType === 'mixer' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Max Bowl Capacity
                        </label>
                        <DecimalInput
                          min={1}
                          suffix="kg"
                          value={maxBowlCapacityKg}
                          onChange={setMaxBowlCapacityKg}
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Min Fill Warning
                        </label>
                        <DecimalInput
                          suffix="%"
                          value={minFillWarningPct}
                          onChange={setMinFillWarningPct}
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Default Friction Factor
                        </label>
                        <DecimalInput
                          suffix="°F"
                          value={defaultFrictionFactorF}
                          onChange={setDefaultFrictionFactorF}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-stone-400">
                      Minimum recommended batch:{' '}
                      <span className="font-mono text-stone-200">
                        {((maxBowlCapacityKg * minFillWarningPct) / 100).toFixed(
                          1
                        )}{' '}
                        kg
                      </span>{' '}
                      · Automatically available in the Bake Day Planner mixer selector.
                    </p>
                  </>
                )}

                {equipType === 'oven' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Deck / Rack Count
                        </label>
                        <DecimalInput
                          integerOnly
                          min={1}
                          value={deckCount}
                          onChange={setDeckCount}
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Units / Pans per Deck
                        </label>
                        <DecimalInput
                          integerOnly
                          min={1}
                          value={unitsPerDeck}
                          onChange={setUnitsPerDeck}
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-stone-400 mb-1">
                          Avg. Bake Cycle
                        </label>
                        <DecimalInput
                          integerOnly
                          min={1}
                          suffix="min"
                          value={bakeCycleMins}
                          onChange={setBakeCycleMins}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-stone-400">
                      Total capacity per oven load:{' '}
                      <span className="font-mono text-amber-300 font-semibold">
                        {deckCount * unitsPerDeck} units/pans
                      </span>{' '}
                      · Est. throughput:{' '}
                      <span className="font-mono text-stone-200">
                        {bakeCycleMins > 0
                          ? Math.round(
                              (deckCount * unitsPerDeck * 60) / bakeCycleMins
                            )
                          : 0}
                        /hr
                      </span>
                    </p>
                  </>
                )}

                {equipType === 'rack' && (
                  <div className="max-w-xs">
                    <label className="block text-xs text-stone-400 mb-1">
                      Sheet Pans per Rack
                    </label>
                    <DecimalInput
                      integerOnly
                      min={1}
                      suffix="pans"
                      value={pansPerRack}
                      onChange={setPansPerRack}
                    />
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}