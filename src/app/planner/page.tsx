'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  getEffectiveTier,
  hasFeatureAccess,
  type PlanTier,
} from '@/lib/plans';
import { UpgradeGate } from '@/components/UpgradeGate';
import {
  calculateSkuDoughRequirement,
  scaleMotherDough,
} from '@/lib/math/bakers-math';
import {
  AdditionCalcMode,
  AdditionStage,
  FormulaStage,
  IngredientRecord,
  MotherDoughLineRecord,
  MotherDoughRecord,
  SkuAdditionRecord,
  SkuRecord,
  StorageZone,
  SubRecipeLineRecord,
  SubRecipeRecord,
  roundTo,
} from '@/lib/math/types';

type BakeDayStatus = 'planned' | 'in_progress' | 'completed';

const BAKE_DAYS_PAGE_SIZE = 30;

interface PlannerSku extends SkuRecord {
  isDraft?: boolean;
}

interface SavedBakeDay {
  id: string;
  bakeDate: string;
  ambientTempF: number;
  flourTempF: number;
  tapWaterTempF: number;
  groupBowlsByBranch: boolean;
  status: BakeDayStatus;
}

interface BakeDayQtyDraft {
  itemId?: string;
  retailPar: number;
  wholesaleQty: number;
  actualYieldQty: number | null;
}

interface ChecklistRecord {
  id: string;
  checked: boolean;
  checkedAt: string | null;
}

interface EquipmentMixer {
  id: string;
  name: string;
  maxBowlCapacityKg: number;
  defaultFrictionFactorF: number;
}

interface BowlPlan {
  groupKey: string;
  title: string;
  motherDoughId: string;
  branchSkuId: string | null;
  targetDdtF: number;
  usesLevain: boolean;
  requiredWaterTempF: number;
  totalDoughG: number;
  bowlCount: number;
  doughPerBowlG: number;
  skuSummary: string;
  perBowlLines: Array<{
    lineKey: string;
    ingredientId: string;
    nameEn: string;
    nameEs: string | null;
    stage: FormulaStage;
    weightG: number;
  }>;
}

function normalizeStatus(val: string | null | undefined): BakeDayStatus {
  if (val === 'in_progress' || val === 'completed') return val;
  return 'planned';
}

function formatStatusLabel(status: BakeDayStatus): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'completed') return 'Completed';
  return 'Planned';
}

function normalizeStorageZone(zone: string | null | undefined): StorageZone {
  if (
    zone === 'dry_flours' ||
    zone === 'cold_dairy_eggs' ||
    zone === 'inclusions_pantry'
  ) {
    return zone;
  }
  return 'inclusions_pantry';
}

function normalizeStage(stage: string | null | undefined): FormulaStage {
  if (
    stage === 'levain' ||
    stage === 'base_mix' ||
    stage === 'tourage_butter'
  ) {
    return stage;
  }
  return 'base_mix';
}

function normalizeDoughType(
  val: string | null | undefined
): MotherDoughRecord['doughType'] {
  if (val === 'laminated' || val === 'enriched') return val;
  return 'lean_bread';
}

function normalizeCalcMode(val: string | null | undefined): AdditionCalcMode {
  return val === 'pct_of_base_dough' ? 'pct_of_base_dough' : 'fixed_g_per_unit';
}

function normalizeAdditionStage(val: string | null | undefined): AdditionStage {
  if (val === 'filling' || val === 'topping') return val;
  return 'fold_in';
}

function makeChecklistKey(
  motherDoughId: string,
  branchSkuId: string | null,
  bowlIndex: number,
  ingredientLineKey: string
): string {
  return `${motherDoughId}::${branchSkuId ?? 'all'}::${bowlIndex}::${ingredientLineKey}`;
}

function formatWeight(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2)} kg`;
  }
  return `${Math.round(grams).toLocaleString()} g`;
}

function formatZoneLabel(zone: StorageZone): string {
  if (zone === 'dry_flours') return 'Dry / Flours';
  if (zone === 'cold_dairy_eggs') return 'Cold / Dairy & Eggs';
  return 'Inclusions / Pantry';
}

function formatStageLabel(stage: string): string {
  if (stage === 'levain') return 'Levain';
  if (stage === 'tourage_butter') return 'Tourage Butter';
  if (stage === 'fold_in') return 'Fold-In';
  if (stage === 'filling') return 'Filling';
  if (stage === 'topping') return 'Topping';
  return 'Base Mix';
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
        onFocus={(e) => {
          setFocused(true);
          setDraft(value === 0 ? '' : String(value));
          e.currentTarget.select();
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
          suffix ? 'pr-7' : 'pr-2.5'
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

function OptionalIntInput({
  value,
  onChange,
  placeholder = '—',
}: {
  value: number | null;
  onChange: (val: number | null) => void;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused
    ? draft
    : value === null
    ? ''
    : String(value);

  return (
    <input
      type="text"
      inputMode="numeric"
      placeholder={placeholder}
      value={displayValue}
      onFocus={(e) => {
        setFocused(true);
        setDraft(value === null ? '' : String(value));
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        if (draft.trim() === '') {
          onChange(null);
          return;
        }
        const parsed = parseInt(draft, 10);
        onChange(Number.isFinite(parsed) ? Math.max(0, parsed) : null);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === '' || /^\d*$/.test(raw)) {
          setDraft(raw);
          if (raw === '') {
            onChange(null);
          } else {
            const parsed = parseInt(raw, 10);
            if (Number.isFinite(parsed)) {
              onChange(Math.max(0, parsed));
            }
          }
        }
      }}
      className="w-full rounded-md bg-stone-950 border border-stone-700 py-1.5 px-2.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
    />
  );
}

export default function BakeDayPlannerPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [effectiveTier, setEffectiveTier] = useState<PlanTier>('free');

  // Master data
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [formulas, setFormulas] = useState<MotherDoughRecord[]>([]);
  const [skus, setSkus] = useState<PlannerSku[]>([]);
  const [subRecipes, setSubRecipes] = useState<SubRecipeRecord[]>([]);
  const [mixers, setMixers] = useState<EquipmentMixer[]>([]);
  const [savedBakeDays, setSavedBakeDays] = useState<SavedBakeDay[]>([]);
  const [hasMoreBakeDays, setHasMoreBakeDays] = useState<boolean>(false);
  const [loadingMoreDays, setLoadingMoreDays] = useState<boolean>(false);

  // Track SKU unit raw weights edited inline
  const [dirtySkuWeightIds, setDirtySkuWeightIds] = useState<
    Record<string, boolean>
  >({});

  // Active Bake Day state
  const [activeBakeDayId, setActiveBakeDayId] = useState<string | null>(null);
  const [bakeDate, setBakeDate] = useState<string>('');
  const [bakeDayStatus, setBakeDayStatus] = useState<BakeDayStatus>('planned');
  const [ambientTempF, setAmbientTempF] = useState<number>(72);
  const [flourTempF, setFlourTempF] = useState<number>(70);
  const [tapWaterTempF, setTapWaterTempF] = useState<number>(60);
  const [groupBowlsByBranch, setGroupBowlsByBranch] = useState<boolean>(false);

  // Realtime sync indicator
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);

  // Mixer / Levain controls
  const [selectedMixerId, setSelectedMixerId] = useState<string>('');
  const [maxMixerKg, setMaxMixerKg] = useState<number>(50);
  const [frictionFactorF, setFrictionFactorF] = useState<number>(24);
  const [levainBufferPct, setLevainBufferPct] = useState<number>(10);

  // Per-SKU quantities & live bowl checkboxes
  const [qtyBySkuId, setQtyBySkuId] = useState<Record<string, BakeDayQtyDraft>>(
    {}
  );
  const [checklists, setChecklists] = useState<Record<string, ChecklistRecord>>(
    {}
  );

  // UI state
  const [loading, setLoading] = useState(true);
  const [loadingDay, setLoadingDay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canUsePlanner = hasFeatureAccess(effectiveTier, 'planner');

  useEffect(() => {
    setBakeDate((prev) => prev || new Date().toISOString().slice(0, 10));
  }, []);

  // Live Supabase Realtime subscription for multi-tablet bowl checklists
  useEffect(() => {
    if (!bakeryId || !activeBakeDayId || !canUsePlanner) {
      setRealtimeConnected(false);
      return;
    }

    const channel = supabase
      .channel(`bowl_checklists_${activeBakeDayId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bowl_checklists',
          filter: `bake_day_id=eq.${activeBakeDayId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const row = payload.new as {
              id: string;
              mother_dough_id: string;
              branch_sku_id: string | null;
              bowl_index: number;
              ingredient_line_key: string;
              checked: boolean;
              checked_at: string | null;
            };
            const key = makeChecklistKey(
              row.mother_dough_id,
              row.branch_sku_id ?? null,
              Number(row.bowl_index ?? 1),
              row.ingredient_line_key
            );
            setChecklists((prev) => ({
              ...prev,
              [key]: {
                id: row.id,
                checked: Boolean(row.checked),
                checkedAt: row.checked_at ?? null,
              },
            }));
          } else if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as { id?: string };
            if (!oldRow?.id) return;
            setChecklists((prev) => {
              const next = { ...prev };
              for (const [k, v] of Object.entries(next)) {
                if (v.id === oldRow.id) {
                  delete next[k];
                }
              }
              return next;
            });
          }
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      setRealtimeConnected(false);
      supabase.removeChannel(channel);
    };
  }, [supabase, bakeryId, activeBakeDayId, canUsePlanner]);

  const loadBakeDayDetails = async (
    activeBakeryId: string,
    day: SavedBakeDay
  ) => {
    setLoadingDay(true);
    setError(null);
    setStatusMsg(null);

    try {
      const [itemsRes, checkRes] = await Promise.all([
        supabase
          .from('bake_day_items')
          .select('id, sku_id, retail_par, wholesale_qty, actual_yield_qty')
          .eq('bakery_id', activeBakeryId)
          .eq('bake_day_id', day.id),
        supabase
          .from('bowl_checklists')
          .select(
            'id, mother_dough_id, branch_sku_id, bowl_index, ingredient_line_key, checked, checked_at'
          )
          .eq('bakery_id', activeBakeryId)
          .eq('bake_day_id', day.id),
      ]);

      if (itemsRes.error) throw new Error(itemsRes.error.message);
      if (checkRes.error) throw new Error(checkRes.error.message);

      const nextQty: Record<string, BakeDayQtyDraft> = {};
      for (const row of itemsRes.data ?? []) {
        nextQty[row.sku_id] = {
          itemId: row.id,
          retailPar: Number(row.retail_par ?? 0),
          wholesaleQty: Number(row.wholesale_qty ?? 0),
          actualYieldQty:
            row.actual_yield_qty != null ? Number(row.actual_yield_qty) : null,
        };
      }

      const nextChecks: Record<string, ChecklistRecord> = {};
      for (const row of checkRes.data ?? []) {
        const key = makeChecklistKey(
          row.mother_dough_id,
          row.branch_sku_id ?? null,
          Number(row.bowl_index ?? 1),
          row.ingredient_line_key
        );
        nextChecks[key] = {
          id: row.id,
          checked: Boolean(row.checked),
          checkedAt: row.checked_at ?? null,
        };
      }

      setActiveBakeDayId(day.id);
      setBakeDate(day.bakeDate);
      setBakeDayStatus(day.status);
      setAmbientTempF(day.ambientTempF);
      setFlourTempF(day.flourTempF);
      setTapWaterTempF(day.tapWaterTempF);
      setGroupBowlsByBranch(day.groupBowlsByBranch);
      setQtyBySkuId(nextQty);
      setChecklists(nextChecks);
      setHasUnsaved(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load bake day.'
      );
    } finally {
      setLoadingDay(false);
    }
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
        setUserId(userData.user?.id ?? null);

        if (bakeryErr || !resolvedBakeryId) {
          throw new Error(
            bakeryErr?.message ||
              'Could not load your bakery workspace. Please sign in at /login.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        // Check plan tier first so Free/Cottage accounts skip heavy planner queries
        const { data: bakeryRow, error: tierErr } = await supabase
          .from('bakeries')
          .select('subscription_tier, subscription_status')
          .eq('id', activeBakeryId)
          .maybeSingle();

        if (!active) return;
        if (tierErr) throw new Error(tierErr.message);

        const tier = getEffectiveTier(
          bakeryRow?.subscription_tier,
          bakeryRow?.subscription_status
        );
        setEffectiveTier(tier);

        if (!hasFeatureAccess(tier, 'planner')) {
          return;
        }

        const [
          ingRes,
          doughRes,
          skusRes,
          addRes,
          subRes,
          subLinesRes,
          equipRes,
          daysRes,
        ] = await Promise.all([
          supabase
            .from('ingredients')
            .select(
              'id, name_en, name_es, storage_zone, is_flour, hydration_pct, allergens'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('mother_doughs')
            .select(
              'id, name_en, name_es, dough_type, target_ddt_f, default_unit_weight_g, uses_levain, levain_hydration_pct, levain_seed_pct, levain_scrape_buffer_pct, round_up_whole_patons, paton_dough_weight_g, paton_butter_weight_g, trim_scrap_pct'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('skus')
            .select(
              'id, mother_dough_id, name_en, name_es, unit_raw_weight_g, bake_loss_pct, units_per_paton, is_scrap_sink, oven_units_per_load, rack_units_per_pan, active'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sku_additions')
            .select(
              'id, sku_id, ingredient_id, sub_recipe_id, calc_mode, amount, stage, prep_offset_days, sort_order'
            )
            .eq('bakery_id', activeBakeryId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('sub_recipes')
            .select('id, name_en, name_es, prep_offset_days, yield_weight_g')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sub_recipe_lines')
            .select('sub_recipe_id, ingredient_id, weight_g, sort_order')
            .eq('bakery_id', activeBakeryId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('equipment_profiles')
            .select(
              'id, name, equipment_type, max_bowl_capacity_kg, default_friction_factor_f'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name', { ascending: true }),
          supabase
            .from('bake_days')
            .select(
              'id, bake_date, ambient_temp_f, flour_temp_f, tap_water_temp_f, group_bowls_by_branch, status'
            )
            .eq('bakery_id', activeBakeryId)
            .order('bake_date', { ascending: false })
            .range(0, BAKE_DAYS_PAGE_SIZE),
        ]);

        if (!active) return;

        const firstErr =
          ingRes.error ||
          doughRes.error ||
          skusRes.error ||
          addRes.error ||
          subRes.error ||
          subLinesRes.error ||
          equipRes.error ||
          daysRes.error;

        if (firstErr) throw new Error(firstErr.message);

        const loadedIngredients: IngredientRecord[] = (ingRes.data ?? []).map(
          (row) => {
            const nameLower = String(row.name_en ?? '').toLowerCase();
            return {
              id: row.id,
              nameEn: row.name_en,
              nameEs: row.name_es ?? null,
              storageZone: normalizeStorageZone(row.storage_zone),
              isFlour: Boolean(row.is_flour),
              hydrationPct: Number(row.hydration_pct ?? 0),
              isWater: nameLower.includes('water'),
              isLevain:
                nameLower.includes('levain') || nameLower.includes('starter'),
              allergens: Array.isArray(row.allergens) ? row.allergens : [],
            };
          }
        );

        const doughs = doughRes.data ?? [];
        const defaultWeightByDoughId = new Map<string, number>();
        for (const d of doughs) {
          const w = Number(d.default_unit_weight_g ?? 0);
          if (w > 0) defaultWeightByDoughId.set(d.id, w);
        }

        const linesByDough = new Map<string, MotherDoughLineRecord[]>();

        if (doughs.length > 0) {
          const doughIds = doughs.map((d) => d.id);
          const { data: linesData, error: linesErr } = await supabase
            .from('mother_dough_lines')
            .select(
              'mother_dough_id, bakers_pct, stage, sort_order, ingredients(id)'
            )
            .in('mother_dough_id', doughIds)
            .order('sort_order', { ascending: true });

          if (!active) return;
          if (linesErr) throw new Error(linesErr.message);

          for (const row of linesData ?? []) {
            const ing = row.ingredients as unknown as { id: string } | null;
            if (!ing) continue;
            const list = linesByDough.get(row.mother_dough_id) ?? [];
            list.push({
              ingredientId: ing.id,
              bakersPct: Number(row.bakers_pct ?? 0),
              stage: normalizeStage(row.stage),
              prepOffsetDays: 0,
            });
            linesByDough.set(row.mother_dough_id, list);
          }
        }

        const loadedFormulas: MotherDoughRecord[] = doughs.map((d) => {
          const lines = linesByDough.get(d.id) ?? [];
          return {
            id: d.id,
            nameEn: d.name_en,
            nameEs: d.name_es ?? null,
            doughType: normalizeDoughType(d.dough_type),
            targetDdtF: Number(d.target_ddt_f ?? 76),
            usesLevain:
              d.uses_levain != null
                ? Boolean(d.uses_levain)
                : lines.some((l) => l.stage === 'levain'),
            levainHydrationPct: Number(d.levain_hydration_pct ?? 100),
            levainSeedPct: Number(d.levain_seed_pct ?? 20),
            levainScrapeBufferPct: Number(d.levain_scrape_buffer_pct ?? 10),
            roundUpWholePatons: Boolean(d.round_up_whole_patons),
            patonDoughWeightG:
              d.paton_dough_weight_g != null
                ? Number(d.paton_dough_weight_g)
                : null,
            patonButterWeightG:
              d.paton_butter_weight_g != null
                ? Number(d.paton_butter_weight_g)
                : null,
            trimScrapPct: Number(d.trim_scrap_pct ?? 0),
            lines,
          };
        });

        const subLinesBySub = new Map<string, SubRecipeLineRecord[]>();
        for (const row of subLinesRes.data ?? []) {
          const list = subLinesBySub.get(row.sub_recipe_id) ?? [];
          list.push({
            ingredientId: row.ingredient_id,
            weightG: Number(row.weight_g ?? 0),
          });
          subLinesBySub.set(row.sub_recipe_id, list);
        }

        const loadedSubs: SubRecipeRecord[] = (subRes.data ?? []).map((s) => ({
          id: s.id,
          nameEn: s.name_en,
          nameEs: s.name_es ?? null,
          prepOffsetDays: Math.abs(Number(s.prep_offset_days ?? 0)),
          yieldWeightG: Number(s.yield_weight_g ?? 0),
          lines: subLinesBySub.get(s.id) ?? [],
        }));

        const additionsBySku = new Map<string, SkuAdditionRecord[]>();
        for (const row of addRes.data ?? []) {
          const list = additionsBySku.get(row.sku_id) ?? [];
          list.push({
            id: row.id,
            ingredientId: row.ingredient_id ?? null,
            subRecipeId: row.sub_recipe_id ?? null,
            calcMode: normalizeCalcMode(row.calc_mode),
            amount: Number(row.amount ?? 0),
            stage: normalizeAdditionStage(row.stage),
            prepOffsetDays: Math.abs(Number(row.prep_offset_days ?? 0)),
          });
          additionsBySku.set(row.sku_id, list);
        }

        const activeDbSkus = (skusRes.data ?? []).filter(
          (s) => s.active !== false
        );
        const doughIdsWithSku = new Set(
          activeDbSkus.map((s) => s.mother_dough_id)
        );

        const loadedSkus: PlannerSku[] = activeDbSkus.map((s) => ({
          id: s.id,
          motherDoughId: s.mother_dough_id,
          nameEn: s.name_en,
          nameEs: s.name_es ?? null,
          unitRawWeightG: Number(
            s.unit_raw_weight_g ??
              defaultWeightByDoughId.get(s.mother_dough_id) ??
              900
          ),
          bakeLossPct: Number(s.bake_loss_pct ?? 12),
          unitsPerPaton:
            s.units_per_paton != null ? Number(s.units_per_paton) : null,
          isScrapSink: Boolean(s.is_scrap_sink),
          ovenUnitsPerLoad: Number(s.oven_units_per_load ?? 1),
          rackUnitsPerPan: Number(s.rack_units_per_pan ?? 1),
          additions: additionsBySku.get(s.id) ?? [],
          isDraft: false,
        }));

        for (const f of loadedFormulas) {
          if (doughIdsWithSku.has(f.id)) continue;
          loadedSkus.push({
            id: `draft_sku_${f.id}`,
            motherDoughId: f.id,
            nameEn: f.nameEn,
            nameEs: f.nameEs ?? null,
            unitRawWeightG: defaultWeightByDoughId.get(f.id) ?? 900,
            bakeLossPct: 12,
            unitsPerPaton: null,
            isScrapSink: false,
            ovenUnitsPerLoad: 1,
            rackUnitsPerPan: 1,
            additions: [],
            isDraft: true,
          });
        }

        const loadedMixers: EquipmentMixer[] = (equipRes.data ?? [])
          .filter((e) => Number(e.max_bowl_capacity_kg ?? 0) > 0)
          .map((e) => ({
            id: e.id,
            name: e.name,
            maxBowlCapacityKg: Number(e.max_bowl_capacity_kg ?? 50),
            defaultFrictionFactorF: Number(e.default_friction_factor_f ?? 24),
          }));

        const rawDays = daysRes.data ?? [];
        const hasMore = rawDays.length > BAKE_DAYS_PAGE_SIZE;
        const pageDays = hasMore
          ? rawDays.slice(0, BAKE_DAYS_PAGE_SIZE)
          : rawDays;

        const loadedDays: SavedBakeDay[] = pageDays.map((d) => ({
          id: d.id,
          bakeDate: d.bake_date,
          ambientTempF: Number(d.ambient_temp_f ?? 72),
          flourTempF: Number(d.flour_temp_f ?? 70),
          tapWaterTempF: Number(d.tap_water_temp_f ?? 60),
          groupBowlsByBranch: Boolean(d.group_bowls_by_branch),
          status: normalizeStatus(d.status),
        }));

        setIngredients(loadedIngredients);
        setFormulas(loadedFormulas);
        setSubRecipes(loadedSubs);
        setSkus(loadedSkus);
        setMixers(loadedMixers);
        setSavedBakeDays(loadedDays);
        setHasMoreBakeDays(hasMore);

        if (loadedMixers.length > 0) {
          setSelectedMixerId(loadedMixers[0].id);
          setMaxMixerKg(loadedMixers[0].maxBowlCapacityKg);
          setFrictionFactorF(loadedMixers[0].defaultFrictionFactorF);
        }

        if (loadedDays.length > 0) {
          await loadBakeDayDetails(activeBakeryId, loadedDays[0]);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load bake planner.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAll();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const handleLoadOlderBakeDays = async () => {
    if (!bakeryId || !canUsePlanner || loadingMoreDays) return;
    setLoadingMoreDays(true);
    setError(null);

    try {
      const start = savedBakeDays.length;
      const { data, error: moreErr } = await supabase
        .from('bake_days')
        .select(
          'id, bake_date, ambient_temp_f, flour_temp_f, tap_water_temp_f, group_bowls_by_branch, status'
        )
        .eq('bakery_id', bakeryId)
        .order('bake_date', { ascending: false })
        .range(start, start + BAKE_DAYS_PAGE_SIZE);

      if (moreErr) throw new Error(moreErr.message);

      const rows = data ?? [];
      const more = rows.length > BAKE_DAYS_PAGE_SIZE;
      const page = more ? rows.slice(0, BAKE_DAYS_PAGE_SIZE) : rows;

      const mapped: SavedBakeDay[] = page.map((d) => ({
        id: d.id,
        bakeDate: d.bake_date,
        ambientTempF: Number(d.ambient_temp_f ?? 72),
        flourTempF: Number(d.flour_temp_f ?? 70),
        tapWaterTempF: Number(d.tap_water_temp_f ?? 60),
        groupBowlsByBranch: Boolean(d.group_bowls_by_branch),
        status: normalizeStatus(d.status),
      }));

      setSavedBakeDays((prev) => {
        const seen = new Set(prev.map((d) => d.id));
        const merged = [...prev, ...mapped.filter((d) => !seen.has(d.id))];
        return merged.sort((a, b) => b.bakeDate.localeCompare(a.bakeDate));
      });
      setHasMoreBakeDays(more);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load older bake days.'
      );
    } finally {
      setLoadingMoreDays(false);
    }
  };

  const ingredientsById = useMemo(() => {
    const map: Record<string, IngredientRecord> = {};
    for (const ing of ingredients) map[ing.id] = ing;
    return map;
  }, [ingredients]);

  const formulasById = useMemo(() => {
    const map: Record<string, MotherDoughRecord> = {};
    for (const f of formulas) map[f.id] = f;
    return map;
  }, [formulas]);

  const subRecipesById = useMemo(() => {
    const map: Record<string, SubRecipeRecord> = {};
    for (const s of subRecipes) map[s.id] = s;
    return map;
  }, [subRecipes]);

  // Master Bake Day Plan computation
  const plan = useMemo(() => {
    const maxBowlG = Math.max(1, maxMixerKg) * 1000;

    const groups = new Map<
      string,
      {
        motherDough: MotherDoughRecord;
        branchSkuId: string | null;
        title: string;
        totalDoughG: number;
        skuLabels: string[];
      }
    >();

    let totalRetailUnits = 0;
    let totalWholesaleUnits = 0;
    let totalActualUnits = 0;
    let hasAnyActuals = false;

    const masterPullMap = new Map<
      string,
      {
        ingredientId: string;
        nameEn: string;
        storageZone: StorageZone;
        totalWeightG: number;
      }
    >();

    const subRecipePullMap = new Map<
      string,
      {
        subRecipeId: string;
        nameEn: string;
        prepOffsetDays: number;
        totalWeightG: number;
        batchesNeeded: number;
      }
    >();

    const rawAdditionsPullMap = new Map<
      string,
      {
        key: string;
        nameEn: string;
        stage: AdditionStage;
        prepOffsetDays: number;
        totalWeightG: number;
      }
    >();

    const addMasterIngredient = (ingredientId: string, weightG: number) => {
      if (weightG <= 0) return;
      const ing = ingredientsById[ingredientId];
      if (!ing) return;
      const existing = masterPullMap.get(ingredientId);
      if (existing) {
        existing.totalWeightG += weightG;
      } else {
        masterPullMap.set(ingredientId, {
          ingredientId,
          nameEn: ing.nameEn,
          storageZone: ing.storageZone,
          totalWeightG: weightG,
        });
      }
    };

    for (const sku of skus) {
      const q = qtyBySkuId[sku.id] ?? {
        retailPar: 0,
        wholesaleQty: 0,
        actualYieldQty: null,
      };
      const retail = Math.max(0, Math.round(q.retailPar));
      const wholesale = Math.max(0, Math.round(q.wholesaleQty));
      const units = retail + wholesale;

      if (q.actualYieldQty !== null) {
        hasAnyActuals = true;
        totalActualUnits += Math.max(0, Math.round(q.actualYieldQty));
      }

      if (units <= 0) continue;

      const motherDough = formulasById[sku.motherDoughId];
      if (
        !motherDough ||
        motherDough.lines.length === 0 ||
        !motherDough.lines.some((l) => l.bakersPct > 0)
      ) {
        continue;
      }

      totalRetailUnits += retail;
      totalWholesaleUnits += wholesale;

      const req = calculateSkuDoughRequirement(sku, units);
      const groupKey = groupBowlsByBranch
        ? `${motherDough.id}::${sku.id}`
        : motherDough.id;

      const existingGroup = groups.get(groupKey);
      if (existingGroup) {
        existingGroup.totalDoughG += req.baseDoughRequiredG;
        existingGroup.skuLabels.push(`${sku.nameEn} (${units})`);
      } else {
        groups.set(groupKey, {
          motherDough,
          branchSkuId: groupBowlsByBranch && !sku.isDraft ? sku.id : null,
          title: groupBowlsByBranch
            ? `${sku.nameEn} — ${motherDough.nameEn}`
            : motherDough.nameEn,
          totalDoughG: req.baseDoughRequiredG,
          skuLabels: [`${sku.nameEn} (${units})`],
        });
      }

      for (const add of sku.additions) {
        const addWeightG =
          add.calcMode === 'pct_of_base_dough'
            ? req.baseDoughRequiredG * (add.amount / 100)
            : add.amount * units;
        if (addWeightG <= 0) continue;

        if (add.ingredientId) {
          addMasterIngredient(add.ingredientId, addWeightG);
          const ing = ingredientsById[add.ingredientId];
          const key = `${add.ingredientId}::${add.stage}`;
          const prev = rawAdditionsPullMap.get(key);
          if (prev) {
            prev.totalWeightG += addWeightG;
          } else {
            rawAdditionsPullMap.set(key, {
              key,
              nameEn: ing?.nameEn ?? 'Unknown Ingredient',
              stage: add.stage,
              prepOffsetDays: add.prepOffsetDays,
              totalWeightG: addWeightG,
            });
          }
        } else if (add.subRecipeId && subRecipesById[add.subRecipeId]) {
          const sub = subRecipesById[add.subRecipeId];
          const prev = subRecipePullMap.get(sub.id);
          const nextTotal = (prev?.totalWeightG ?? 0) + addWeightG;
          subRecipePullMap.set(sub.id, {
            subRecipeId: sub.id,
            nameEn: sub.nameEn,
            prepOffsetDays: Math.max(add.prepOffsetDays, sub.prepOffsetDays),
            totalWeightG: nextTotal,
            batchesNeeded:
              sub.yieldWeightG > 0 ? nextTotal / sub.yieldWeightG : 0,
          });

          if (sub.yieldWeightG > 0) {
            const scale = addWeightG / sub.yieldWeightG;
            for (const sl of sub.lines) {
              addMasterIngredient(sl.ingredientId, sl.weightG * scale);
            }
          }
        }
      }
    }

    const bowlPlans: BowlPlan[] = [];
    let totalLevainNeededG = 0;

    for (const [groupKey, group] of groups.entries()) {
      const scaledTotal = scaleMotherDough(
        group.motherDough,
        ingredientsById,
        group.totalDoughG
      );

      for (const line of scaledTotal.lines) {
        addMasterIngredient(line.ingredientId, line.weightG);
        const ing = ingredientsById[line.ingredientId];
        const formulaLine = group.motherDough.lines.find(
          (fl) => fl.ingredientId === line.ingredientId
        );
        if (formulaLine?.stage === 'levain' || ing?.isLevain) {
          totalLevainNeededG += line.weightG;
        }
      }

      const bowlCount = Math.max(1, Math.ceil(group.totalDoughG / maxBowlG));
      const doughPerBowlG = group.totalDoughG / bowlCount;

      const scaledPerBowl = scaleMotherDough(
        group.motherDough,
        ingredientsById,
        doughPerBowlG
      );

      const usesLevain = group.motherDough.usesLevain;
      const requiredWaterTempF = usesLevain
        ? 4 * group.motherDough.targetDdtF -
          ambientTempF -
          flourTempF -
          ambientTempF -
          frictionFactorF
        : 3 * group.motherDough.targetDdtF -
          ambientTempF -
          flourTempF -
          frictionFactorF;

      bowlPlans.push({
        groupKey,
        title: group.title,
        motherDoughId: group.motherDough.id,
        branchSkuId: group.branchSkuId,
        targetDdtF: group.motherDough.targetDdtF,
        usesLevain,
        requiredWaterTempF: roundTo(requiredWaterTempF, 1),
        totalDoughG: roundTo(group.totalDoughG, 1),
        bowlCount,
        doughPerBowlG: roundTo(doughPerBowlG, 1),
        skuSummary: group.skuLabels.join(' · '),
        perBowlLines: scaledPerBowl.lines.map((line) => {
          const ing = ingredientsById[line.ingredientId];
          const fl = group.motherDough.lines.find(
            (l) => l.ingredientId === line.ingredientId
          );
          return {
            lineKey: `${fl?.stage ?? 'base_mix'}:${line.ingredientId}`,
            ingredientId: line.ingredientId,
            nameEn: ing?.nameEn ?? 'Unknown Ingredient',
            nameEs: ing?.nameEs ?? null,
            stage: fl?.stage ?? 'base_mix',
            weightG: roundTo(line.weightG, 1),
          };
        }),
      });
    }

    let levainBuild: {
      neededG: number;
      totalBuildG: number;
      flourG: number;
      waterG: number;
      seedG: number;
    } | null = null;

    if (totalLevainNeededG > 0) {
      const totalBuildG =
        totalLevainNeededG * (1 + Math.max(0, levainBufferPct) / 100);
      const flourG = totalBuildG / (1 + 1 + 0.2);
      const waterG = flourG;
      const seedG = flourG * 0.2;
      levainBuild = {
        neededG: roundTo(totalLevainNeededG, 1),
        totalBuildG: roundTo(totalBuildG, 1),
        flourG: roundTo(flourG, 1),
        waterG: roundTo(waterG, 1),
        seedG: roundTo(seedG, 1),
      };
    }

    const totalDoughWeightG = bowlPlans.reduce((s, b) => s + b.totalDoughG, 0);
    const totalBowls = bowlPlans.reduce((s, b) => s + b.bowlCount, 0);

    const masterPull = Array.from(masterPullMap.values()).sort((a, b) => {
      if (a.storageZone !== b.storageZone) {
        return a.storageZone.localeCompare(b.storageZone);
      }
      return b.totalWeightG - a.totalWeightG;
    });

    const subRecipePull = Array.from(subRecipePullMap.values()).sort(
      (a, b) => b.prepOffsetDays - a.prepOffsetDays
    );

    const rawAdditionsPull = Array.from(rawAdditionsPullMap.values()).sort(
      (a, b) => b.prepOffsetDays - a.prepOffsetDays
    );

    return {
      totalRetailUnits,
      totalWholesaleUnits,
      totalUnits: totalRetailUnits + totalWholesaleUnits,
      totalActualUnits,
      hasAnyActuals,
      totalDoughWeightG: roundTo(totalDoughWeightG, 1),
      totalBowls,
      bowlPlans,
      levainBuild,
      masterPull,
      subRecipePull,
      rawAdditionsPull,
    };
  }, [
    skus,
    qtyBySkuId,
    formulasById,
    ingredientsById,
    subRecipesById,
    maxMixerKg,
    groupBowlsByBranch,
    ambientTempF,
    flourTempF,
    frictionFactorF,
    levainBufferPct,
  ]);

  const handleStartNewBakeDay = () => {
    setActiveBakeDayId(null);
    setBakeDate(new Date().toISOString().slice(0, 10));
    setBakeDayStatus('planned');
    setQtyBySkuId({});
    setChecklists({});
    setHasUnsaved(false);
    setStatusMsg(null);
    setError(null);
  };

  const handleSelectSavedDay = async (dayId: string) => {
    if (!bakeryId) return;
    const found = savedBakeDays.find((d) => d.id === dayId);
    if (!found) return;
    await loadBakeDayDetails(bakeryId, found);
  };

  const handleUpdateQty = (
    skuId: string,
    patch: Partial<BakeDayQtyDraft>
  ) => {
    setQtyBySkuId((prev) => ({
      ...prev,
      [skuId]: {
        ...(prev[skuId] ?? {
          retailPar: 0,
          wholesaleQty: 0,
          actualYieldQty: null,
        }),
        ...patch,
      },
    }));
    setHasUnsaved(true);
    setStatusMsg(null);
  };

  const handleUpdateSkuWeight = (skuId: string, nextWeightG: number) => {
    const cleanWeight = Math.max(1, roundTo(nextWeightG, 1));
    setSkus((prev) =>
      prev.map((s) =>
        s.id === skuId ? { ...s, unitRawWeightG: cleanWeight } : s
      )
    );
    setDirtySkuWeightIds((prev) => ({ ...prev, [skuId]: true }));
    setHasUnsaved(true);
    setStatusMsg(null);
  };

  const handleSaveBakeDay = async () => {
    if (!bakeryId || !canUsePlanner) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const effectiveBakeDate =
        bakeDate || new Date().toISOString().slice(0, 10);

      // 1. Ensure any planned draft SKU has a real row in `skus`, and persist edited weights
      const draftIdToRealId = new Map<string, string>();
      const nextSkus: PlannerSku[] = [];

      for (const sku of skus) {
        const q = qtyBySkuId[sku.id] ?? {
          retailPar: 0,
          wholesaleQty: 0,
          actualYieldQty: null,
        };
        const hasUnits =
          q.retailPar + q.wholesaleQty > 0 ||
          (q.actualYieldQty !== null && q.actualYieldQty > 0);
        const cleanWeight = Math.max(1, roundTo(sku.unitRawWeightG, 1));

        if (sku.isDraft && hasUnits) {
          const { data: insertedSku, error: skuInsErr } = await supabase
            .from('skus')
            .insert({
              bakery_id: bakeryId,
              mother_dough_id: sku.motherDoughId,
              name_en: sku.nameEn,
              name_es: sku.nameEs ?? null,
              unit_raw_weight_g: cleanWeight,
              bake_loss_pct: sku.bakeLossPct,
              is_scrap_sink: false,
              oven_units_per_load: 1,
              rack_units_per_pan: 1,
              active: true,
            })
            .select('id')
            .single();

          if (skuInsErr || !insertedSku) {
            throw new Error(
              skuInsErr?.message || `Failed to create SKU for ${sku.nameEn}`
            );
          }

          draftIdToRealId.set(sku.id, insertedSku.id);
          nextSkus.push({
            ...sku,
            id: insertedSku.id,
            unitRawWeightG: cleanWeight,
            isDraft: false,
          });
        } else {
          if (dirtySkuWeightIds[sku.id]) {
            if (sku.isDraft) {
              const { error: wtErr } = await supabase
                .from('mother_doughs')
                .update({
                  default_unit_weight_g: cleanWeight,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', sku.motherDoughId)
                .eq('bakery_id', bakeryId);
              if (wtErr) throw new Error(wtErr.message);
            } else {
              const { error: wtErr } = await supabase
                .from('skus')
                .update({ unit_raw_weight_g: cleanWeight })
                .eq('id', sku.id)
                .eq('bakery_id', bakeryId);
              if (wtErr) throw new Error(wtErr.message);
            }
          }
          nextSkus.push({ ...sku, unitRawWeightG: cleanWeight });
        }
      }

      // 2. Insert or update `bake_days`
      let savedDayId = activeBakeDayId;
      const dayPayload = {
        bake_date: effectiveBakeDate,
        ambient_temp_f: ambientTempF,
        flour_temp_f: flourTempF,
        tap_water_temp_f: tapWaterTempF,
        group_bowls_by_branch: groupBowlsByBranch,
        status: bakeDayStatus,
      };

      if (savedDayId) {
        const { error: updErr } = await supabase
          .from('bake_days')
          .update(dayPayload)
          .eq('id', savedDayId)
          .eq('bakery_id', bakeryId);

        if (updErr) {
          throw new Error(updErr.message || 'Failed to update bake day.');
        }
      } else {
        const { data: insDay, error: insErr } = await supabase
          .from('bake_days')
          .insert({
            bakery_id: bakeryId,
            ...dayPayload,
          })
          .select('id')
          .single();

        if (insErr || !insDay) {
          throw new Error(insErr?.message || 'Failed to save new bake day.');
        }
        savedDayId = insDay.id;
      }

      // 3. Safe diff sync for `bake_day_items` (avoids delete-all race condition)
      const { data: existingRows, error: existingErr } = await supabase
        .from('bake_day_items')
        .select('id, sku_id')
        .eq('bakery_id', bakeryId)
        .eq('bake_day_id', savedDayId);

      if (existingErr) throw new Error(existingErr.message);

      const existingIdBySku = new Map<string, string>(
        (existingRows ?? []).map((r) => [r.sku_id, r.id])
      );

      const remappedQty: Record<string, BakeDayQtyDraft> = {};
      const rowsToInsert: Array<{
        bakery_id: string;
        bake_day_id: string;
        sku_id: string;
        retail_par: number;
        wholesale_qty: number;
        actual_yield_qty: number | null;
      }> = [];
      const rowsToUpdate: Array<{
        id: string;
        sku_id: string;
        retail_par: number;
        wholesale_qty: number;
        actual_yield_qty: number | null;
      }> = [];
      const idsToDelete: string[] = [];

      for (const [oldSkuId, q] of Object.entries(qtyBySkuId)) {
        const realSkuId = draftIdToRealId.get(oldSkuId) ?? oldSkuId;
        const retail = Math.max(0, Math.round(q.retailPar));
        const wholesale = Math.max(0, Math.round(q.wholesaleQty));
        const actual =
          q.actualYieldQty !== null
            ? Math.max(0, Math.round(q.actualYieldQty))
            : null;

        const existingId = existingIdBySku.get(realSkuId) ?? q.itemId;
        const hasValues = retail + wholesale > 0 || actual !== null;

        remappedQty[realSkuId] = {
          itemId: existingId,
          retailPar: retail,
          wholesaleQty: wholesale,
          actualYieldQty: actual,
        };

        if (realSkuId.startsWith('draft_sku_')) continue;

        if (hasValues) {
          if (existingId) {
            rowsToUpdate.push({
              id: existingId,
              sku_id: realSkuId,
              retail_par: retail,
              wholesale_qty: wholesale,
              actual_yield_qty: actual,
            });
          } else {
            rowsToInsert.push({
              bakery_id: bakeryId,
              bake_day_id: savedDayId!,
              sku_id: realSkuId,
              retail_par: retail,
              wholesale_qty: wholesale,
              actual_yield_qty: actual,
            });
          }
        } else if (existingId) {
          idsToDelete.push(existingId);
        }
      }

      if (idsToDelete.length > 0) {
        const { error: delErr } = await supabase
          .from('bake_day_items')
          .delete()
          .in('id', idsToDelete)
          .eq('bakery_id', bakeryId);
        if (delErr) throw new Error(delErr.message);
      }

      if (rowsToUpdate.length > 0) {
        const { error: updItemsErr } = await supabase
          .from('bake_day_items')
          .upsert(
            rowsToUpdate.map((r) => ({
              id: r.id,
              bakery_id: bakeryId,
              bake_day_id: savedDayId!,
              sku_id: r.sku_id,
              retail_par: r.retail_par,
              wholesale_qty: r.wholesale_qty,
              actual_yield_qty: r.actual_yield_qty,
            })),
            { onConflict: 'id' }
          );
        if (updItemsErr) throw new Error(updItemsErr.message);
      }

      if (rowsToInsert.length > 0) {
        const { data: insertedItems, error: insItemsErr } = await supabase
          .from('bake_day_items')
          .insert(rowsToInsert)
          .select('id, sku_id');
        if (insItemsErr) throw new Error(insItemsErr.message);
        for (const row of insertedItems ?? []) {
          if (remappedQty[row.sku_id]) {
            remappedQty[row.sku_id].itemId = row.id;
          }
        }
      }

      const savedRecord: SavedBakeDay = {
        id: savedDayId!,
        bakeDate: effectiveBakeDate,
        ambientTempF,
        flourTempF,
        tapWaterTempF,
        groupBowlsByBranch,
        status: bakeDayStatus,
      };

      setBakeDate(effectiveBakeDate);
      setSkus(nextSkus);
      setDirtySkuWeightIds({});
      setQtyBySkuId(remappedQty);
      setActiveBakeDayId(savedDayId);
      setSavedBakeDays((prev) => {
        const exists = prev.some((d) => d.id === savedRecord.id);
        const list = exists
          ? prev.map((d) => (d.id === savedRecord.id ? savedRecord : d))
          : [savedRecord, ...prev];
        return list.sort((a, b) => b.bakeDate.localeCompare(a.bakeDate));
      });
      setHasUnsaved(false);
      setStatusMsg(
        `Bake Day (${effectiveBakeDate} · ${formatStatusLabel(
          bakeDayStatus
        )}) saved! Live bowl checkboxes, product weights, and actuals are synced.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save bake day.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleChecklist = async (params: {
    motherDoughId: string;
    branchSkuId: string | null;
    bowlIndex: number;
    ingredientLineKey: string;
  }) => {
    if (!canUsePlanner) return;

    const key = makeChecklistKey(
      params.motherDoughId,
      params.branchSkuId,
      params.bowlIndex,
      params.ingredientLineKey
    );
    const existing = checklists[key];
    const nextChecked = !(existing?.checked ?? false);
    const nowIso = nextChecked ? new Date().toISOString() : null;

    setChecklists((prev) => ({
      ...prev,
      [key]: {
        id: existing?.id ?? '',
        checked: nextChecked,
        checkedAt: nowIso,
      },
    }));

    if (!bakeryId || !activeBakeDayId) {
      return;
    }

    try {
      if (existing?.id) {
        const { error: updErr } = await supabase
          .from('bowl_checklists')
          .update({
            checked: nextChecked,
            checked_at: nowIso,
            checked_by: nextChecked ? userId : null,
          })
          .eq('id', existing.id)
          .eq('bakery_id', bakeryId);

        if (updErr) throw new Error(updErr.message);
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('bowl_checklists')
          .insert({
            bakery_id: bakeryId,
            bake_day_id: activeBakeDayId,
            mother_dough_id: params.motherDoughId,
            branch_sku_id: params.branchSkuId,
            bowl_index: params.bowlIndex,
            ingredient_line_key: params.ingredientLineKey,
            checked: nextChecked,
            checked_at: nowIso,
            checked_by: nextChecked ? userId : null,
          })
          .select('id')
          .single();

        if (insErr || !inserted) {
          throw new Error(insErr?.message || 'Failed to save checklist item.');
        }

        setChecklists((prev) => ({
          ...prev,
          [key]: {
            id: inserted.id,
            checked: nextChecked,
            checkedAt: nowIso,
          },
        }));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to sync bowl checkbox.'
      );
    }
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8 print:bg-white print:text-black print:p-0">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="print:hidden flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-amber-400">
                FlourBench · Bake Day Planner
              </h1>
              {canUsePlanner && activeBakeDayId && (
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    realtimeConnected
                      ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                      : 'bg-stone-900 border-stone-700 text-stone-400'
                  }`}
                >
                  {realtimeConnected ? '● Live Sync' : '○ Connecting...'}
                </span>
              )}
            </div>
            <p className="text-sm text-stone-400">
              Schedule retail &amp; wholesale runs, log post-bake actual yields, and check off bowls live across tablets.
            </p>
          </div>

          {canUsePlanner && (
            <div className="flex flex-wrap items-center gap-2">
              {hasUnsaved && (
                <span className="text-xs text-amber-300">Unsaved changes</span>
              )}
              <button
                type="button"
                onClick={handleStartNewBakeDay}
                className="px-3.5 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-sm font-medium text-stone-200 cursor-pointer"
              >
                + New Bake Day
              </button>
              <button
                type="button"
                onClick={handleSaveBakeDay}
                disabled={loading || saving}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
              >
                {saving
                  ? 'Saving...'
                  : activeBakeDayId
                  ? 'Update Bake Day'
                  : 'Save Bake Day'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-lg bg-stone-100 hover:bg-white text-sm font-semibold text-stone-950 cursor-pointer"
              >
                Print Plan
              </button>
            </div>
          )}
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
            Loading bake planner...
          </div>
        ) : !canUsePlanner ? (
          <UpgradeGate
            requiredTier="retail"
            title="Unlock Bake Day Production Planner & Live Bowl Sync"
            description="Schedule retail pars and wholesale runs, auto-split mixer bowls with DDT water temps, generate overnight levain & master ingredient pulls, and check off bowls live across shared kitchen tablets. Included on the Retail plan."
          />
        ) : (
          <>
            {/* Section 1: Bake Day Controls & Shop Temps */}
            <section className="print:hidden bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-800 pb-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-56">
                    <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                      Saved Bake Days ({savedBakeDays.length}
                      {hasMoreBakeDays ? '+' : ''})
                    </label>
                    <select
                      value={activeBakeDayId ?? ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleSelectSavedDay(e.target.value);
                        } else {
                          handleStartNewBakeDay();
                        }
                      }}
                      disabled={loadingDay}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    >
                      <option value="">-- New Unsaved Bake Day --</option>
                      {savedBakeDays.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.bakeDate} ({formatStatusLabel(d.status)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {hasMoreBakeDays && (
                    <button
                      type="button"
                      onClick={handleLoadOlderBakeDays}
                      disabled={loadingMoreDays}
                      className="px-3 py-1.5 rounded-md bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-xs font-medium text-stone-200 border border-stone-700 cursor-pointer"
                    >
                      {loadingMoreDays ? 'Loading...' : 'Load Older'}
                    </button>
                  )}

                  <div className="w-40">
                    <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                      Bake Date
                    </label>
                    <input
                      type="date"
                      value={bakeDate}
                      onChange={(e) => {
                        setBakeDate(e.target.value);
                        setHasUnsaved(true);
                      }}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    />
                  </div>

                  <div className="w-40">
                    <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                      Status
                    </label>
                    <select
                      value={bakeDayStatus}
                      onChange={(e) => {
                        setBakeDayStatus(normalizeStatus(e.target.value));
                        setHasUnsaved(true);
                      }}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    >
                      <option value="planned">Planned</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-stone-300 pb-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={groupBowlsByBranch}
                    onChange={(e) => {
                      setGroupBowlsByBranch(e.target.checked);
                      setHasUnsaved(true);
                    }}
                    className="accent-amber-500"
                  />
                  Split bowls separately by SKU branch
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Ambient Temp
                  </label>
                  <DecimalInput
                    suffix="°F"
                    value={ambientTempF}
                    onChange={(v) => {
                      setAmbientTempF(v);
                      setHasUnsaved(true);
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Flour Temp
                  </label>
                  <DecimalInput
                    suffix="°F"
                    value={flourTempF}
                    onChange={(v) => {
                      setFlourTempF(v);
                      setHasUnsaved(true);
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Tap Water Temp
                  </label>
                  <DecimalInput
                    suffix="°F"
                    value={tapWaterTempF}
                    onChange={(v) => {
                      setTapWaterTempF(v);
                      setHasUnsaved(true);
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Max Mixer Cap.
                  </label>
                  <DecimalInput
                    min={1}
                    suffix="kg"
                    value={maxMixerKg}
                    onChange={setMaxMixerKg}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Mixer Friction
                  </label>
                  <DecimalInput
                    suffix="°F"
                    value={frictionFactorF}
                    onChange={setFrictionFactorF}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Levain Buffer
                  </label>
                  <DecimalInput
                    suffix="%"
                    value={levainBufferPct}
                    onChange={setLevainBufferPct}
                  />
                </div>
              </div>

              {mixers.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-stone-400">
                  <span>Load Equipment Profile:</span>
                  <select
                    value={selectedMixerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedMixerId(id);
                      const m = mixers.find((x) => x.id === id);
                      if (m) {
                        setMaxMixerKg(m.maxBowlCapacityKg);
                        setFrictionFactorF(m.defaultFrictionFactorF);
                      }
                    }}
                    className="rounded bg-stone-950 border border-stone-700 px-2 py-1 text-xs text-stone-200"
                  >
                    {mixers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.maxBowlCapacityKg}kg · Friction{' '}
                        {m.defaultFrictionFactorF}°F)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            {/* Section 2: Production Quantities & Actual Yield Matrix */}
            <section className="print:hidden bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-stone-100">
                  1. Production Schedule &amp; Post-Bake Actuals
                </h2>
                <span className="text-xs text-stone-400">
                  Planned: {plan.totalUnits.toLocaleString()} ({plan.totalRetailUnits}{' '}
                  R · {plan.totalWholesaleUnits} WS)
                  {plan.hasAnyActuals && (
                    <>
                      {' '}
                      · Actual:{' '}
                      <span className="text-emerald-300 font-semibold">
                        {plan.totalActualUnits.toLocaleString()}
                      </span>
                    </>
                  )}{' '}
                  ·{' '}
                  <span className="text-amber-300 font-semibold">
                    {formatWeight(plan.totalDoughWeightG)} dough
                  </span>{' '}
                  ({plan.totalBowls} bowl{plan.totalBowls === 1 ? '' : 's'})
                </span>
              </div>

              {skus.length === 0 ? (
                <p className="text-sm text-stone-400">
                  No formulas or SKUs found yet. Save a formula on the Formula Bench first.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-stone-400 border-b border-stone-800">
                      <tr>
                        <th className="py-2 pr-3">SKU</th>
                        <th className="py-2 px-3">Mother Dough</th>
                        <th className="py-2 px-2 w-28">Unit Wt</th>
                        <th className="py-2 px-2 w-24">Retail Par</th>
                        <th className="py-2 px-2 w-24">Wholesale</th>
                        <th className="py-2 px-2 text-right">Planned</th>
                        <th className="py-2 px-2 w-24">Actual Yield</th>
                        <th className="py-2 px-2 text-right">Variance</th>
                        <th className="py-2 pl-2 text-right">Base Dough</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-800">
                      {skus.map((sku) => {
                        const q = qtyBySkuId[sku.id] ?? {
                          retailPar: 0,
                          wholesaleQty: 0,
                          actualYieldQty: null,
                        };
                        const planned = q.retailPar + q.wholesaleQty;
                        const variance =
                          q.actualYieldQty !== null
                            ? q.actualYieldQty - planned
                            : null;
                        const doughG =
                          planned > 0
                            ? calculateSkuDoughRequirement(sku, planned)
                                .baseDoughRequiredG
                            : 0;
                        const md = formulasById[sku.motherDoughId];

                        return (
                          <tr key={sku.id} className="hover:bg-stone-950/40">
                            <td className="py-2.5 pr-3 font-medium text-stone-100">
                              {sku.nameEn}
                              {sku.additions.length > 0 && (
                                <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-stone-800 text-amber-300">
                                  +{sku.additions.length} add
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-stone-400">
                              {md?.nameEn ?? '—'}
                            </td>
                            <td className="py-2.5 px-2">
                              <DecimalInput
                                min={1}
                                suffix="g"
                                value={sku.unitRawWeightG}
                                onChange={(v) =>
                                  handleUpdateSkuWeight(sku.id, v)
                                }
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <DecimalInput
                                integerOnly
                                value={q.retailPar}
                                onChange={(v) =>
                                  handleUpdateQty(sku.id, { retailPar: v })
                                }
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <DecimalInput
                                integerOnly
                                value={q.wholesaleQty}
                                onChange={(v) =>
                                  handleUpdateQty(sku.id, { wholesaleQty: v })
                                }
                              />
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-stone-100">
                              {planned > 0 ? planned : '—'}
                            </td>
                            <td className="py-2.5 px-2">
                              <OptionalIntInput
                                value={q.actualYieldQty}
                                onChange={(v) =>
                                  handleUpdateQty(sku.id, { actualYieldQty: v })
                                }
                              />
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono text-xs font-semibold ${
                                variance === null
                                  ? 'text-stone-500'
                                  : variance < 0
                                  ? 'text-red-400'
                                  : variance > 0
                                  ? 'text-emerald-400'
                                  : 'text-stone-300'
                              }`}
                            >
                              {variance === null
                                ? '—'
                                : variance > 0
                                ? `+${variance}`
                                : String(variance)}
                            </td>
                            <td className="py-2.5 pl-2 text-right font-mono text-amber-300">
                              {doughG > 0 ? formatWeight(doughG) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Print Header */}
            <div className="hidden print:block border-b-2 border-black pb-3 mb-4">
              <h1 className="text-2xl font-black">
                FlourBench Bake Day Plan · {bakeDate} ({formatStatusLabel(bakeDayStatus)})
              </h1>
              <div className="text-xs mt-1">
                {plan.totalUnits} units ({plan.totalRetailUnits} retail /{' '}
                {plan.totalWholesaleUnits} wholesale) ·{' '}
                {formatWeight(plan.totalDoughWeightG)} total dough ·{' '}
                {plan.totalBowls} bowls · Ambient {ambientTempF}°F / Flour{' '}
                {flourTempF}°F / Tap {tapWaterTempF}°F
              </div>
            </div>

            {plan.totalUnits === 0 ? (
              <div className="p-6 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
                Enter Retail Par or Wholesale quantities above to generate your Overnight Levain Build, Master Ingredient Pull, and Live Bowl Checklists.
              </div>
            ) : (
              <>
                {/* Section 3: Overnight Levain Build */}
                {plan.levainBuild && (
                  <section className="bg-stone-900 border border-amber-500/40 rounded-xl p-5 space-y-3 print:bg-white print:border-2 print:border-black print:rounded-none">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-semibold text-amber-400 print:text-black">
                        2. Overnight Levain Build (100% Hyd · 20% Seed · +
                        {levainBufferPct}% Buffer)
                      </h2>
                      <span className="text-xs text-stone-400 print:text-neutral-700">
                        Required by doughs:{' '}
                        {formatWeight(plan.levainBuild.neededG)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-lg bg-stone-950 border border-stone-800 p-3 print:bg-white print:border-black">
                        <div className="text-xs text-stone-400 print:text-neutral-600">
                          Total Build
                        </div>
                        <div className="text-xl font-bold text-amber-300 print:text-black">
                          {formatWeight(plan.levainBuild.totalBuildG)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-stone-950 border border-stone-800 p-3 print:bg-white print:border-black">
                        <div className="text-xs text-stone-400 print:text-neutral-600">
                          Flour
                        </div>
                        <div className="text-xl font-bold">
                          {formatWeight(plan.levainBuild.flourG)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-stone-950 border border-stone-800 p-3 print:bg-white print:border-black">
                        <div className="text-xs text-stone-400 print:text-neutral-600">
                          Water
                        </div>
                        <div className="text-xl font-bold">
                          {formatWeight(plan.levainBuild.waterG)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-stone-950 border border-stone-800 p-3 print:bg-white print:border-black">
                        <div className="text-xs text-stone-400 print:text-neutral-600">
                          Ripe Seed
                        </div>
                        <div className="text-xl font-bold">
                          {formatWeight(plan.levainBuild.seedG)}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* Section 4: Live Mixer Bowl Splits & Checklists */}
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold text-stone-100 print:text-black">
                      3. Mixer Bowl Splits &amp; Live Checklists
                    </h2>
                    {!activeBakeDayId && (
                      <span className="print:hidden text-xs text-amber-300">
                        Tip: Click &ldquo;Save Bake Day&rdquo; above to sync checkboxes live across tablets.
                      </span>
                    )}
                  </div>

                  <div className="space-y-5">
                    {plan.bowlPlans.map((bp) => {
                      const waterDiff = bp.requiredWaterTempF - tapWaterTempF;
                      const waterHint =
                        waterDiff < -3
                          ? 'Needs ice / chilled water'
                          : waterDiff > 3
                          ? 'Needs warm water'
                          : 'Close to tap temp';

                      return (
                        <div
                          key={bp.groupKey}
                          className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4 print:bg-white print:border-black print:rounded-none"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-800 pb-3 print:border-black">
                            <div>
                              <h3 className="text-base font-bold text-stone-100 print:text-black">
                                {bp.title}
                              </h3>
                              <p className="text-xs text-stone-400 print:text-neutral-700 mt-0.5">
                                {bp.skuSummary}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="px-2.5 py-1 rounded bg-stone-950 border border-stone-800 print:bg-white print:border-black">
                                Total:{' '}
                                <strong className="text-amber-300 print:text-black">
                                  {formatWeight(bp.totalDoughG)}
                                </strong>
                              </span>
                              <span className="px-2.5 py-1 rounded bg-stone-950 border border-stone-800 print:bg-white print:border-black">
                                <strong>{bp.bowlCount}</strong> bowl
                                {bp.bowlCount === 1 ? '' : 's'} ×{' '}
                                <strong>{formatWeight(bp.doughPerBowlG)}</strong>
                              </span>
                              <span className="px-2.5 py-1 rounded bg-stone-950 border border-stone-800 print:bg-white print:border-black">
                                Target DDT {bp.targetDdtF}°F → Mix Water:{' '}
                                <strong className="text-sky-300 print:text-black">
                                  {bp.requiredWaterTempF}°F
                                </strong>{' '}
                                <span className="text-stone-400 print:text-neutral-700">
                                  ({waterHint})
                                </span>
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {Array.from({ length: bp.bowlCount }).map(
                              (_, idx) => {
                                const bowlIndex = idx + 1;
                                const checkedCount = bp.perBowlLines.filter(
                                  (line) =>
                                    checklists[
                                      makeChecklistKey(
                                        bp.motherDoughId,
                                        bp.branchSkuId,
                                        bowlIndex,
                                        line.lineKey
                                      )
                                    ]?.checked
                                ).length;

                                const allDone =
                                  bp.perBowlLines.length > 0 &&
                                  checkedCount === bp.perBowlLines.length;

                                return (
                                  <div
                                    key={bowlIndex}
                                    className={`rounded-lg border p-4 space-y-2.5 print:bg-white print:border-black ${
                                      allDone
                                        ? 'bg-emerald-950/20 border-emerald-700'
                                        : 'bg-stone-950 border-stone-800'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between border-b border-stone-800 pb-2 print:border-neutral-400">
                                      <span className="text-sm font-bold text-stone-100 print:text-black">
                                        Bowl {bowlIndex} of {bp.bowlCount} (
                                        {formatWeight(bp.doughPerBowlG)})
                                      </span>
                                      <span
                                        className={`text-xs font-mono ${
                                          allDone
                                            ? 'text-emerald-400 print:text-black'
                                            : 'text-stone-400 print:text-neutral-700'
                                        }`}
                                      >
                                        {checkedCount}/{bp.perBowlLines.length}{' '}
                                        scaled
                                      </span>
                                    </div>

                                    <div className="space-y-1.5">
                                      {bp.perBowlLines.map((line) => {
                                        const cKey = makeChecklistKey(
                                          bp.motherDoughId,
                                          bp.branchSkuId,
                                          bowlIndex,
                                          line.lineKey
                                        );
                                        const isChecked = Boolean(
                                          checklists[cKey]?.checked
                                        );

                                        return (
                                          <button
                                            key={line.lineKey}
                                            type="button"
                                            onClick={() =>
                                              handleToggleChecklist({
                                                motherDoughId: bp.motherDoughId,
                                                branchSkuId: bp.branchSkuId,
                                                bowlIndex,
                                                ingredientLineKey: line.lineKey,
                                              })
                                            }
                                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-left transition cursor-pointer print:border-0 print:py-1 print:px-0 ${
                                              isChecked
                                                ? 'bg-emerald-950/40 border-emerald-800/70 text-stone-400 line-through print:bg-white print:text-neutral-500'
                                                : 'bg-stone-900 border-stone-800 hover:border-amber-500/50 text-stone-100 print:bg-white print:text-black'
                                            }`}
                                          >
                                            <span className="flex items-center gap-2.5 text-sm">
                                              <span className="text-base leading-none">
                                                {isChecked ? '☑' : '☐'}
                                              </span>
                                              <span>
                                                {line.nameEn}
                                                <span className="ml-1.5 text-[11px] text-stone-500 no-underline">
                                                  ({formatStageLabel(line.stage)}
                                                  )
                                                </span>
                                              </span>
                                            </span>
                                            <span className="font-mono font-bold text-sm text-amber-300 print:text-black">
                                              {formatWeight(line.weightG)}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              }
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Section 5: Sub-Recipe Prep & Master Ingredient Pull */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Sub-Recipes & Additions Pull */}
                  {(plan.subRecipePull.length > 0 ||
                    plan.rawAdditionsPull.length > 0) && (
                    <section className="lg:col-span-5 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4 print:bg-white print:border-black print:rounded-none">
                      <h2 className="text-lg font-semibold text-stone-100 print:text-black">
                        4. Sub-Recipe &amp; Additions Prep Pull
                      </h2>

                      {plan.subRecipePull.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs uppercase tracking-wider text-amber-400 print:text-black font-bold">
                            Sub-Recipes Needed
                          </h3>
                          <div className="divide-y divide-stone-800 print:divide-neutral-300">
                            {plan.subRecipePull.map((sr) => (
                              <div
                                key={sr.subRecipeId}
                                className="py-2 flex items-center justify-between gap-2 text-sm"
                              >
                                <div>
                                  <div className="font-medium">{sr.nameEn}</div>
                                  <div className="text-xs text-stone-400 print:text-neutral-600">
                                    {sr.prepOffsetDays > 0
                                      ? `Prep Day -${sr.prepOffsetDays}`
                                      : 'Bake Day'}{' '}
                                    · {sr.batchesNeeded.toFixed(2)}× batch
                                  </div>
                                </div>
                                <div className="font-mono font-bold text-amber-300 print:text-black">
                                  {formatWeight(sr.totalWeightG)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {plan.rawAdditionsPull.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs uppercase tracking-wider text-stone-400 print:text-black font-bold">
                            Direct Fold-Ins / Toppings
                          </h3>
                          <div className="divide-y divide-stone-800 print:divide-neutral-300">
                            {plan.rawAdditionsPull.map((ra) => (
                              <div
                                key={ra.key}
                                className="py-2 flex items-center justify-between gap-2 text-sm"
                              >
                                <div>
                                  <div className="font-medium">{ra.nameEn}</div>
                                  <div className="text-xs text-stone-400 print:text-neutral-600">
                                    {formatStageLabel(ra.stage)} ·{' '}
                                    {ra.prepOffsetDays > 0
                                      ? `Day -${ra.prepOffsetDays}`
                                      : 'Bake Day'}
                                  </div>
                                </div>
                                <div className="font-mono font-bold">
                                  {formatWeight(ra.totalWeightG)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* Master Ingredient Pull */}
                  <section
                    className={`${
                      plan.subRecipePull.length > 0 ||
                      plan.rawAdditionsPull.length > 0
                        ? 'lg:col-span-7'
                        : 'lg:col-span-12'
                    } bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3 print:bg-white print:border-black print:rounded-none`}
                  >
                    <h2 className="text-lg font-semibold text-stone-100 print:text-black">
                      Master Ingredient Pull (All Doughs + Sub-Recipes + Additions)
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="text-xs uppercase text-stone-400 border-b border-stone-800 print:text-black print:border-black">
                          <tr>
                            <th className="py-2 pr-3">Ingredient</th>
                            <th className="py-2 px-3">Storage Zone</th>
                            <th className="py-2 pl-3 text-right">
                              Total Required
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-800 print:divide-neutral-300">
                          {plan.masterPull.map((item) => (
                            <tr key={item.ingredientId}>
                              <td className="py-2 pr-3 font-medium">
                                {item.nameEn}
                              </td>
                              <td className="py-2 px-3 text-xs text-stone-400 print:text-neutral-600">
                                {formatZoneLabel(item.storageZone)}
                              </td>
                              <td className="py-2 pl-3 text-right font-mono font-bold text-amber-300 print:text-black">
                                {formatWeight(item.totalWeightG)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}