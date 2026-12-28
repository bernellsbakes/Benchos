'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  BakeryFinancialConfig,
  calculateBakeDayPnL,
  normalizeCostPerKg,
} from '@/lib/math/costing';
import {
  AdditionCalcMode,
  AdditionStage,
  CostInputMode,
  FormulaStage,
  IngredientCostRecord,
  IngredientRecord,
  KG_PER_50LB_BAG,
  MotherDoughLineRecord,
  MotherDoughRecord,
  SkuAdditionRecord,
  SkuFinancialRecord,
  SkuRecord,
  StorageZone,
  SubRecipeLineRecord,
  SubRecipeRecord,
  roundTo,
} from '@/lib/math/types';
import IngredientCostPasteModal, {
  PastedIngredientCostRow,
} from '@/components/IngredientCostPasteModal';

const BAKE_DAYS_PAGE_SIZE = 30;
const UPDATE_CHUNK_SIZE = 10;

interface IngredientCostDraft {
  priceInput: number;
  costInputMode: CostInputMode;
  supplierName: string;
}

interface EditableSkuItem {
  id: string;
  motherDoughId: string;
  nameEn: string;
  isDraft: boolean;
  ovenUnitsPerLoad: number;
  rackUnitsPerPan: number;
  isScrapSink: boolean;
  unitsPerPaton: number | null;
}

interface SkuFinancialDraft {
  unitRawWeightG: number;
  bakeLossPct: number;
  retailPrice: number;
  wholesalePrice: number;
  packagingCostPerUnit: number;
  handsOnLaborMinsPerBatch: number;
  laborBatchBasisUnits: number;
  plannedRetailUnits: number;
  plannedWholesaleUnits: number;
}

interface SavedVolumes {
  plannedRetailUnits: number;
  plannedWholesaleUnits: number;
}

interface SavedBakeDayOption {
  id: string;
  bakeDate: string;
  status: string;
}

const DEFAULT_CONFIG: BakeryFinancialConfig = {
  dailyFixedOverhead: 0,
  defaultBakerHourlyWage: 22,
  payrollBurdenPct: 15,
  wholesaleTierDiscountPct: 0,
};

const DEFAULT_SKU_DRAFT: SkuFinancialDraft = {
  unitRawWeightG: 900,
  bakeLossPct: 0,
  retailPrice: 0,
  wholesalePrice: 0,
  packagingCostPerUnit: 0,
  handsOnLaborMinsPerBatch: 0,
  laborBatchBasisUnits: 1,
  plannedRetailUnits: 0,
  plannedWholesaleUnits: 0,
};

async function hashPin(pin: string, bakeryId: string): Promise<string> {
  const data = new TextEncoder().encode(`${bakeryId}:${pin}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function runInChunks<T>(
  items: T[],
  chunkSize: number,
  worker: (item: T) => PromiseLike<{ error: { message: string } | null }>
): Promise<void> {
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const results = await Promise.all(chunk.map(worker));
    const firstErr = results.find((r) => r.error)?.error;
    if (firstErr) {
      throw new Error(firstErr.message);
    }
  }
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

function inferNewIngredientMeta(name: string): {
  storageZone: StorageZone;
  isFlour: boolean;
  allergens: string[];
} {
  const lower = name.toLowerCase();
  const isNutFlour = /\b(almond|coconut|hazelnut|pistachio|walnut|pecan|cashew)\b/.test(
    lower
  );
  const isFlour =
    !isNutFlour &&
    /\b(flour|wheat|rye|spelt|semolina|einkorn|kamut|durum|sir\s+galahad|sir\s+lancelot|special\s+patent|t55|t65|t85|tipo\s+00)\b/.test(
      lower
    );

  const isCold = /\b(butter|milk|cream|egg|eggs|yolk|yogurt|cheese|cheddar|mascarpone|ricotta|buttermilk|sour\s+cream)\b/.test(
    lower
  );

  const allergens: string[] = [];
  if (isFlour || /\bwheat\b/.test(lower)) allergens.push('Wheat');
  if (/\b(butter|milk|cream|cheese|cheddar|mascarpone|ricotta|yogurt|whey|buttermilk)\b/.test(lower)) {
    allergens.push('Milk');
  }
  if (/\b(egg|eggs|yolk|albumen)\b/.test(lower)) allergens.push('Eggs');
  if (/\b(almond|walnut|pecan|hazelnut|pistachio|cashew|macadamia|pine\s+nut)\b/.test(lower)) {
    allergens.push('Tree Nuts');
  }
  if (/\bsesame|tahini\b/.test(lower)) allergens.push('Sesame');
  if (/\bpeanut\b/.test(lower)) allergens.push('Peanuts');
  if (/\bsoy\b/.test(lower)) allergens.push('Soybeans');

  return {
    storageZone: isFlour
      ? 'dry_flours'
      : isCold
      ? 'cold_dairy_eggs'
      : 'inclusions_pantry',
    isFlour,
    allergens,
  };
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

function normalizeCostMode(mode: string | null | undefined): CostInputMode {
  return mode === 'per_50lb_bag' ? 'per_50lb_bag' : 'per_kg';
}

function normalizeCalcMode(val: string | null | undefined): AdditionCalcMode {
  return val === 'pct_of_base_dough' ? 'pct_of_base_dough' : 'fixed_g_per_unit';
}

function normalizeAdditionStage(val: string | null | undefined): AdditionStage {
  if (val === 'filling' || val === 'topping') return val;
  return 'fold_in';
}

function formatMoney(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

function formatPct(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(1)}%`;
}

function formatZoneLabel(zone: StorageZone): string {
  if (zone === 'dry_flours') return 'Dry / Flours';
  if (zone === 'cold_dairy_eggs') return 'Cold / Dairy & Eggs';
  return 'Inclusions / Pantry';
}

function marginColorClass(marginPct: number, hasPrice: boolean): string {
  if (!hasPrice) return 'text-stone-400';
  if (marginPct < 0) return 'text-red-400';
  if (marginPct < 20) return 'text-amber-300';
  return 'text-emerald-400';
}

function getVolumeStorageKey(bakeryId: string): string {
  return `benchos_costing_volumes_${bakeryId}`;
}

function readStoredVolumes(bakeryId: string): Record<string, SavedVolumes> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getVolumeStorageKey(bakeryId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredVolumes(
  bakeryId: string,
  drafts: Record<string, SkuFinancialDraft>
) {
  if (typeof window === 'undefined') return;
  try {
    const payload: Record<string, SavedVolumes> = {};
    for (const [key, val] of Object.entries(drafts)) {
      payload[key] = {
        plannedRetailUnits: val.plannedRetailUnits,
        plannedWholesaleUnits: val.plannedWholesaleUnits,
      };
    }
    window.localStorage.setItem(
      getVolumeStorageKey(bakeryId),
      JSON.stringify(payload)
    );
  } catch {
    // Ignore localStorage quota or privacy-mode errors
  }
}

function DecimalInput({
  value,
  onChange,
  placeholder = '0',
  min = 0,
  integerOnly = false,
  prefix,
  suffix,
}: {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  min?: number;
  integerOnly?: boolean;
  prefix?: string;
  suffix?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused ? draft : value === 0 ? '' : String(value);

  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-500">
          {prefix}
        </span>
      )}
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
        className={`w-full rounded-md bg-stone-950 border border-stone-700 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500 ${
          prefix ? 'pl-6' : 'pl-2.5'
        } ${suffix ? 'pr-7' : 'pr-2.5'}`}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-500">
          {suffix}
        </span>
      )}
    </div>
  );
}

export default function CostingPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [formulas, setFormulas] = useState<MotherDoughRecord[]>([]);
  const [subRecipes, setSubRecipes] = useState<SubRecipeRecord[]>([]);
  const [additionsBySkuId, setAdditionsBySkuId] = useState<
    Record<string, SkuAdditionRecord[]>
  >({});
  const [skuItems, setSkuItems] = useState<EditableSkuItem[]>([]);
  const [config, setConfig] = useState<BakeryFinancialConfig>(DEFAULT_CONFIG);
  const [ingredientCosts, setIngredientCosts] = useState<
    Record<string, IngredientCostDraft>
  >({});
  const [skuDrafts, setSkuDrafts] = useState<Record<string, SkuFinancialDraft>>(
    {}
  );

  // Dirty-row tracking to avoid redundant updates on bulk save
  const dirtyConfigRef = useRef<boolean>(false);
  const dirtyIngredientIdsRef = useRef<Set<string>>(new Set());
  const dirtySkuIdsRef = useRef<Set<string>>(new Set());

  // Manager PIN Lock state
  const [managerPinHash, setManagerPinHash] = useState<string | null>(null);
  const [isPinUnlocked, setIsPinUnlocked] = useState<boolean>(true);
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState<boolean>(false);

  // Saved Bake Days Sync (paginated)
  const [savedBakeDays, setSavedBakeDays] = useState<SavedBakeDayOption[]>([]);
  const [hasMoreBakeDays, setHasMoreBakeDays] = useState<boolean>(false);
  const [loadingMoreDays, setLoadingMoreDays] = useState<boolean>(false);
  const [selectedBakeDayId, setSelectedBakeDayId] = useState<string>('');
  const [syncingBakeDay, setSyncingBakeDay] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Bulk Price Paste Modal state
  const [showCostPasteModal, setShowCostPasteModal] = useState<boolean>(false);
  const [applyingBulkPaste, setApplyingBulkPaste] = useState<boolean>(false);
  const [bulkImportMsg, setBulkImportMsg] = useState<string | null>(null);

  const [ingredientSearch, setIngredientSearch] = useState('');
  const [onlyUsedIngredients, setOnlyUsedIngredients] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadAll() {
      setLoading(true);
      setError(null);

      try {
        const { data: resolvedBakeryId, error: bakeryErr } = await supabase.rpc(
          'ensure_user_bakery',
          { default_name: 'My Bakery' }
        );

        if (!active) return;
        if (bakeryErr || !resolvedBakeryId) {
          throw new Error(
            bakeryErr?.message ||
              'Could not load your bakery workspace. Make sure you are signed in at /login.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        const [
          ingRes,
          doughRes,
          settingsRes,
          costsRes,
          skusRes,
          skuFinRes,
          addRes,
          subRes,
          subLinesRes,
          daysRes,
        ] = await Promise.all([
          supabase
            .from('ingredients')
            .select(
              'id, name_en, storage_zone, is_flour, hydration_pct, allergens'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('mother_doughs')
            .select(
              'id, name_en, dough_type, target_ddt_f, default_unit_weight_g, uses_levain, levain_hydration_pct, levain_seed_pct, levain_scrape_buffer_pct, round_up_whole_patons, paton_dough_weight_g, paton_butter_weight_g, trim_scrap_pct'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('bakery_financial_settings')
            .select(
              'bakery_id, daily_fixed_overhead, default_baker_hourly_wage, payroll_burden_pct, wholesale_tier_discount_pct, manager_pin_hash'
            )
            .eq('bakery_id', activeBakeryId)
            .maybeSingle(),
          supabase
            .from('ingredient_costs')
            .select(
              'ingredient_id, cost_per_kg, cost_input_mode, supplier_name'
            )
            .eq('bakery_id', activeBakeryId),
          supabase
            .from('skus')
            .select(
              'id, mother_dough_id, name_en, unit_raw_weight_g, bake_loss_pct, units_per_paton, is_scrap_sink, oven_units_per_load, rack_units_per_pan, active'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sku_financials')
            .select(
              'sku_id, retail_price, wholesale_price, packaging_cost_per_unit, hands_on_labor_mins_per_batch, labor_batch_basis_units'
            )
            .eq('bakery_id', activeBakeryId),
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
            .from('bake_days')
            .select('id, bake_date, status')
            .eq('bakery_id', activeBakeryId)
            .order('bake_date', { ascending: false })
            .range(0, BAKE_DAYS_PAGE_SIZE),
        ]);

        if (!active) return;

        const firstErr =
          ingRes.error ||
          doughRes.error ||
          settingsRes.error ||
          costsRes.error ||
          skusRes.error ||
          skuFinRes.error ||
          addRes.error ||
          subRes.error ||
          subLinesRes.error ||
          daysRes.error;

        if (firstErr) {
          throw new Error(firstErr.message);
        }

        // Check Manager PIN lock state
        const storedPinHash = settingsRes.data?.manager_pin_hash ?? null;
        setManagerPinHash(storedPinHash);
        if (storedPinHash) {
          let unlockedInSession = false;
          try {
            unlockedInSession =
              window.sessionStorage.getItem(
                `benchos_pin_unlocked_${activeBakeryId}`
              ) === storedPinHash;
          } catch {
            unlockedInSession = false;
          }
          setIsPinUnlocked(unlockedInSession);
        } else {
          setIsPinUnlocked(true);
        }

        const loadedIngredients: IngredientRecord[] = (ingRes.data ?? []).map(
          (row) => {
            const nameLower = String(row.name_en ?? '').toLowerCase();
            return {
              id: row.id,
              nameEn: row.name_en,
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

        const loadedSubRecipes: SubRecipeRecord[] = (subRes.data ?? []).map(
          (s) => ({
            id: s.id,
            nameEn: s.name_en,
            nameEs: s.name_es ?? null,
            prepOffsetDays: Math.abs(Number(s.prep_offset_days ?? 0)),
            yieldWeightG: Number(s.yield_weight_g ?? 0),
            lines: subLinesBySub.get(s.id) ?? [],
          })
        );

        const loadedAdditionsBySku: Record<string, SkuAdditionRecord[]> = {};
        for (const row of addRes.data ?? []) {
          const list = loadedAdditionsBySku[row.sku_id] ?? [];
          list.push({
            id: row.id,
            ingredientId: row.ingredient_id ?? null,
            subRecipeId: row.sub_recipe_id ?? null,
            calcMode: normalizeCalcMode(row.calc_mode),
            amount: Number(row.amount ?? 0),
            stage: normalizeAdditionStage(row.stage),
            prepOffsetDays: Math.abs(Number(row.prep_offset_days ?? 0)),
          });
          loadedAdditionsBySku[row.sku_id] = list;
        }

        const nextConfig: BakeryFinancialConfig = settingsRes.data
          ? {
              dailyFixedOverhead: Number(
                settingsRes.data.daily_fixed_overhead ?? 0
              ),
              defaultBakerHourlyWage: Number(
                settingsRes.data.default_baker_hourly_wage ?? 22
              ),
              payrollBurdenPct: Number(
                settingsRes.data.payroll_burden_pct ?? 15
              ),
              wholesaleTierDiscountPct: Number(
                settingsRes.data.wholesale_tier_discount_pct ?? 0
              ),
            }
          : DEFAULT_CONFIG;

        const nextCosts: Record<string, IngredientCostDraft> = {};
        for (const ing of loadedIngredients) {
          nextCosts[ing.id] = {
            priceInput: 0,
            costInputMode: 'per_kg',
            supplierName: '',
          };
        }
        for (const row of costsRes.data ?? []) {
          const mode = normalizeCostMode(row.cost_input_mode);
          const perKg = Number(row.cost_per_kg ?? 0);
          const priceInput =
            mode === 'per_50lb_bag'
              ? roundTo(perKg * KG_PER_50LB_BAG, 2)
              : roundTo(perKg, 4);
          nextCosts[row.ingredient_id] = {
            priceInput,
            costInputMode: mode,
            supplierName: String(row.supplier_name ?? ''),
          };
        }

        const finBySkuId = new Map(
          (skuFinRes.data ?? []).map((row) => [row.sku_id, row])
        );
        const storedVolumes = readStoredVolumes(activeBakeryId);

        const activeSkus = (skusRes.data ?? []).filter(
          (s) => s.active !== false
        );
        const doughIdsWithSkus = new Set(
          activeSkus.map((s) => s.mother_dough_id)
        );

        const nextSkuItems: EditableSkuItem[] = [];
        const nextSkuDrafts: Record<string, SkuFinancialDraft> = {};

        for (const s of activeSkus) {
          nextSkuItems.push({
            id: s.id,
            motherDoughId: s.mother_dough_id,
            nameEn: s.name_en,
            isDraft: false,
            ovenUnitsPerLoad: Number(s.oven_units_per_load ?? 1),
            rackUnitsPerPan: Number(s.rack_units_per_pan ?? 1),
            isScrapSink: Boolean(s.is_scrap_sink),
            unitsPerPaton:
              s.units_per_paton != null ? Number(s.units_per_paton) : null,
          });
          const fin = finBySkuId.get(s.id);
          const vol = storedVolumes[s.id];
          const rawWt = Number(s.unit_raw_weight_g ?? 0);
          nextSkuDrafts[s.id] = {
            unitRawWeightG:
              rawWt > 0
                ? rawWt
                : defaultWeightByDoughId.get(s.mother_dough_id) ?? 900,
            bakeLossPct: Number(s.bake_loss_pct ?? 0),
            retailPrice: Number(fin?.retail_price ?? 0),
            wholesalePrice: Number(fin?.wholesale_price ?? 0),
            packagingCostPerUnit: Number(fin?.packaging_cost_per_unit ?? 0),
            handsOnLaborMinsPerBatch: Number(
              fin?.hands_on_labor_mins_per_batch ?? 0
            ),
            laborBatchBasisUnits: Math.max(
              1,
              Math.round(Number(fin?.labor_batch_basis_units ?? 1))
            ),
            plannedRetailUnits: vol?.plannedRetailUnits ?? 0,
            plannedWholesaleUnits: vol?.plannedWholesaleUnits ?? 0,
          };
        }

        for (const f of loadedFormulas) {
          if (doughIdsWithSkus.has(f.id)) continue;
          const draftId = `draft_dough_${f.id}`;
          nextSkuItems.push({
            id: draftId,
            motherDoughId: f.id,
            nameEn: f.nameEn,
            isDraft: true,
            ovenUnitsPerLoad: 1,
            rackUnitsPerPan: 1,
            isScrapSink: false,
            unitsPerPaton: null,
          });
          const vol = storedVolumes[draftId];
          nextSkuDrafts[draftId] = {
            ...DEFAULT_SKU_DRAFT,
            unitRawWeightG: defaultWeightByDoughId.get(f.id) ?? 900,
            plannedRetailUnits: vol?.plannedRetailUnits ?? 0,
            plannedWholesaleUnits: vol?.plannedWholesaleUnits ?? 0,
          };
        }

        const rawDays = daysRes.data ?? [];
        const hasMore = rawDays.length > BAKE_DAYS_PAGE_SIZE;
        const pageDays = hasMore
          ? rawDays.slice(0, BAKE_DAYS_PAGE_SIZE)
          : rawDays;

        const loadedDays: SavedBakeDayOption[] = pageDays.map((d) => ({
          id: d.id,
          bakeDate: d.bake_date,
          status: String(d.status ?? 'planned'),
        }));

        dirtyConfigRef.current = false;
        dirtyIngredientIdsRef.current.clear();
        dirtySkuIdsRef.current.clear();

        setIngredients(loadedIngredients);
        setFormulas(loadedFormulas);
        setSubRecipes(loadedSubRecipes);
        setAdditionsBySkuId(loadedAdditionsBySku);
        setSkuItems(nextSkuItems);
        setConfig(nextConfig);
        setIngredientCosts(nextCosts);
        setSkuDrafts(nextSkuDrafts);
        setSavedBakeDays(loadedDays);
        setHasMoreBakeDays(hasMore);
        if (loadedDays.length > 0) {
          setSelectedBakeDayId(loadedDays[0].id);
        }
        setHasUnsaved(false);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load costing data.'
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

  const handleApplyPastedCosts = async (rows: PastedIngredientCostRow[]) => {
    if (!bakeryId || rows.length === 0) return;

    setApplyingBulkPaste(true);
    setError(null);
    setBulkImportMsg(null);

    try {
      const existingByLower = new Map<string, IngredientRecord>(
        ingredients.map((i) => [i.nameEn.trim().toLowerCase(), i])
      );

      // Deduplicate new ingredients to create
      const toCreateMap = new Map<string, string>();
      for (const row of rows) {
        if (row.targetIngredientId !== '__create__') continue;
        const cleanName = row.newIngredientName.trim() || row.pastedName.trim();
        if (!cleanName) continue;
        const lower = cleanName.toLowerCase();
        if (!existingByLower.has(lower) && !toCreateMap.has(lower)) {
          toCreateMap.set(lower, cleanName);
        }
      }

      const newlyCreatedRecords: IngredientRecord[] = [];
      const createdIdByLower = new Map<string, string>();

      if (toCreateMap.size > 0) {
        const insertPayloads = Array.from(toCreateMap.values()).map((nameEn) => {
          const meta = inferNewIngredientMeta(nameEn);
          return {
            bakery_id: bakeryId,
            name_en: nameEn,
            storage_zone: meta.storageZone,
            is_flour: meta.isFlour,
            hydration_pct: 0,
            allergens: meta.allergens,
          };
        });

        const { data: insertedIngs, error: insErr } = await supabase
          .from('ingredients')
          .insert(insertPayloads)
          .select(
            'id, name_en, storage_zone, is_flour, hydration_pct, allergens'
          );

        if (insErr || !insertedIngs) {
          throw new Error(
            insErr?.message || 'Failed to create new ingredients from pasted sheet.'
          );
        }

        for (const row of insertedIngs) {
          const nameLower = String(row.name_en ?? '').toLowerCase();
          const rec: IngredientRecord = {
            id: row.id,
            nameEn: row.name_en,
            storageZone: normalizeStorageZone(row.storage_zone),
            isFlour: Boolean(row.is_flour),
            hydrationPct: Number(row.hydration_pct ?? 0),
            isWater: nameLower.includes('water'),
            isLevain:
              nameLower.includes('levain') || nameLower.includes('starter'),
            allergens: Array.isArray(row.allergens) ? row.allergens : [],
          };
          newlyCreatedRecords.push(rec);
          createdIdByLower.set(nameLower.trim(), rec.id);
        }
      }

      if (newlyCreatedRecords.length > 0) {
        setIngredients((prev) =>
          [...prev, ...newlyCreatedRecords].sort((a, b) =>
            a.nameEn.localeCompare(b.nameEn)
          )
        );
      }

      const appliedIds: string[] = [];
      setIngredientCosts((prev) => {
        const next = { ...prev };

        for (const row of rows) {
          let targetId = row.targetIngredientId;
          if (targetId === '__create__') {
            const cleanName = (
              row.newIngredientName.trim() || row.pastedName.trim()
            ).toLowerCase();
            targetId =
              createdIdByLower.get(cleanName) ??
              existingByLower.get(cleanName)?.id ??
              '';
          }
          if (!targetId) continue;

          const prevDraft = next[targetId];
          next[targetId] = {
            priceInput: Math.max(0, row.priceInput),
            costInputMode: row.costInputMode,
            supplierName:
              row.supplierName.trim() || prevDraft?.supplierName || '',
          };
          dirtyIngredientIdsRef.current.add(targetId);
          appliedIds.push(targetId);
        }

        return next;
      });

      setHasUnsaved(true);
      setSaveMessage(null);
      setBulkImportMsg(
        `Applied ${appliedIds.length} pasted price${
          appliedIds.length === 1 ? '' : 's'
        }${
          newlyCreatedRecords.length > 0
            ? ` (created ${newlyCreatedRecords.length} new ingredient${
                newlyCreatedRecords.length === 1 ? '' : 's'
              })`
            : ''
        }. Review below and click "Save Costing Data" to persist.`
      );
    } finally {
      setApplyingBulkPaste(false);
    }
  };

  const handleLoadOlderBakeDays = async () => {
    if (!bakeryId || loadingMoreDays) return;
    setLoadingMoreDays(true);
    setError(null);

    try {
      const start = savedBakeDays.length;
      const { data, error: moreErr } = await supabase
        .from('bake_days')
        .select('id, bake_date, status')
        .eq('bakery_id', bakeryId)
        .order('bake_date', { ascending: false })
        .range(start, start + BAKE_DAYS_PAGE_SIZE);

      if (moreErr) throw new Error(moreErr.message);

      const rows = data ?? [];
      const more = rows.length > BAKE_DAYS_PAGE_SIZE;
      const page = more ? rows.slice(0, BAKE_DAYS_PAGE_SIZE) : rows;

      const mapped: SavedBakeDayOption[] = page.map((d) => ({
        id: d.id,
        bakeDate: d.bake_date,
        status: String(d.status ?? 'planned'),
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

  const handleUnlockPin = async () => {
    if (!bakeryId || !managerPinHash) return;
    if (pinInput.length !== 4) {
      setPinError('Enter your 4-digit Manager PIN.');
      return;
    }

    setVerifyingPin(true);
    setPinError(null);
    try {
      const candidateHash = await hashPin(pinInput, bakeryId);
      if (candidateHash === managerPinHash) {
        try {
          window.sessionStorage.setItem(
            `benchos_pin_unlocked_${bakeryId}`,
            managerPinHash
          );
        } catch {
          // Ignore storage errors
        }
        setIsPinUnlocked(true);
        setPinInput('');
      } else {
        setPinError('Incorrect PIN. Try again.');
        setPinInput('');
      }
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleLockPage = () => {
    if (bakeryId) {
      try {
        window.sessionStorage.removeItem(`benchos_pin_unlocked_${bakeryId}`);
      } catch {
        // Ignore storage errors
      }
    }
    setPinInput('');
    setPinError(null);
    setIsPinUnlocked(false);
  };

  const ingredientsById = useMemo(() => {
    const map: Record<string, IngredientRecord> = {};
    for (const ing of ingredients) {
      map[ing.id] = ing;
    }
    return map;
  }, [ingredients]);

  const formulasById = useMemo(() => {
    const map: Record<string, MotherDoughRecord> = {};
    for (const f of formulas) {
      map[f.id] = f;
    }
    return map;
  }, [formulas]);

  const subRecipesById = useMemo(() => {
    const map: Record<string, SubRecipeRecord> = {};
    for (const s of subRecipes) {
      map[s.id] = s;
    }
    return map;
  }, [subRecipes]);

  const usedIngredientIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of formulas) {
      for (const line of f.lines) {
        set.add(line.ingredientId);
      }
    }
    for (const sub of subRecipes) {
      for (const line of sub.lines) {
        set.add(line.ingredientId);
      }
    }
    for (const list of Object.values(additionsBySkuId)) {
      for (const add of list) {
        if (add.ingredientId) set.add(add.ingredientId);
      }
    }
    return set;
  }, [formulas, subRecipes, additionsBySkuId]);

  const costsByIngredientId = useMemo(() => {
    const map: Record<string, IngredientCostRecord> = {};
    for (const ing of ingredients) {
      const draft = ingredientCosts[ing.id] ?? {
        priceInput: 0,
        costInputMode: 'per_kg' as CostInputMode,
        supplierName: '',
      };
      map[ing.id] = {
        ingredientId: ing.id,
        costInputMode: draft.costInputMode,
        costPerKg: normalizeCostPerKg(draft.priceInput, draft.costInputMode),
      };
    }
    return map;
  }, [ingredients, ingredientCosts]);

  const pnl = useMemo(() => {
    const items = skuItems
      .map((item) => {
        const motherDough = formulasById[item.motherDoughId];
        if (
          !motherDough ||
          motherDough.lines.length === 0 ||
          !motherDough.lines.some((l) => l.bakersPct > 0)
        ) {
          return null;
        }
        const draft = skuDrafts[item.id] ?? DEFAULT_SKU_DRAFT;
        const sku: SkuRecord = {
          id: item.id,
          motherDoughId: item.motherDoughId,
          nameEn: item.nameEn,
          unitRawWeightG: Math.max(1, draft.unitRawWeightG),
          bakeLossPct: Math.max(0, draft.bakeLossPct),
          unitsPerPaton: item.unitsPerPaton,
          isScrapSink: item.isScrapSink,
          ovenUnitsPerLoad: item.ovenUnitsPerLoad,
          rackUnitsPerPan: item.rackUnitsPerPan,
          additions: additionsBySkuId[item.id] ?? [],
        };
        const financial: SkuFinancialRecord = {
          skuId: item.id,
          retailPrice: Math.max(0, draft.retailPrice),
          wholesalePrice: Math.max(0, draft.wholesalePrice),
          packagingCostPerUnit: Math.max(0, draft.packagingCostPerUnit),
          handsOnLaborMinsPerBatch: Math.max(
            0,
            draft.handsOnLaborMinsPerBatch
          ),
          laborBatchBasisUnits: Math.max(
            1,
            Math.round(draft.laborBatchBasisUnits)
          ),
        };
        return {
          sku,
          motherDough,
          financial,
          retailUnits: Math.max(0, Math.round(draft.plannedRetailUnits)),
          wholesaleUnits: Math.max(0, Math.round(draft.plannedWholesaleUnits)),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return calculateBakeDayPnL({
      items,
      ingredientsById,
      subRecipesById,
      costsByIngredientId,
      config,
    });
  }, [
    skuItems,
    formulasById,
    skuDrafts,
    additionsBySkuId,
    ingredientsById,
    subRecipesById,
    costsByIngredientId,
    config,
  ]);

  const breakdownBySkuId = useMemo(() => {
    return new Map(pnl.skuBreakdowns.map((b) => [b.skuId, b]));
  }, [pnl.skuBreakdowns]);

  const filteredIngredients = useMemo(() => {
    const q = ingredientSearch.trim().toLowerCase();
    return ingredients.filter((ing) => {
      if (onlyUsedIngredients && !usedIngredientIds.has(ing.id)) return false;
      if (q && !ing.nameEn.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ingredients, ingredientSearch, onlyUsedIngredients, usedIngredientIds]);

  const updateConfig = (
    field: keyof BakeryFinancialConfig,
    value: number
  ) => {
    setConfig((prev) => ({ ...prev, [field]: value }));
    dirtyConfigRef.current = true;
    setHasUnsaved(true);
    setSaveMessage(null);
  };

  const updateIngredientCost = (
    ingredientId: string,
    patch: Partial<IngredientCostDraft>
  ) => {
    setIngredientCosts((prev) => ({
      ...prev,
      [ingredientId]: {
        ...(prev[ingredientId] ?? {
          priceInput: 0,
          costInputMode: 'per_kg',
          supplierName: '',
        }),
        ...patch,
      },
    }));
    dirtyIngredientIdsRef.current.add(ingredientId);
    setHasUnsaved(true);
    setSaveMessage(null);
  };

  const updateSkuDraft = (
    skuId: string,
    patch: Partial<SkuFinancialDraft>
  ) => {
    setSkuDrafts((prev) => {
      const next = {
        ...prev,
        [skuId]: {
          ...(prev[skuId] ?? DEFAULT_SKU_DRAFT),
          ...patch,
        },
      };
      if (
        bakeryId &&
        ('plannedRetailUnits' in patch || 'plannedWholesaleUnits' in patch)
      ) {
        writeStoredVolumes(bakeryId, next);
      }
      return next;
    });
    if (
      !Object.keys(patch).every(
        (k) => k === 'plannedRetailUnits' || k === 'plannedWholesaleUnits'
      )
    ) {
      dirtySkuIdsRef.current.add(skuId);
      setHasUnsaved(true);
      setSaveMessage(null);
    }
  };

  const handleSyncFromBakeDay = async () => {
    if (!bakeryId || !selectedBakeDayId) return;
    setSyncingBakeDay(true);
    setError(null);
    setSyncMessage(null);

    try {
      const { data: items, error: itemsErr } = await supabase
        .from('bake_day_items')
        .select('sku_id, retail_par, wholesale_qty')
        .eq('bakery_id', bakeryId)
        .eq('bake_day_id', selectedBakeDayId);

      if (itemsErr) throw new Error(itemsErr.message);

      const bySku = new Map<
        string,
        { retail: number; wholesale: number }
      >();
      for (const row of items ?? []) {
        bySku.set(row.sku_id, {
          retail: Math.max(0, Math.round(Number(row.retail_par ?? 0))),
          wholesale: Math.max(0, Math.round(Number(row.wholesale_qty ?? 0))),
        });
      }

      setSkuDrafts((prev) => {
        const next: Record<string, SkuFinancialDraft> = {};
        for (const item of skuItems) {
          const current = prev[item.id] ?? DEFAULT_SKU_DRAFT;
          const synced = bySku.get(item.id);
          next[item.id] = {
            ...current,
            plannedRetailUnits: synced?.retail ?? 0,
            plannedWholesaleUnits: synced?.wholesale ?? 0,
          };
        }
        writeStoredVolumes(bakeryId, next);
        return next;
      });

      const day = savedBakeDays.find((d) => d.id === selectedBakeDayId);
      setSyncMessage(
        `Loaded daily volumes from Bake Day ${day?.bakeDate ?? ''}!`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to sync volumes from bake day.'
      );
    } finally {
      setSyncingBakeDay(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaveMessage(null);

    try {
      let activeBakeryId = bakeryId;
      if (!activeBakeryId) {
        const { data: resolvedBakeryId, error: bakeryErr } = await supabase.rpc(
          'ensure_user_bakery',
          { default_name: 'My Bakery' }
        );
        if (bakeryErr || !resolvedBakeryId) {
          throw new Error(
            bakeryErr?.message ||
              'Please sign in at /login before saving costing data.'
          );
        }
        activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);
      }

      const nowIso = new Date().toISOString();

      // 1. Save bakery_financial_settings (only if modified)
      if (dirtyConfigRef.current) {
        const { error: settingsUpsertErr } = await supabase
          .from('bakery_financial_settings')
          .upsert(
            {
              bakery_id: activeBakeryId,
              daily_fixed_overhead: config.dailyFixedOverhead,
              default_baker_hourly_wage: config.defaultBakerHourlyWage,
              payroll_burden_pct: config.payrollBurdenPct,
              wholesale_tier_discount_pct: config.wholesaleTierDiscountPct,
              updated_at: nowIso,
            },
            { onConflict: 'bakery_id' }
          );
        if (settingsUpsertErr) throw new Error(settingsUpsertErr.message);
      }

      // 2. Bulk-save modified ingredient_costs
      const dirtyIngIds = Array.from(dirtyIngredientIdsRef.current);
      if (dirtyIngIds.length > 0) {
        const costRows = dirtyIngIds.map((ingId) => {
          const draft = ingredientCosts[ingId] ?? {
            priceInput: 0,
            costInputMode: 'per_kg' as CostInputMode,
            supplierName: '',
          };
          return {
            bakery_id: activeBakeryId!,
            ingredient_id: ingId,
            cost_per_kg: normalizeCostPerKg(
              draft.priceInput,
              draft.costInputMode
            ),
            cost_input_mode: draft.costInputMode,
            supplier_name: draft.supplierName.trim() || null,
            updated_at: nowIso,
          };
        });

        const { error: bulkCostErr } = await supabase
          .from('ingredient_costs')
          .upsert(costRows, { onConflict: 'bakery_id,ingredient_id' });

        if (bulkCostErr) {
          const { data: existingCostRows, error: costCheckErr } = await supabase
            .from('ingredient_costs')
            .select('ingredient_id')
            .eq('bakery_id', activeBakeryId)
            .in('ingredient_id', dirtyIngIds);

          if (costCheckErr) throw new Error(costCheckErr.message);

          const existingCostIds = new Set(
            (existingCostRows ?? []).map((r) => r.ingredient_id)
          );
          const toInsert = costRows.filter(
            (r) => !existingCostIds.has(r.ingredient_id)
          );
          const toUpdate = costRows.filter((r) =>
            existingCostIds.has(r.ingredient_id)
          );

          if (toInsert.length > 0) {
            const { error: insErr } = await supabase
              .from('ingredient_costs')
              .insert(toInsert);
            if (insErr) throw new Error(insErr.message);
          }

          if (toUpdate.length > 0) {
            await runInChunks(toUpdate, UPDATE_CHUNK_SIZE, (row) =>
              supabase
                .from('ingredient_costs')
                .update({
                  cost_per_kg: row.cost_per_kg,
                  cost_input_mode: row.cost_input_mode,
                  supplier_name: row.supplier_name,
                  updated_at: row.updated_at,
                })
                .eq('bakery_id', activeBakeryId!)
                .eq('ingredient_id', row.ingredient_id)
            );
          }
        }
      }

      // 3. Bulk-save draft & modified skus
      const draftIdToRealId = new Map<string, string>();
      const draftSkusToInsert = skuItems.filter((item) => item.isDraft);
      const dirtyExistingSkus = skuItems.filter(
        (item) => !item.isDraft && dirtySkuIdsRef.current.has(item.id)
      );

      if (draftSkusToInsert.length > 0) {
        const insertPayloads = draftSkusToInsert.map((item) => {
          const draft = skuDrafts[item.id] ?? DEFAULT_SKU_DRAFT;
          return {
            bakery_id: activeBakeryId!,
            mother_dough_id: item.motherDoughId,
            name_en: item.nameEn,
            unit_raw_weight_g: Math.max(1, draft.unitRawWeightG),
            bake_loss_pct: Math.max(0, draft.bakeLossPct),
            is_scrap_sink: false,
            oven_units_per_load: 1,
            rack_units_per_pan: 1,
            active: true,
            updated_at: nowIso,
          };
        });

        const { data: insertedSkus, error: skuInsErr } = await supabase
          .from('skus')
          .insert(insertPayloads)
          .select('id, mother_dough_id, name_en');

        if (skuInsErr || !insertedSkus) {
          throw new Error(skuInsErr?.message || 'Failed to create new SKUs.');
        }

        draftSkusToInsert.forEach((draftItem, idx) => {
          const created = insertedSkus[idx];
          if (created?.id) {
            draftIdToRealId.set(draftItem.id, created.id);
          }
        });
      }

      if (dirtyExistingSkus.length > 0) {
        const skuUpsertPayloads = dirtyExistingSkus.map((item) => {
          const draft = skuDrafts[item.id] ?? DEFAULT_SKU_DRAFT;
          return {
            id: item.id,
            bakery_id: activeBakeryId!,
            mother_dough_id: item.motherDoughId,
            name_en: item.nameEn,
            unit_raw_weight_g: Math.max(1, draft.unitRawWeightG),
            bake_loss_pct: Math.max(0, draft.bakeLossPct),
            is_scrap_sink: item.isScrapSink,
            oven_units_per_load: item.ovenUnitsPerLoad,
            rack_units_per_pan: item.rackUnitsPerPan,
            units_per_paton: item.unitsPerPaton,
            active: true,
            updated_at: nowIso,
          };
        });

        const { error: skuUpsertErr } = await supabase
          .from('skus')
          .upsert(skuUpsertPayloads, { onConflict: 'id' });

        if (skuUpsertErr) throw new Error(skuUpsertErr.message);
      }

      const updatedSkuItems: EditableSkuItem[] = skuItems.map((item) => {
        const realId = draftIdToRealId.get(item.id);
        return realId ? { ...item, id: realId, isDraft: false } : item;
      });

      // 4. Bulk-save sku_financials for newly created or modified SKUs
      const nextSkuDrafts: Record<string, SkuFinancialDraft> = {};
      const finRowsToUpsert: Array<{
        sku_id: string;
        bakery_id: string;
        retail_price: number;
        wholesale_price: number;
        packaging_cost_per_unit: number;
        hands_on_labor_mins_per_batch: number;
        labor_batch_basis_units: number;
        updated_at: string;
      }> = [];

      for (const oldItem of skuItems) {
        const draft = skuDrafts[oldItem.id] ?? DEFAULT_SKU_DRAFT;
        const realSkuId = draftIdToRealId.get(oldItem.id) ?? oldItem.id;
        nextSkuDrafts[realSkuId] = draft;

        const shouldSaveFin =
          oldItem.isDraft || dirtySkuIdsRef.current.has(oldItem.id);
        if (!shouldSaveFin) continue;

        finRowsToUpsert.push({
          sku_id: realSkuId,
          bakery_id: activeBakeryId!,
          retail_price: Math.max(0, draft.retailPrice),
          wholesale_price: Math.max(0, draft.wholesalePrice),
          packaging_cost_per_unit: Math.max(0, draft.packagingCostPerUnit),
          hands_on_labor_mins_per_batch: Math.max(
            0,
            draft.handsOnLaborMinsPerBatch
          ),
          labor_batch_basis_units: Math.max(
            1,
            Math.round(draft.laborBatchBasisUnits)
          ),
          updated_at: nowIso,
        });
      }

      if (finRowsToUpsert.length > 0) {
        const { error: bulkFinErr } = await supabase
          .from('sku_financials')
          .upsert(finRowsToUpsert, { onConflict: 'sku_id' });

        if (bulkFinErr) {
          const targetSkuIds = finRowsToUpsert.map((r) => r.sku_id);
          const { data: existingFinRows, error: finCheckErr } = await supabase
            .from('sku_financials')
            .select('sku_id')
            .eq('bakery_id', activeBakeryId)
            .in('sku_id', targetSkuIds);

          if (finCheckErr) throw new Error(finCheckErr.message);

          const existingFinIds = new Set(
            (existingFinRows ?? []).map((r) => r.sku_id)
          );
          const toInsert = finRowsToUpsert.filter(
            (r) => !existingFinIds.has(r.sku_id)
          );
          const toUpdate = finRowsToUpsert.filter((r) =>
            existingFinIds.has(r.sku_id)
          );

          if (toInsert.length > 0) {
            const { error: insErr } = await supabase
              .from('sku_financials')
              .insert(toInsert);
            if (insErr) throw new Error(insErr.message);
          }

          if (toUpdate.length > 0) {
            await runInChunks(toUpdate, UPDATE_CHUNK_SIZE, (row) =>
              supabase
                .from('sku_financials')
                .update({
                  retail_price: row.retail_price,
                  wholesale_price: row.wholesale_price,
                  packaging_cost_per_unit: row.packaging_cost_per_unit,
                  hands_on_labor_mins_per_batch:
                    row.hands_on_labor_mins_per_batch,
                  labor_batch_basis_units: row.labor_batch_basis_units,
                  updated_at: row.updated_at,
                })
                .eq('bakery_id', activeBakeryId!)
                .eq('sku_id', row.sku_id)
            );
          }
        }
      }

      dirtyConfigRef.current = false;
      dirtyIngredientIdsRef.current.clear();
      dirtySkuIdsRef.current.clear();

      setSkuItems(updatedSkuItems);
      setSkuDrafts(nextSkuDrafts);
      writeStoredVolumes(activeBakeryId, nextSkuDrafts);

      setHasUnsaved(false);
      setBulkImportMsg(null);
      setSaveMessage(
        `Saved at ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save costing data.'
      );
    } finally {
      setSaving(false);
    }
  };

  const breakEvenBarPct = Math.max(0, Math.min(100, pnl.overheadBreakEvenPct));

  // Manager PIN Lock Screen
  if (!loading && managerPinHash && !isPinUnlocked) {
    return (
      <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8 flex items-center justify-center">
        <div className="w-full max-w-sm bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-5 shadow-xl">
          <div className="text-center space-y-1">
            <div className="text-3xl">🔒</div>
            <h1 className="text-xl font-bold text-amber-400">
              Manager PIN Required
            </h1>
            <p className="text-xs text-stone-400">
              Enter your 4-digit PIN to view wages, margins, and Daily P&amp;L.
            </p>
          </div>

          {pinError && (
            <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-xs text-center">
              {pinError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUnlockPin();
            }}
            className="space-y-4"
          >
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={4}
              placeholder="••••"
              value={pinInput}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                setPinInput(digits);
                setPinError(null);
              }}
              className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-3 text-2xl tracking-[0.6em] text-center font-mono text-stone-100 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={verifyingPin || pinInput.length !== 4}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 transition cursor-pointer"
            >
              {verifyingPin ? 'Checking...' : 'Unlock Costing & Margins'}
            </button>
          </form>

          <p className="text-[11px] text-stone-500 text-center">
            Manage or reset your PIN anytime in Settings → Manager PIN.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              FlourBench · Costing &amp; Margins
            </h1>
            <p className="text-sm text-stone-400">
              Track ingredient &amp; sub-recipe costs, per-unit retail &amp; wholesale margins, and daily P&amp;L break-even.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {saveMessage && !hasUnsaved && (
              <span className="text-xs text-emerald-400">{saveMessage}</span>
            )}
            {hasUnsaved && (
              <span className="text-xs text-amber-300">Unsaved changes</span>
            )}
            {managerPinHash && (
              <button
                type="button"
                onClick={handleLockPage}
                className="px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 transition cursor-pointer"
              >
                🔒 Lock
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 transition cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Costing Data'}
            </button>
          </div>
        </header>

        {error && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm space-y-1">
            <div className="font-semibold">Error</div>
            <div>{error}</div>
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
            Loading formulas, sub-recipes, additions, and saved costing settings...
          </div>
        ) : (
          <>
            {/* Section 1: Bakery Financial Settings */}
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-stone-100">
                  1. Daily Overhead &amp; Labor Settings
                </h2>
                <span className="text-xs text-stone-400">
                  Burdened baker rate:{' '}
                  <span className="text-amber-300 font-medium">
                    {formatMoney(
                      config.defaultBakerHourlyWage *
                        (1 + config.payrollBurdenPct / 100)
                    )}
                    /hr
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Daily Fixed Overhead
                  </label>
                  <DecimalInput
                    prefix="$"
                    value={config.dailyFixedOverhead}
                    onChange={(v) => updateConfig('dailyFixedOverhead', v)}
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Baker Hourly Wage
                  </label>
                  <DecimalInput
                    prefix="$"
                    placeholder="22"
                    value={config.defaultBakerHourlyWage}
                    onChange={(v) => updateConfig('defaultBakerHourlyWage', v)}
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Payroll Burden
                  </label>
                  <DecimalInput
                    suffix="%"
                    placeholder="15"
                    value={config.payrollBurdenPct}
                    onChange={(v) => updateConfig('payrollBurdenPct', v)}
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Wholesale Discount
                  </label>
                  <DecimalInput
                    suffix="%"
                    value={config.wholesaleTierDiscountPct}
                    onChange={(v) =>
                      updateConfig('wholesaleTierDiscountPct', v)
                    }
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Daily P&L & Overhead Break-Even */}
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-amber-400">
                    2. Daily P&amp;L &amp; Overhead Break-Even
                  </h2>
                  <span className="text-xs text-stone-400">
                    {pnl.totalUnits.toLocaleString()} total units (
                    {pnl.retailUnits.toLocaleString()} retail ·{' '}
                    {pnl.wholesaleUnits.toLocaleString()} wholesale)
                  </span>
                </div>

                {savedBakeDays.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedBakeDayId}
                      onChange={(e) => setSelectedBakeDayId(e.target.value)}
                      className="rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-xs text-stone-100"
                    >
                      {savedBakeDays.map((d) => (
                        <option key={d.id} value={d.id}>
                          Bake Day: {d.bakeDate} ({d.status.replace('_', ' ')})
                        </option>
                      ))}
                    </select>
                    {hasMoreBakeDays && (
                      <button
                        type="button"
                        onClick={handleLoadOlderBakeDays}
                        disabled={loadingMoreDays}
                        className="px-2.5 py-1.5 rounded-md bg-stone-950 hover:bg-stone-800 disabled:opacity-50 text-xs font-medium text-stone-300 border border-stone-700 cursor-pointer"
                      >
                        {loadingMoreDays ? 'Loading...' : 'Load Older'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSyncFromBakeDay}
                      disabled={syncingBakeDay || !selectedBakeDayId}
                      className="px-3 py-1.5 rounded-md bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-xs font-semibold text-amber-300 border border-stone-700 cursor-pointer"
                    >
                      {syncingBakeDay ? 'Syncing...' : 'Sync from Bake Day'}
                    </button>
                  </div>
                )}
              </div>

              {syncMessage && (
                <div className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/70 rounded-lg px-3 py-2">
                  {syncMessage}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg bg-stone-950 border border-stone-800 p-3.5">
                  <div className="text-xs uppercase tracking-wider text-stone-400">
                    Total Revenue
                  </div>
                  <div className="text-2xl font-bold text-stone-100 mt-0.5">
                    {formatMoney(pnl.totalRevenue)}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    R: {formatMoney(pnl.retailRevenue)} · WS Net:{' '}
                    {formatMoney(pnl.wholesaleNetRevenue)}
                  </div>
                </div>

                <div className="rounded-lg bg-stone-950 border border-stone-800 p-3.5">
                  <div className="text-xs uppercase tracking-wider text-stone-400">
                    Variable COGS
                  </div>
                  <div className="text-2xl font-bold text-stone-100 mt-0.5">
                    {formatMoney(pnl.totalVariableCogs)}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    Ing {formatMoney(pnl.totalIngredientCost)} · Pack{' '}
                    {formatMoney(pnl.totalPackagingCost)} · Lab{' '}
                    {formatMoney(pnl.totalLaborCost)}
                  </div>
                </div>

                <div className="rounded-lg bg-stone-950 border border-stone-800 p-3.5">
                  <div className="text-xs uppercase tracking-wider text-stone-400">
                    Gross Contribution
                  </div>
                  <div className="text-2xl font-bold text-stone-100 mt-0.5">
                    {formatMoney(pnl.grossContributionDollars)}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    {formatPct(pnl.grossContributionMarginPct)} contribution margin
                  </div>
                </div>

                <div className="rounded-lg bg-stone-950 border border-stone-800 p-3.5">
                  <div className="text-xs uppercase tracking-wider text-stone-400">
                    Net Operating Profit
                  </div>
                  <div
                    className={`text-2xl font-bold mt-0.5 ${
                      pnl.netOperatingProfit >= 0
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {formatMoney(pnl.netOperatingProfit)}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    After {formatMoney(pnl.dailyFixedOverhead)} overhead
                  </div>
                </div>
              </div>

              {/* Overhead Break-Even Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-400">
                    Fixed Overhead Coverage
                  </span>
                  <span
                    className={
                      config.dailyFixedOverhead <= 0
                        ? 'text-stone-400'
                        : pnl.overheadBreakEvenPct >= 100
                        ? 'text-emerald-400 font-semibold'
                        : 'text-amber-300 font-semibold'
                    }
                  >
                    {config.dailyFixedOverhead <= 0
                      ? 'Set daily overhead above to track break-even'
                      : `${formatPct(pnl.overheadBreakEvenPct)} covered`}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-stone-950 border border-stone-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      pnl.overheadBreakEvenPct >= 100
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                    }`}
                    style={{
                      width: `${
                        config.dailyFixedOverhead <= 0 ? 0 : breakEvenBarPct
                      }%`,
                    }}
                  />
                </div>
                {pnl.wholesaleDiscountAmount > 0 && (
                  <p className="text-xs text-stone-500">
                    Wholesale tier discount applied:{' '}
                    {formatMoney(pnl.wholesaleDiscountAmount)} off{' '}
                    {formatMoney(pnl.wholesaleGrossRevenue)} gross wholesale.
                  </p>
                )}
              </div>
            </section>

            {/* Section 3: Ingredient Unit Costs */}
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-stone-100">
                  3. Ingredient Unit Costs
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowCostPasteModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 transition cursor-pointer"
                  >
                    Bulk Paste Prices
                  </button>
                  <label className="flex items-center gap-1.5 text-xs text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyUsedIngredients}
                      onChange={(e) => setOnlyUsedIngredients(e.target.checked)}
                      className="rounded border-stone-600 accent-amber-500"
                    />
                    Only used in formulas &amp; sub-recipes
                  </label>
                  <input
                    type="text"
                    placeholder="Filter ingredients..."
                    value={ingredientSearch}
                    onChange={(e) => setIngredientSearch(e.target.value)}
                    className="rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {bulkImportMsg && (
                <div className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/70 rounded-lg px-3 py-2">
                  {bulkImportMsg}
                </div>
              )}

              {filteredIngredients.length === 0 ? (
                <p className="text-sm text-stone-400">
                  No matching ingredients found.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-96 overflow-y-auto border border-stone-800 rounded-lg">
                  <table className="w-full text-sm text-left">
                    <thead className="sticky top-0 bg-stone-950 text-xs uppercase text-stone-400 border-b border-stone-800">
                      <tr>
                        <th className="py-2.5 px-3">Ingredient</th>
                        <th className="py-2.5 px-3">Zone</th>
                        <th className="py-2.5 px-3">Supplier</th>
                        <th className="py-2.5 px-3">Input Basis</th>
                        <th className="py-2.5 px-3 w-36">Price Paid</th>
                        <th className="py-2.5 px-3 text-right">
                          Normalized / kg
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-800">
                      {filteredIngredients.map((ing) => {
                        const draft = ingredientCosts[ing.id] ?? {
                          priceInput: 0,
                          costInputMode: 'per_kg' as CostInputMode,
                          supplierName: '',
                        };
                        const normalized = normalizeCostPerKg(
                          draft.priceInput,
                          draft.costInputMode
                        );
                        return (
                          <tr key={ing.id} className="hover:bg-stone-950/50">
                            <td className="py-2 px-3 font-medium text-stone-100">
                              {ing.nameEn}
                            </td>
                            <td className="py-2 px-3 text-xs text-stone-400">
                              {formatZoneLabel(ing.storageZone)}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                placeholder="Optional"
                                value={draft.supplierName}
                                onChange={(e) =>
                                  updateIngredientCost(ing.id, {
                                    supplierName: e.target.value,
                                  })
                                }
                                className="w-36 rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <select
                                value={draft.costInputMode}
                                onChange={(e) =>
                                  updateIngredientCost(ing.id, {
                                    costInputMode: normalizeCostMode(
                                      e.target.value
                                    ),
                                  })
                                }
                                className="rounded-md bg-stone-950 border border-stone-700 px-2 py-1.5 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                              >
                                <option value="per_kg">Per kg</option>
                                <option value="per_50lb_bag">
                                  Per 50 lb bag
                                </option>
                              </select>
                            </td>
                            <td className="py-2 px-3">
                              <DecimalInput
                                prefix="$"
                                value={draft.priceInput}
                                onChange={(v) =>
                                  updateIngredientCost(ing.id, {
                                    priceInput: v,
                                  })
                                }
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-amber-300">
                              {formatMoney(normalized, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Section 4: Per-SKU Unit Cost, Pricing & Daily Production */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-stone-100">
                4. SKU Unit Cost, Pricing &amp; Daily Volume
              </h2>

              {skuItems.length === 0 ? (
                <div className="p-5 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
                  No saved formulas found yet. Save at least one formula on the Formula Bench first.
                </div>
              ) : (
                <div className="space-y-4">
                  {skuItems.map((item) => {
                    const motherDough = formulasById[item.motherDoughId];
                    const draft = skuDrafts[item.id] ?? DEFAULT_SKU_DRAFT;
                    const breakdown = breakdownBySkuId.get(item.id);
                    const itemAdditions = additionsBySkuId[item.id] ?? [];
                    const hasLines = Boolean(
                      motherDough &&
                        motherDough.lines.length > 0 &&
                        motherDough.lines.some((l) => l.bakersPct > 0)
                    );

                    const additionLabels = itemAdditions.map((add) => {
                      const name = add.subRecipeId
                        ? subRecipesById[add.subRecipeId]?.nameEn ?? 'Sub-Recipe'
                        : add.ingredientId
                        ? ingredientsById[add.ingredientId]?.nameEn ?? 'Ingredient'
                        : 'Addition';
                      const qtyLabel =
                        add.calcMode === 'pct_of_base_dough'
                          ? `${add.amount}%`
                          : `${add.amount}g`;
                      return `${name} (${qtyLabel})`;
                    });

                    return (
                      <div
                        key={item.id}
                        className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-semibold text-stone-100">
                                {item.nameEn}
                              </h3>
                              {item.isDraft && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-stone-800 text-stone-300">
                                  Creates SKU on save
                                </span>
                              )}
                              {itemAdditions.length > 0 && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300">
                                  +{itemAdditions.length}{' '}
                                  {itemAdditions.length === 1
                                    ? 'addition'
                                    : 'additions'}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-stone-400">
                              {hasLines && motherDough
                                ? `Mother dough: ${motherDough.nameEn} (${motherDough.lines.length} lines)`
                                : 'Add ingredient lines on the Formula Bench to calculate cost.'}
                            </p>
                            {additionLabels.length > 0 && (
                              <p className="text-xs text-amber-300/80 mt-0.5">
                                Includes: {additionLabels.join(' · ')}
                              </p>
                            )}
                          </div>

                          {breakdown && (
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <div className="px-2.5 py-1 rounded-md bg-stone-950 border border-stone-800">
                                <span className="text-stone-400">Ing: </span>
                                <span className="font-mono text-stone-100">
                                  {formatMoney(breakdown.rawIngredientCost, 3)}
                                </span>
                              </div>
                              <div className="px-2.5 py-1 rounded-md bg-stone-950 border border-stone-800">
                                <span className="text-stone-400">Loaded: </span>
                                <span className="font-mono text-amber-300 font-semibold">
                                  {formatMoney(
                                    breakdown.fullyLoadedUnitCost,
                                    3
                                  )}
                                </span>
                              </div>
                              <div className="px-2.5 py-1 rounded-md bg-stone-950 border border-stone-800">
                                <span className="text-stone-400">
                                  Retail Net:{' '}
                                </span>
                                <span
                                  className={`font-mono font-semibold ${marginColorClass(
                                    breakdown.retailNetMarginPct,
                                    draft.retailPrice > 0
                                  )}`}
                                >
                                  {draft.retailPrice > 0
                                    ? formatPct(breakdown.retailNetMarginPct)
                                    : '—'}
                                </span>
                              </div>
                              <div className="px-2.5 py-1 rounded-md bg-stone-950 border border-stone-800">
                                <span className="text-stone-400">WS Net: </span>
                                <span
                                  className={`font-mono font-semibold ${marginColorClass(
                                    breakdown.wholesaleNetMarginPct,
                                    breakdown.effectiveWholesalePrice > 0
                                  )}`}
                                >
                                  {breakdown.effectiveWholesalePrice > 0
                                    ? formatPct(breakdown.wholesaleNetMarginPct)
                                    : '—'}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Unit Raw Wt (g)
                            </label>
                            <DecimalInput
                              min={1}
                              placeholder="900"
                              value={draft.unitRawWeightG}
                              onChange={(v) =>
                                updateSkuDraft(item.id, { unitRawWeightG: v })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Bake Loss (%)
                            </label>
                            <DecimalInput
                              suffix="%"
                              value={draft.bakeLossPct}
                              onChange={(v) =>
                                updateSkuDraft(item.id, { bakeLossPct: v })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Packaging / Unit
                            </label>
                            <DecimalInput
                              prefix="$"
                              value={draft.packagingCostPerUnit}
                              onChange={(v) =>
                                updateSkuDraft(item.id, {
                                  packagingCostPerUnit: v,
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Labor Mins / Batch
                            </label>
                            <DecimalInput
                              value={draft.handsOnLaborMinsPerBatch}
                              onChange={(v) =>
                                updateSkuDraft(item.id, {
                                  handsOnLaborMinsPerBatch: v,
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Batch Basis (units)
                            </label>
                            <DecimalInput
                              integerOnly
                              min={1}
                              placeholder="1"
                              value={draft.laborBatchBasisUnits}
                              onChange={(v) =>
                                updateSkuDraft(item.id, {
                                  laborBatchBasisUnits: v,
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Retail Price
                            </label>
                            <DecimalInput
                              prefix="$"
                              value={draft.retailPrice}
                              onChange={(v) =>
                                updateSkuDraft(item.id, { retailPrice: v })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Wholesale Price
                            </label>
                            <DecimalInput
                              prefix="$"
                              value={draft.wholesalePrice}
                              onChange={(v) =>
                                updateSkuDraft(item.id, { wholesalePrice: v })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Daily Retail Units
                            </label>
                            <DecimalInput
                              integerOnly
                              value={draft.plannedRetailUnits}
                              onChange={(v) =>
                                updateSkuDraft(item.id, {
                                  plannedRetailUnits: v,
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-stone-400 mb-1">
                              Daily Wholesale Units
                            </label>
                            <DecimalInput
                              integerOnly
                              value={draft.plannedWholesaleUnits}
                              onChange={(v) =>
                                updateSkuDraft(item.id, {
                                  plannedWholesaleUnits: v,
                                })
                              }
                            />
                          </div>
                        </div>

                        {breakdown && (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400 bg-stone-950/70 rounded-lg px-3 py-2 border border-stone-800">
                            <span>
                              Cost build: Ing{' '}
                              <span className="text-stone-200 font-mono">
                                {formatMoney(breakdown.rawIngredientCost, 3)}
                              </span>{' '}
                              + Pack{' '}
                              <span className="text-stone-200 font-mono">
                                {formatMoney(breakdown.packagingCost, 3)}
                              </span>{' '}
                              + Labor{' '}
                              <span className="text-stone-200 font-mono">
                                {formatMoney(breakdown.burdenedLaborCost, 3)}
                              </span>{' '}
                              ={' '}
                              <span className="text-amber-300 font-mono font-semibold">
                                {formatMoney(breakdown.fullyLoadedUnitCost, 3)}
                              </span>
                            </span>
                            <span>
                              Eff. WS:{' '}
                              <span className="text-stone-200 font-mono">
                                {formatMoney(breakdown.effectiveWholesalePrice)}
                              </span>
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 5: Margin Comparison Table */}
            {pnl.skuBreakdowns.length > 0 && (
              <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
                <h2 className="text-lg font-semibold text-stone-100">
                  5. Unit Margin Summary
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-stone-400 border-b border-stone-800">
                      <tr>
                        <th className="py-2 pr-3">SKU</th>
                        <th className="py-2 px-3 text-right">Ing. Cost</th>
                        <th className="py-2 px-3 text-right">Loaded Cost</th>
                        <th className="py-2 px-3 text-right">Retail</th>
                        <th className="py-2 px-3 text-right">Ret. Gross %</th>
                        <th className="py-2 px-3 text-right">Ret. Net %</th>
                        <th className="py-2 px-3 text-right">Eff. WS</th>
                        <th className="py-2 pl-3 text-right">WS Net %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-800">
                      {pnl.skuBreakdowns.map((b) => (
                        <tr key={b.skuId}>
                          <td className="py-2.5 pr-3 font-medium text-stone-100">
                            {b.skuName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-stone-300">
                            {formatMoney(b.rawIngredientCost, 3)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-300">
                            {formatMoney(b.fullyLoadedUnitCost, 3)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-stone-200">
                            {formatMoney(b.retailPrice)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono ${marginColorClass(
                              b.retailGrossMarginPct,
                              b.retailPrice > 0
                            )}`}
                          >
                            {b.retailPrice > 0
                              ? formatPct(b.retailGrossMarginPct)
                              : '—'}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono ${marginColorClass(
                              b.retailNetMarginPct,
                              b.retailPrice > 0
                            )}`}
                          >
                            {b.retailPrice > 0
                              ? formatPct(b.retailNetMarginPct)
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-stone-200">
                            {formatMoney(b.effectiveWholesalePrice)}
                          </td>
                          <td
                            className={`py-2.5 pl-3 text-right font-mono ${marginColorClass(
                              b.wholesaleNetMarginPct,
                              b.effectiveWholesalePrice > 0
                            )}`}
                          >
                            {b.effectiveWholesalePrice > 0
                              ? formatPct(b.wholesaleNetMarginPct)
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <IngredientCostPasteModal
        isOpen={showCostPasteModal}
        onClose={() => setShowCostPasteModal(false)}
        existingIngredients={ingredients.map((i) => ({
          id: i.id,
          nameEn: i.nameEn,
        }))}
        applying={applyingBulkPaste}
        onApplyCosts={handleApplyPastedCosts}
      />
    </main>
  );
}