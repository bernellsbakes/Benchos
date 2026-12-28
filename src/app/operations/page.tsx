'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  getEffectiveTier,
  hasFeatureAccess,
  type PlanTier,
} from '@/lib/plans';
import { UpgradeModal } from '@/components/UpgradeModal';

type ActiveTab = 'shift_notes' | 'equipment' | 'checklists';
type EquipmentType = 'mixer' | 'oven' | 'rack';
type NotePriority = 'info' | 'warning' | 'urgent';
type ChecklistTemplateKey =
  | 'am_baker'
  | 'pm_baker'
  | 'foh_cafe'
  | 'manager_audit';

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

interface ChecklistTask {
  id: string;
  section: string;
  text: string;
}

interface ChecklistTemplate {
  key: ChecklistTemplateKey;
  label: string;
  roleBadge: 'Baker' | 'FOH' | 'Manager';
  subtitle: string;
  tasks: ChecklistTask[];
}

const DEFAULT_CHECKLIST_TEMPLATES: Record<
  ChecklistTemplateKey,
  ChecklistTemplate
> = {
  am_baker: {
    key: 'am_baker',
    label: 'AM Baker · Opening & Bake',
    roleBadge: 'Baker',
    subtitle:
      'Pre-dawn oven firing, levain check, bake-off, and wholesale packout',
    tasks: [
      {
        id: 'am_1',
        section: 'Opening & Temps',
        text: 'Log walk-in cooler, retarder, and freezer temperatures',
      },
      {
        id: 'am_2',
        section: 'Opening & Temps',
        text: 'Turn on deck & convection ovens; confirm steam recovery before first load',
      },
      {
        id: 'am_3',
        section: 'Opening & Temps',
        text: 'Check overnight levain peak, aroma, and temperature before mixing',
      },
      {
        id: 'am_4',
        section: 'Bake & Quality',
        text: 'Pull proofed viennoiserie & laminated doughs; egg-wash and verify proof jiggle',
      },
      {
        id: 'am_5',
        section: 'Bake & Quality',
        text: 'Bake breads & pastries per Bake Day Plan; check internal temp / crust color',
      },
      {
        id: 'am_6',
        section: 'Packout & Handoff',
        text: 'Pack & label wholesale orders; verify unit counts against packing list',
      },
      {
        id: 'am_7',
        section: 'Packout & Handoff',
        text: 'Deliver fresh bakes to FOH display racks and log any shortages or shorts',
      },
      {
        id: 'am_8',
        section: 'Packout & Handoff',
        text: 'Post AM shift handoff note for PM crew (levain speed, oven quirks, low stock)',
      },
    ],
  },
  pm_baker: {
    key: 'pm_baker',
    label: 'PM Baker · Mix, Levain & Closing',
    roleBadge: 'Baker',
    subtitle:
      'Dough mixing, Day -1 sub-recipe prep, levain feed, and bench sanitation',
    tasks: [
      {
        id: 'pm_1',
        section: 'Mixing & Prep',
        text: 'Verify tomorrow’s Bake Day Plan quantities and confirm all bowl checklists',
      },
      {
        id: 'pm_2',
        section: 'Mixing & Prep',
        text: 'Complete Day -1 sub-recipes, fillings, and soaked fruit/nut inclusions',
      },
      {
        id: 'pm_3',
        section: 'Mixing & Prep',
        text: 'Shape & load tomorrow’s cold-proofed doughs into retarder; confirm rack labels',
      },
      {
        id: 'pm_4',
        section: 'Levain & Scaling',
        text: 'Feed overnight 100% hydration levain; label container with time, temp & ratio',
      },
      {
        id: 'pm_5',
        section: 'Levain & Scaling',
        text: 'Pre-scale dry flours & salt for AM first mix (if scheduled)',
      },
      {
        id: 'pm_6',
        section: 'Sanitation & Close',
        text: 'Clean and sanitize spiral mixer, dough sheeter, scales, and shaping benches',
      },
      {
        id: 'pm_7',
        section: 'Sanitation & Close',
        text: 'Sweep and mop production floor; take out trash and compost',
      },
      {
        id: 'pm_8',
        section: 'Sanitation & Close',
        text: 'Verify ovens off, cooler/retarder doors latched, and post PM shift note',
      },
    ],
  },
  foh_cafe: {
    key: 'foh_cafe',
    label: 'FOH / Café · Open & Close',
    roleBadge: 'FOH',
    subtitle:
      'Retail display setup, fresh & frozen case restock, and register closeout',
    tasks: [
      {
        id: 'foh_1',
        section: 'Opening Setup',
        text: 'Inspect & stock fresh pastry display; verify item name cards and allergen tags',
      },
      {
        id: 'foh_2',
        section: 'Opening Setup',
        text: 'Check retail freezer stock and confirm FDA labels on all packaged items',
      },
      {
        id: 'foh_3',
        section: 'Opening Setup',
        text: 'Restock pastry bags, boxes, napkins, cups, and coffee/espresso station',
      },
      {
        id: 'foh_4',
        section: 'Mid-Day Service',
        text: 'Run mid-morning display consolidation and communicate fast-selling SKUs to BOH',
      },
      {
        id: 'foh_5',
        section: 'Closing',
        text: 'Record end-of-day leftover / waste counts by SKU for par adjustments',
      },
      {
        id: 'foh_6',
        section: 'Closing',
        text: 'Wipe display glass, counters, and espresso bar; wash trays and tongs',
      },
      {
        id: 'foh_7',
        section: 'Closing',
        text: 'Count register drawer, close POS batch, lock doors, and set alarm',
      },
    ],
  },
  manager_audit: {
    key: 'manager_audit',
    label: 'Manager · Daily Audit & Sign-Off',
    roleBadge: 'Manager',
    subtitle:
      'Food safety, inventory pars, wholesale accuracy, and daily P&L review',
    tasks: [
      {
        id: 'mgr_1',
        section: 'Food Safety & Compliance',
        text: 'Verify AM & PM walk-in cooler, retarder, and freezer temperature logs',
      },
      {
        id: 'mgr_2',
        section: 'Food Safety & Compliance',
        text: 'Spot-check FDA ingredient/allergen labels and FIFO date dots on prepped items',
      },
      {
        id: 'mgr_3',
        section: 'Production & Wholesale',
        text: 'Confirm wholesale orders packed accurately and invoices/deliveries dispatched',
      },
      {
        id: 'mgr_4',
        section: 'Production & Wholesale',
        text: 'Log actual bake yields vs. planned par in Bake Day Planner and review waste',
      },
      {
        id: 'mgr_5',
        section: 'Inventory & Ordering',
        text: 'Check flour, butter, dairy, and packaging par levels; place distributor orders',
      },
      {
        id: 'mgr_6',
        section: 'Team & Financials',
        text: 'Review and resolve open Shift Handoff Notes; verify team timecards / shift coverage',
      },
      {
        id: 'mgr_7',
        section: 'Team & Financials',
        text: 'Verify POS sales deposit and update any changed ingredient prices in Costing',
      },
    ],
  },
};

const TEMPLATE_KEYS: ChecklistTemplateKey[] = [
  'am_baker',
  'pm_baker',
  'foh_cafe',
  'manager_audit',
];

function getChecklistStorageKey(bakeryId: string): string {
  return `benchos_checklists_v1_${bakeryId}`;
}

function readSavedChecklists(
  bakeryId: string
): Partial<Record<ChecklistTemplateKey, ChecklistTask[]>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getChecklistStorageKey(bakeryId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSavedChecklists(
  bakeryId: string,
  map: Record<ChecklistTemplateKey, ChecklistTask[]>
) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getChecklistStorageKey(bakeryId),
      JSON.stringify(map)
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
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
  const router = useRouter();

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [bakeryName, setBakeryName] = useState<string>('My Bakery');
  const [effectiveTier, setEffectiveTier] = useState<PlanTier>('free');
  const [showUpgradeModal, setShowUpgradeModal] = useState<boolean>(false);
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

  // Printable Checklists State
  const [selectedTemplate, setSelectedTemplate] =
    useState<ChecklistTemplateKey>('am_baker');
  const [checklistTasksByKey, setChecklistTasksByKey] = useState<
    Record<ChecklistTemplateKey, ChecklistTask[]>
  >({
    am_baker: DEFAULT_CHECKLIST_TEMPLATES.am_baker.tasks,
    pm_baker: DEFAULT_CHECKLIST_TEMPLATES.pm_baker.tasks,
    foh_cafe: DEFAULT_CHECKLIST_TEMPLATES.foh_cafe.tasks,
    manager_audit: DEFAULT_CHECKLIST_TEMPLATES.manager_audit.tasks,
  });
  const [checklistDate, setChecklistDate] = useState<string>('');
  const [checklistAssignedTo, setChecklistAssignedTo] = useState<string>('');
  const [includeShiftNotesOnPrint, setIncludeShiftNotesOnPrint] =
    useState<boolean>(true);
  const [includeTempLogOnPrint, setIncludeTempLogOnPrint] =
    useState<boolean>(true);
  const [checkedTaskIds, setCheckedTaskIds] = useState<Record<string, boolean>>(
    {}
  );
  const [isEditingTasks, setIsEditingTasks] = useState<boolean>(false);
  const [newTaskSection, setNewTaskSection] = useState<string>('');
  const [newTaskText, setNewTaskText] = useState<string>('');

  // UI Status
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canUseOperations = hasFeatureAccess(effectiveTier, 'operations');

  const interceptLockedInteraction = (e: React.SyntheticEvent) => {
    if (loading || canUseOperations) return;
    const target = e.target as HTMLElement | null;
    const interactive = target?.closest(
      'input, select, textarea, button, label'
    );
    if (!interactive) return;
    e.preventDefault();
    e.stopPropagation();
    if (interactive instanceof HTMLElement) {
      interactive.blur();
    }
    setShowUpgradeModal(true);
  };

  useEffect(() => {
    setChecklistDate((prev) => prev || new Date().toISOString().slice(0, 10));
  }, []);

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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
        const { data: userData } = await supabase.auth.getUser();
        if (!active) return;

        const currentUser = userData.user;
        if (!currentUser) {
          router.replace('/login?next=/operations');
          return;
        }
        setUserId(currentUser.id);

        const { data: resolvedBakeryId, error: bakeryErr } = await supabase.rpc(
          'ensure_user_bakery',
          { default_name: 'My Bakery' }
        );

        if (!active) return;

        if (bakeryErr || !resolvedBakeryId) {
          if (bakeryErr?.message?.toLowerCase().includes('not authenticated')) {
            router.replace('/login?next=/operations');
            return;
          }
          throw new Error(
            bakeryErr?.message || 'Could not load your bakery workspace.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        const [bakeryRes, equipRes, activeNotesRes, memberRes] =
          await Promise.all([
            supabase
              .from('bakeries')
              .select('name, subscription_tier, subscription_status')
              .eq('id', activeBakeryId)
              .maybeSingle(),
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
            supabase
              .from('bakery_members')
              .select('display_name')
              .eq('bakery_id', activeBakeryId)
              .eq('user_id', currentUser.id)
              .maybeSingle(),
          ]);

        if (!active) return;

        const firstErr =
          bakeryRes.error || equipRes.error || activeNotesRes.error;
        if (firstErr) throw new Error(firstErr.message);

        if (bakeryRes.data) {
          setBakeryName(bakeryRes.data.name ?? 'My Bakery');
          setEffectiveTier(
            getEffectiveTier(
              bakeryRes.data.subscription_tier,
              bakeryRes.data.subscription_status
            )
          );
        }

        const savedChecklists = readSavedChecklists(activeBakeryId);
        setChecklistTasksByKey({
          am_baker:
            savedChecklists.am_baker ??
            DEFAULT_CHECKLIST_TEMPLATES.am_baker.tasks,
          pm_baker:
            savedChecklists.pm_baker ??
            DEFAULT_CHECKLIST_TEMPLATES.pm_baker.tasks,
          foh_cafe:
            savedChecklists.foh_cafe ??
            DEFAULT_CHECKLIST_TEMPLATES.foh_cafe.tasks,
          manager_audit:
            savedChecklists.manager_audit ??
            DEFAULT_CHECKLIST_TEMPLATES.manager_audit.tasks,
        });

        const defaultName =
          memberRes.data?.display_name?.trim() ||
          currentUser.email?.split('@')[0] ||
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
    return () => {
      active = false;
    };
  }, [supabase, router]);

  const loadResolvedPage = async (offset: number) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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

  // Checklist helpers
  const activeTemplateMeta = DEFAULT_CHECKLIST_TEMPLATES[selectedTemplate];
  const currentChecklistTasks = checklistTasksByKey[selectedTemplate] ?? [];

  const groupedChecklistSections = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, ChecklistTask[]>();

    for (const task of currentChecklistTasks) {
      const sec = task.section.trim() || 'General';
      if (!map.has(sec)) {
        order.push(sec);
        map.set(sec, []);
      }
      map.get(sec)!.push(task);
    }

    return order.map((section) => ({
      section,
      tasks: map.get(section) ?? [],
    }));
  }, [currentChecklistTasks]);

  const updateCurrentTasks = (nextTasks: ChecklistTask[]) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    setChecklistTasksByKey((prev) => {
      const next = { ...prev, [selectedTemplate]: nextTasks };
      if (bakeryId) {
        writeSavedChecklists(bakeryId, next);
      }
      return next;
    });
  };

  const handleAddChecklistTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    const cleanText = newTaskText.trim();
    if (!cleanText) return;
    const defaultSection =
      groupedChecklistSections[groupedChecklistSections.length - 1]?.section ??
      'General';
    const nextTask: ChecklistTask = {
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      section: newTaskSection.trim() || defaultSection,
      text: cleanText,
    };
    updateCurrentTasks([...currentChecklistTasks, nextTask]);
    setNewTaskText('');
  };

  const handleEditChecklistTask = (
    taskId: string,
    patch: Partial<ChecklistTask>
  ) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    updateCurrentTasks(
      currentChecklistTasks.map((t) =>
        t.id === taskId ? { ...t, ...patch } : t
      )
    );
  };

  const handleMoveChecklistTask = (
    taskId: string,
    direction: 'up' | 'down'
  ) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    const idx = currentChecklistTasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= currentChecklistTasks.length) return;
    const next = [...currentChecklistTasks];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    updateCurrentTasks(next);
  };

  const handleRemoveChecklistTask = (taskId: string) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    updateCurrentTasks(currentChecklistTasks.filter((t) => t.id !== taskId));
  };

  const handleResetTemplate = () => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    if (
      !window.confirm(
        `Reset "${activeTemplateMeta.label}" back to its default tasks?`
      )
    ) {
      return;
    }
    updateCurrentTasks(DEFAULT_CHECKLIST_TEMPLATES[selectedTemplate].tasks);
    setCheckedTaskIds({});
    setStatusMsg(`Reset "${activeTemplateMeta.label}" to default tasks.`);
  };

  const handleToggleScreenCheck = (taskId: string) => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    setCheckedTaskIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const handlePrintChecklist = () => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
    window.print();
  };

  const handlePostNote = async () => {
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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
    if (!canUseOperations) {
      setShowUpgradeModal(true);
      return;
    }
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

  const completedChecklistCount = currentChecklistTasks.filter(
    (t) => checkedTaskIds[t.id]
  ).length;

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8 print:bg-white print:text-black print:p-0">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header (hidden on print) */}
        <header className="print:hidden flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              FlourBench · Operations Hub
            </h1>
            <p className="text-sm text-stone-400">
              Coordinate AM/PM shift handoffs, configure shop equipment, and print daily manager &amp; baker checklists.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            <button
              type="button"
              onClick={() => {
                setActiveTab('checklists');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'checklists'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Printable Checklists
            </button>
          </div>
        </header>

        {error && (
          <div className="print:hidden p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm">
            {error}
          </div>
        )}

        {statusMsg && (
          <div className="print:hidden p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm">
            {statusMsg}
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
            Loading shift notes, equipment profiles, and checklists...
          </div>
        ) : (
          <div
            onMouseDownCapture={interceptLockedInteraction}
            onClickCapture={interceptLockedInteraction}
            onFocusCapture={interceptLockedInteraction}
            onKeyDownCapture={interceptLockedInteraction}
          >
            {activeTab === 'shift_notes' ? (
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
                      {(['all', 'urgent', 'warning', 'info'] as const).map(
                        (p) => (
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
                        )
                      )}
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

                      {showResolvedNotes &&
                        hasMoreResolved &&
                        !loadingResolved && (
                          <div className="pt-1 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                loadResolvedPage(resolvedNotes.length)
                              }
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
            ) : activeTab === 'equipment' ? (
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
                        <option value="mixer">
                          Mixer (Bowl Capacity &amp; Friction)
                        </option>
                        <option value="oven">
                          Oven (Decks &amp; Bake Cycle)
                        </option>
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
                            {(
                              (maxBowlCapacityKg * minFillWarningPct) /
                              100
                            ).toFixed(1)}{' '}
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
            ) : (
              /* TAB 3: PRINTABLE MANAGER & BAKER CHECKLISTS */
              <div className="space-y-6">
                {/* Screen-Only Controls */}
                <section className="print:hidden bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {TEMPLATE_KEYS.map((key) => {
                        const tpl = DEFAULT_CHECKLIST_TEMPLATES[key];
                        const active = selectedTemplate === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setSelectedTemplate(key);
                              setCheckedTaskIds({});
                              setStatusMsg(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                              active
                                ? 'bg-amber-500 text-stone-950'
                                : 'bg-stone-950 border border-stone-800 text-stone-300 hover:border-stone-700'
                            }`}
                          >
                            {tpl.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingTasks((prev) => !prev)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          isEditingTasks
                            ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                            : 'bg-stone-800 hover:bg-stone-700 border-stone-700 text-stone-200'
                        }`}
                      >
                        {isEditingTasks ? 'Done Customizing' : 'Customize Tasks'}
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintChecklist}
                        className="px-4 py-1.5 rounded-lg bg-stone-100 hover:bg-white text-xs font-bold text-stone-950 transition cursor-pointer"
                      >
                        Print Checklist
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-3">
                      <label className="block text-xs text-stone-400 mb-1">
                        Shift Date
                      </label>
                      <input
                        type="date"
                        value={checklistDate}
                        onChange={(e) => setChecklistDate(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs text-stone-400 mb-1">
                        Assigned Baker / Manager (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Leave blank to hand-write on clipboard"
                        value={checklistAssignedTo}
                        onChange={(e) => setChecklistAssignedTo(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="sm:col-span-5 flex flex-wrap items-center gap-4 pb-1.5">
                      <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeTempLogOnPrint}
                          onChange={(e) =>
                            setIncludeTempLogOnPrint(e.target.checked)
                          }
                          className="accent-amber-500"
                        />
                        Include Temp Log Strip
                      </label>
                      <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeShiftNotesOnPrint}
                          onChange={(e) =>
                            setIncludeShiftNotesOnPrint(e.target.checked)
                          }
                          className="accent-amber-500"
                        />
                        Include Active Shift Notes ({activeNotes.length})
                      </label>
                    </div>
                  </div>

                  {/* Screen-Only Task Customizer */}
                  {isEditingTasks && (
                    <div className="pt-4 border-t border-stone-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                          Edit Tasks for {activeTemplateMeta.label}
                        </div>
                        <button
                          type="button"
                          onClick={handleResetTemplate}
                          className="px-2.5 py-1 rounded bg-stone-950 hover:bg-stone-800 border border-stone-700 text-[11px] text-stone-300 cursor-pointer"
                        >
                          Reset to Default Template
                        </button>
                      </div>

                      <div className="space-y-2">
                        {currentChecklistTasks.map((task, idx) => (
                          <div
                            key={task.id}
                            className="grid grid-cols-12 gap-2 items-center bg-stone-950 border border-stone-800 rounded-lg p-2"
                          >
                            <div className="col-span-1 flex flex-col items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  handleMoveChecklistTask(task.id, 'up')
                                }
                                className="text-[11px] text-stone-400 hover:text-amber-300 disabled:opacity-25 cursor-pointer"
                                title="Move up"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                disabled={
                                  idx === currentChecklistTasks.length - 1
                                }
                                onClick={() =>
                                  handleMoveChecklistTask(task.id, 'down')
                                }
                                className="text-[11px] text-stone-400 hover:text-amber-300 disabled:opacity-25 cursor-pointer"
                                title="Move down"
                              >
                                ▼
                              </button>
                            </div>
                            <div className="col-span-3">
                              <input
                                type="text"
                                value={task.section}
                                onChange={(e) =>
                                  handleEditChecklistTask(task.id, {
                                    section: e.target.value,
                                  })
                                }
                                placeholder="Section"
                                className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-xs text-stone-200"
                              />
                            </div>
                            <div className="col-span-7">
                              <input
                                type="text"
                                value={task.text}
                                onChange={(e) =>
                                  handleEditChecklistTask(task.id, {
                                    text: e.target.value,
                                  })
                                }
                                placeholder="Checklist task..."
                                className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-xs text-stone-100"
                              />
                            </div>
                            <div className="col-span-1 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveChecklistTask(task.id)
                                }
                                className="px-2 py-1 rounded text-xs text-stone-400 hover:text-red-300 hover:bg-red-950/60 cursor-pointer"
                                title="Remove task"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <form
                        onSubmit={handleAddChecklistTask}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1"
                      >
                        <input
                          type="text"
                          placeholder="Section (e.g., Closing)"
                          value={newTaskSection}
                          onChange={(e) => setNewTaskSection(e.target.value)}
                          className="sm:col-span-3 rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                        />
                        <input
                          type="text"
                          required
                          placeholder="Add a custom checklist task..."
                          value={newTaskText}
                          onChange={(e) => setNewTaskText(e.target.value)}
                          className="sm:col-span-7 rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="submit"
                          className="sm:col-span-2 rounded-md bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-stone-950 cursor-pointer"
                        >
                          + Add Task
                        </button>
                      </form>
                    </div>
                  )}
                </section>

                {/* Printable Clipboard Sheet */}
                <section className="bg-white text-black rounded-xl p-6 md:p-8 border border-stone-300 space-y-5 print:border-0 print:rounded-none print:p-0">
                  {/* Sheet Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-black pb-3">
                    <div>
                      <div className="text-[11px] uppercase tracking-widest font-bold text-neutral-600">
                        {bakeryName} · FlourBench {activeTemplateMeta.roleBadge}{' '}
                        Checklist
                      </div>
                      <h2 className="text-2xl font-black tracking-tight mt-0.5">
                        {activeTemplateMeta.label}
                      </h2>
                      <p className="text-xs text-neutral-700 mt-0.5">
                        {activeTemplateMeta.subtitle}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs min-w-[230px]">
                      <div className="border border-black px-2.5 py-1.5">
                        <div className="text-[10px] uppercase font-bold text-neutral-600">
                          Date
                        </div>
                        <div className="font-mono font-bold text-sm">
                          {checklistDate || '____ / ____ / ____'}
                        </div>
                      </div>
                      <div className="border border-black px-2.5 py-1.5">
                        <div className="text-[10px] uppercase font-bold text-neutral-600">
                          Lead / Staff
                        </div>
                        <div className="font-semibold text-sm truncate">
                          {checklistAssignedTo.trim() || '______________'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Optional Food-Safety & Bench Temp Strip */}
                  {includeTempLogOnPrint && (
                    <div className="border border-black p-3 bg-neutral-50">
                      <div className="text-[10px] uppercase tracking-wider font-black mb-2">
                        Shift Temperature Log (°F / °C)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="font-bold">Walk-In Cooler:</span>{' '}
                          ________
                        </div>
                        <div>
                          <span className="font-bold">Retarder / Freezer:</span>{' '}
                          ________
                        </div>
                        <div>
                          <span className="font-bold">Room / Flour:</span>{' '}
                          ________
                        </div>
                        <div>
                          <span className="font-bold">Levain / Time:</span>{' '}
                          ________
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Optional Active Shift Handoff Notes */}
                  {includeShiftNotesOnPrint && activeNotes.length > 0 && (
                    <div className="border-2 border-black p-3 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider font-black">
                        Active Shift Handoff Notes ({activeNotes.length})
                      </div>
                      <ul className="space-y-1 text-xs">
                        {activeNotes.slice(0, 6).map((note) => (
                          <li
                            key={note.id}
                            className="flex items-start gap-2 leading-snug"
                          >
                            <span className="font-black uppercase text-[10px] border border-black px-1 py-0.5 shrink-0">
                              {note.priority}
                            </span>
                            <span>
                              <strong>{note.authorName}:</strong> {note.message}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Interactive + Printable Task Sections */}
                  <div className="space-y-4">
                    <div className="print:hidden flex items-center justify-between text-xs text-neutral-600">
                      <span>
                        Tap tasks to check off on tablet, or click{' '}
                        <strong>Print Checklist</strong> for a clean clipboard sheet.
                      </span>
                      <span className="font-mono font-bold text-black">
                        {completedChecklistCount} /{' '}
                        {currentChecklistTasks.length} done
                      </span>
                    </div>

                    {groupedChecklistSections.map((group) => (
                      <div key={group.section} className="space-y-1.5">
                        <h3 className="text-xs font-black uppercase tracking-wider border-b border-black pb-1">
                          {group.section}
                        </h3>
                        <table className="w-full text-sm text-left border-collapse">
                          <thead>
                            <tr className="text-[10px] uppercase text-neutral-600 border-b border-neutral-300">
                              <th className="py-1 w-8">✓</th>
                              <th className="py-1 pr-3">Task</th>
                              <th className="py-1 pl-3 w-32 text-right">
                                Time / Init.
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-300">
                            {group.tasks.map((task) => {
                              const checked = Boolean(checkedTaskIds[task.id]);
                              return (
                                <tr
                                  key={task.id}
                                  onClick={() =>
                                    handleToggleScreenCheck(task.id)
                                  }
                                  className="cursor-pointer hover:bg-neutral-100 print:hover:bg-white"
                                >
                                  <td className="py-2 text-lg leading-none align-top">
                                    <span className="print:hidden">
                                      {checked ? '☑' : '☐'}
                                    </span>
                                    <span className="hidden print:inline">
                                      ☐
                                    </span>
                                  </td>
                                  <td
                                    className={`py-2 pr-3 leading-snug ${
                                      checked
                                        ? 'line-through text-neutral-400 print:no-underline print:text-black'
                                        : 'text-black'
                                    }`}
                                  >
                                    {task.text}
                                  </td>
                                  <td className="py-2 pl-3 text-right font-mono text-xs text-neutral-500">
                                    _____ / ___
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>

                  {/* Handwritten Shift Notes Box */}
                  <div className="border border-neutral-400 p-3 space-y-4">
                    <div className="text-[10px] uppercase tracking-wider font-bold text-neutral-600">
                      Shift Notes / Low-Stock Callouts / Maintenance Issues
                    </div>
                    <div className="border-b border-neutral-300 h-4" />
                    <div className="border-b border-neutral-300 h-4" />
                  </div>

                  {/* Baker & Manager Sign-Off Footer */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t-2 border-black text-xs">
                    <div>
                      <span className="font-bold">Completed By:</span>{' '}
                      ___________________
                    </div>
                    <div>
                      <span className="font-bold">Manager Verification:</span>{' '}
                      ______________
                    </div>
                    <div>
                      <span className="font-bold">Sign-Off Time:</span>{' '}
                      ______________
                    </div>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}
      </div>

      <UpgradeModal
        isOpen={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        requiredTier="retail"
        title="Unlock Operations Hub, Equipment & Printable Checklists"
        description="Coordinate AM/PM shift handoffs, configure mixers, ovens, and speed racks, and print customizable baker & manager shift checklists. Included on the Retail plan and above."
      />
    </main>
  );
}