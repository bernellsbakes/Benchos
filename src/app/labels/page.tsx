'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Lock, Printer } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getEffectiveTier,
  hasFeatureAccess,
  type PlanTier,
} from '@/lib/plans';
import { UpgradeGate } from '@/components/UpgradeGate';
import {
  FdaLabelOutput,
  LabelBakeryMeta,
  generateFdaLabelForSku,
} from '@/lib/math/fda-labels';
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

type ActiveTab = 'labels' | 'bench';

const FDA_BIG_9 = [
  'Wheat',
  'Milk',
  'Eggs',
  'Soybeans',
  'Sesame',
  'Tree Nuts',
  'Peanuts',
  'Fish',
  'Crustacean Shellfish',
];

const DEFAULT_BAKERY_META: LabelBakeryMeta = {
  bakeryName: 'My Bakery',
  businessAddress: '',
  showCottageDisclaimer: false,
  cottageFoodDisclaimer:
    'Made in a home kitchen that is not subject to routine government food safety inspection.',
};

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

function formatWeight(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2)} kg`;
  }
  return `${Math.round(grams).toLocaleString()} g`;
}

function formatZoneLabel(zone: StorageZone): string {
  if (zone === 'dry_flours') return 'Dry / Flours';
  if (zone === 'cold_dairy_eggs') return 'Cold / Dairy';
  return 'Pantry / Inclusions';
}

function formatStageLabel(stage: string): string {
  if (stage === 'levain') return 'Levain';
  if (stage === 'tourage_butter') return 'Tourage Butter';
  if (stage === 'fold_in') return 'Fold-In Addition';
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
}: {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  min?: number;
  integerOnly?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused ? draft : value === 0 ? '' : String(value);

  return (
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
      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
    />
  );
}

export default function LabelsAndBenchPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [effectiveTier, setEffectiveTier] = useState<PlanTier>('free');
  const [activeTab, setActiveTab] = useState<ActiveTab>('labels');

  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [formulas, setFormulas] = useState<MotherDoughRecord[]>([]);
  const [skus, setSkus] = useState<SkuRecord[]>([]);
  const [subRecipes, setSubRecipes] = useState<SubRecipeRecord[]>([]);

  const [selectedSkuId, setSelectedSkuId] = useState<string>('');
  const [bakeryMeta, setBakeryMeta] =
    useState<LabelBakeryMeta>(DEFAULT_BAKERY_META);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSaveMsg, setMetaSaveMsg] = useState<string | null>(null);
  const [adjustWaterForBakeLoss, setAdjustWaterForBakeLoss] = useState(true);

  // Per-session overrides for custom raw weight & bake loss
  const [rawWeightOverride, setRawWeightOverride] = useState<
    Record<string, number>
  >({});
  const [labelBakeLossOverride, setLabelBakeLossOverride] = useState<
    Record<string, number>
  >({});
  const [savingWeight, setSavingWeight] = useState(false);
  const [weightSaveMsg, setWeightSaveMsg] = useState<string | null>(null);

  // Create New Custom-Weight SKU inline form
  const [showNewSizeForm, setShowNewSizeForm] = useState(false);
  const [newSkuName, setNewSkuName] = useState('');
  const [newSkuWeightG, setNewSkuWeightG] = useState<number>(450);
  const [newSkuBakeLossPct, setNewSkuBakeLossPct] = useState<number>(12);
  const [creatingSku, setCreatingSku] = useState(false);

  const [benchUnits, setBenchUnits] = useState<number>(24);
  const [bilingualMode, setBilingualMode] = useState<boolean>(false);
  const [bakeDateLabel, setBakeDateLabel] = useState<string>('');

  // Ingredient declaration editor drawer
  const [showIngredientEditor, setShowIngredientEditor] = useState(false);
  const [editingIngId, setEditingIngId] = useState<string>('');
  const [editNameEs, setEditNameEs] = useState('');
  const [editSubDecl, setEditSubDecl] = useState('');
  const [editAllergens, setEditAllergens] = useState<string[]>([]);
  const [savingIng, setSavingIng] = useState(false);
  const [ingSaveMsg, setIngSaveMsg] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canPrintLabels = hasFeatureAccess(effectiveTier, 'printable_labels');
  const canUseSpanish = hasFeatureAccess(effectiveTier, 'spanish_ui');
  const isBilingualActive = bilingualMode && canUseSpanish;

  useEffect(() => {
    setBakeDateLabel((prev) => prev || new Date().toISOString().slice(0, 10));
  }, []);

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
              'Could not load your bakery workspace. Please sign in at /login.'
          );
        }

        const activeBakeryId = String(resolvedBakeryId);
        setBakeryId(activeBakeryId);

        const [
          bakeryRes,
          ingRes,
          doughRes,
          skusRes,
          addRes,
          subRes,
          subLinesRes,
        ] = await Promise.all([
          supabase
            .from('bakeries')
            .select(
              'name, business_address, show_cottage_disclaimer, cottage_food_disclaimer, subscription_tier, subscription_status'
            )
            .eq('id', activeBakeryId)
            .maybeSingle(),
          supabase
            .from('ingredients')
            .select(
              'id, name_en, name_es, storage_zone, is_flour, hydration_pct, bag_size_kg, sub_ingredients_declaration, allergens'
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
        ]);

        if (!active) return;

        const firstErr =
          bakeryRes.error ||
          ingRes.error ||
          doughRes.error ||
          skusRes.error ||
          addRes.error ||
          subRes.error ||
          subLinesRes.error;

        if (firstErr) throw new Error(firstErr.message);

        if (bakeryRes.data) {
          setEffectiveTier(
            getEffectiveTier(
              bakeryRes.data.subscription_tier,
              bakeryRes.data.subscription_status
            )
          );
          setBakeryMeta({
            bakeryName: bakeryRes.data.name ?? DEFAULT_BAKERY_META.bakeryName,
            businessAddress: bakeryRes.data.business_address ?? '',
            showCottageDisclaimer: Boolean(
              bakeryRes.data.show_cottage_disclaimer
            ),
            cottageFoodDisclaimer:
              bakeryRes.data.cottage_food_disclaimer ??
              DEFAULT_BAKERY_META.cottageFoodDisclaimer,
          });
        }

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
              bagSizeKg:
                row.bag_size_kg != null ? Number(row.bag_size_kg) : undefined,
              subIngredientsDeclaration: row.sub_ingredients_declaration ?? null,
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

        const subLinesBySubId = new Map<string, SubRecipeLineRecord[]>();
        for (const row of subLinesRes.data ?? []) {
          const list = subLinesBySubId.get(row.sub_recipe_id) ?? [];
          list.push({
            ingredientId: row.ingredient_id,
            weightG: Number(row.weight_g ?? 0),
          });
          subLinesBySubId.set(row.sub_recipe_id, list);
        }

        const loadedSubRecipes: SubRecipeRecord[] = (subRes.data ?? []).map(
          (s) => ({
            id: s.id,
            nameEn: s.name_en,
            nameEs: s.name_es ?? null,
            prepOffsetDays: Math.abs(Number(s.prep_offset_days ?? 0)),
            yieldWeightG: Number(s.yield_weight_g ?? 0),
            lines: subLinesBySubId.get(s.id) ?? [],
          })
        );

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

        const loadedSkus: SkuRecord[] = activeDbSkus.map((s) => ({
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
        }));

        for (const f of loadedFormulas) {
          if (doughIdsWithSku.has(f.id)) continue;
          loadedSkus.push({
            id: `virtual_${f.id}`,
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
          });
        }

        setIngredients(loadedIngredients);
        setFormulas(loadedFormulas);
        setSubRecipes(loadedSubRecipes);
        setSkus(loadedSkus);

        if (loadedSkus.length > 0) {
          setSelectedSkuId((prev) =>
            prev && loadedSkus.some((s) => s.id === prev)
              ? prev
              : loadedSkus[0].id
          );
        }
        if (loadedIngredients.length > 0) {
          const firstIng = loadedIngredients[0];
          setEditingIngId(firstIng.id);
          setEditNameEs(firstIng.nameEs ?? '');
          setEditSubDecl(firstIng.subIngredientsDeclaration ?? '');
          setEditAllergens(firstIng.allergens);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load label data.'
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

  const selectedSku = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) ?? null,
    [skus, selectedSkuId]
  );

  const selectedMotherDough = useMemo(
    () => (selectedSku ? formulasById[selectedSku.motherDoughId] ?? null : null),
    [selectedSku, formulasById]
  );

  const effectiveSku = useMemo(() => {
    if (!selectedSku) return null;
    const overrideWeight = rawWeightOverride[selectedSku.id];
    const overrideLoss = labelBakeLossOverride[selectedSku.id];
    return {
      ...selectedSku,
      unitRawWeightG:
        overrideWeight !== undefined
          ? Math.max(1, overrideWeight)
          : selectedSku.unitRawWeightG,
      bakeLossPct:
        overrideLoss !== undefined ? overrideLoss : selectedSku.bakeLossPct,
    };
  }, [selectedSku, rawWeightOverride, labelBakeLossOverride]);

  const fdaLabel: FdaLabelOutput | null = useMemo(() => {
    if (!effectiveSku || !selectedMotherDough) return null;
    if (
      selectedMotherDough.lines.length === 0 ||
      !selectedMotherDough.lines.some((l) => l.bakersPct > 0)
    ) {
      return null;
    }

    return generateFdaLabelForSku({
      sku: effectiveSku,
      motherDough: selectedMotherDough,
      ingredientsById,
      subRecipesById,
      bakeryMeta,
      adjustWaterForBakeLoss,
    });
  }, [
    effectiveSku,
    selectedMotherDough,
    ingredientsById,
    subRecipesById,
    bakeryMeta,
    adjustWaterForBakeLoss,
  ]);

  const benchSheet = useMemo(() => {
    if (!effectiveSku || !selectedMotherDough || benchUnits <= 0) return null;
    if (
      selectedMotherDough.lines.length === 0 ||
      !selectedMotherDough.lines.some((l) => l.bakersPct > 0)
    ) {
      return null;
    }

    const req = calculateSkuDoughRequirement(effectiveSku, benchUnits);
    const scaledBase = scaleMotherDough(
      selectedMotherDough,
      ingredientsById,
      req.baseDoughRequiredG
    );

    const baseRows = scaledBase.lines.map((line) => {
      const ing = ingredientsById[line.ingredientId];
      const formulaLine = selectedMotherDough.lines.find(
        (fl) => fl.ingredientId === line.ingredientId
      );
      return {
        key: `base_${line.ingredientId}`,
        nameEn: ing?.nameEn ?? 'Unknown Ingredient',
        nameEs: ing?.nameEs ?? null,
        zone: ing?.storageZone ?? ('inclusions_pantry' as StorageZone),
        stage: formulaLine?.stage ?? 'base_mix',
        bakersPct: formulaLine?.bakersPct ?? 0,
        weightG: roundTo(line.weightG, 1),
      };
    });

    const additionRows = effectiveSku.additions.map((add) => {
      const weightG =
        add.calcMode === 'pct_of_base_dough'
          ? req.baseDoughRequiredG * (add.amount / 100)
          : add.amount * benchUnits;

      if (add.ingredientId) {
        const ing = ingredientsById[add.ingredientId];
        return {
          key: `add_${add.id}`,
          nameEn: ing?.nameEn ?? 'Unknown Addition',
          nameEs: ing?.nameEs ?? null,
          zone: ing?.storageZone ?? ('inclusions_pantry' as StorageZone),
          stage: add.stage,
          bakersPct: add.calcMode === 'pct_of_base_dough' ? add.amount : null,
          weightG: roundTo(weightG, 1),
          prepOffsetDays: add.prepOffsetDays,
          isSubRecipe: false,
        };
      }

      const sub = add.subRecipeId ? subRecipesById[add.subRecipeId] : null;
      return {
        key: `add_${add.id}`,
        nameEn: sub ? `${sub.nameEn} (Sub-Recipe)` : 'Unknown Sub-Recipe',
        nameEs: sub?.nameEs ? `${sub.nameEs} (Sub-receta)` : null,
        zone: 'inclusions_pantry' as StorageZone,
        stage: add.stage,
        bakersPct: add.calcMode === 'pct_of_base_dough' ? add.amount : null,
        weightG: roundTo(weightG, 1),
        prepOffsetDays: add.prepOffsetDays || sub?.prepOffsetDays || 0,
        isSubRecipe: true,
      };
    });

    const totalBaseDoughG = roundTo(req.baseDoughRequiredG, 1);
    const totalAdditionsG = roundTo(
      additionRows.reduce((sum, r) => sum + r.weightG, 0),
      1
    );

    const levainRequiredG = baseRows
      .filter((r) => {
        const ing = ingredientsById[r.key.replace('base_', '')];
        return r.stage === 'levain' || Boolean(ing?.isLevain);
      })
      .reduce((sum, r) => sum + r.weightG, 0);

    let levainBuild: {
      totalG: number;
      flourG: number;
      waterG: number;
      seedG: number;
    } | null = null;

    if (levainRequiredG > 0) {
      const buf = selectedMotherDough.levainScrapeBufferPct ?? 10;
      const hyd = selectedMotherDough.levainHydrationPct || 100;
      const seedPct = selectedMotherDough.levainSeedPct || 20;
      const totalBuild = levainRequiredG * (1 + buf / 100);
      const flourG = totalBuild / (1 + hyd / 100 + seedPct / 100);
      const waterG = flourG * (hyd / 100);
      const seedG = flourG * (seedPct / 100);
      levainBuild = {
        totalG: roundTo(totalBuild, 1),
        flourG: roundTo(flourG, 1),
        waterG: roundTo(waterG, 1),
        seedG: roundTo(seedG, 1),
      };
    }

    return {
      totalBaseDoughG,
      totalAdditionsG,
      grandTotalG: roundTo(totalBaseDoughG + totalAdditionsG, 1),
      baseRows,
      additionRows,
      levainBuild,
    };
  }, [
    effectiveSku,
    selectedMotherDough,
    benchUnits,
    ingredientsById,
    subRecipesById,
  ]);

  const handleSaveUnitWeight = async () => {
    if (!bakeryId || !effectiveSku) return;
    const cleanWeight = Math.max(1, roundTo(effectiveSku.unitRawWeightG, 1));
    const cleanBakeLoss = Math.max(0, roundTo(effectiveSku.bakeLossPct, 1));

    setSavingWeight(true);
    setWeightSaveMsg(null);
    setError(null);

    try {
      const isVirtual = effectiveSku.id.startsWith('virtual_');

      if (isVirtual) {
        const { error: updErr } = await supabase
          .from('mother_doughs')
          .update({
            default_unit_weight_g: cleanWeight,
            updated_at: new Date().toISOString(),
          })
          .eq('id', effectiveSku.motherDoughId)
          .eq('bakery_id', bakeryId);

        if (updErr) throw new Error(updErr.message);
      } else {
        const { error: updErr } = await supabase
          .from('skus')
          .update({
            unit_raw_weight_g: cleanWeight,
            bake_loss_pct: cleanBakeLoss,
          })
          .eq('id', effectiveSku.id)
          .eq('bakery_id', bakeryId);

        if (updErr) throw new Error(updErr.message);
      }

      setSkus((prev) =>
        prev.map((s) =>
          s.id === effectiveSku.id
            ? {
                ...s,
                unitRawWeightG: cleanWeight,
                bakeLossPct: cleanBakeLoss,
              }
            : s
        )
      );
      setWeightSaveMsg(`Saved ${cleanWeight}g!`);
      setTimeout(() => setWeightSaveMsg(null), 3000);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save custom product weight.'
      );
    } finally {
      setSavingWeight(false);
    }
  };

  const handleCreateCustomSizeSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bakeryId || !selectedMotherDough) return;

    const cleanName = newSkuName.trim();
    const cleanWeight = Math.max(1, roundTo(newSkuWeightG, 1));
    const cleanLoss = Math.max(0, roundTo(newSkuBakeLossPct, 1));

    if (!cleanName) {
      setError('Enter a name for the custom-weight product.');
      return;
    }

    setCreatingSku(true);
    setError(null);
    setWeightSaveMsg(null);

    try {
      const { data: inserted, error: insErr } = await supabase
        .from('skus')
        .insert({
          bakery_id: bakeryId,
          mother_dough_id: selectedMotherDough.id,
          name_en: cleanName,
          unit_raw_weight_g: cleanWeight,
          bake_loss_pct: cleanLoss,
          is_scrap_sink: false,
          oven_units_per_load: 1,
          rack_units_per_pan: 1,
          active: true,
        })
        .select(
          'id, mother_dough_id, name_en, name_es, unit_raw_weight_g, bake_loss_pct, units_per_paton, is_scrap_sink, oven_units_per_load, rack_units_per_pan'
        )
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || 'Failed to create custom-weight SKU.');
      }

      const createdSku: SkuRecord = {
        id: inserted.id,
        motherDoughId: inserted.mother_dough_id,
        nameEn: inserted.name_en,
        nameEs: inserted.name_es ?? null,
        unitRawWeightG: Number(inserted.unit_raw_weight_g ?? cleanWeight),
        bakeLossPct: Number(inserted.bake_loss_pct ?? cleanLoss),
        unitsPerPaton:
          inserted.units_per_paton != null
            ? Number(inserted.units_per_paton)
            : null,
        isScrapSink: Boolean(inserted.is_scrap_sink),
        ovenUnitsPerLoad: Number(inserted.oven_units_per_load ?? 1),
        rackUnitsPerPan: Number(inserted.rack_units_per_pan ?? 1),
        additions: [],
      };

      setSkus((prev) =>
        [
          ...prev.filter((s) => s.id !== `virtual_${selectedMotherDough.id}`),
          createdSku,
        ].sort((a, b) => a.nameEn.localeCompare(b.nameEn))
      );
      setSelectedSkuId(createdSku.id);
      setShowNewSizeForm(false);
      setNewSkuName('');
      setWeightSaveMsg(`Created "${createdSku.nameEn}" (${cleanWeight}g)!`);
      setTimeout(() => setWeightSaveMsg(null), 3500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create custom-weight SKU.'
      );
    } finally {
      setCreatingSku(false);
    }
  };

  const updateBakeryMeta = (patch: Partial<LabelBakeryMeta>) => {
    setBakeryMeta((prev) => ({ ...prev, ...patch }));
    setMetaSaveMsg(null);
  };

  const handleSaveBakeryMeta = async () => {
    if (!bakeryId) return;
    setSavingMeta(true);
    setMetaSaveMsg(null);
    setError(null);

    try {
      const { error: updErr } = await supabase
        .from('bakeries')
        .update({
          name: bakeryMeta.bakeryName.trim() || 'My Bakery',
          business_address: bakeryMeta.businessAddress.trim() || null,
          show_cottage_disclaimer: bakeryMeta.showCottageDisclaimer,
          cottage_food_disclaimer:
            bakeryMeta.cottageFoodDisclaimer?.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', bakeryId);

      if (updErr) throw new Error(updErr.message);
      setMetaSaveMsg('Synced to Bakery Profile!');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save bakery label metadata.'
      );
    } finally {
      setSavingMeta(false);
    }
  };

  const handleCopyThermal = async () => {
    if (!canPrintLabels || !fdaLabel || !effectiveSku) return;
    try {
      await navigator.clipboard.writeText(fdaLabel.plainTextThermalBlock);
      setCopiedId(effectiveSku.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError(
        'Could not access clipboard. You can select and copy the thermal text box directly.'
      );
    }
  };

  const handleSelectEditIngredient = (id: string) => {
    setEditingIngId(id);
    setIngSaveMsg(null);
    const ing = ingredientsById[id];
    if (ing) {
      setEditNameEs(ing.nameEs ?? '');
      setEditSubDecl(ing.subIngredientsDeclaration ?? '');
      setEditAllergens(ing.allergens);
    }
  };

  const toggleAllergen = (allergen: string) => {
    setEditAllergens((prev) =>
      prev.includes(allergen)
        ? prev.filter((a) => a !== allergen)
        : [...prev, allergen]
    );
  };

  const handleSaveIngredientMeta = async () => {
    if (!bakeryId || !editingIngId) return;
    setSavingIng(true);
    setIngSaveMsg(null);
    setError(null);

    try {
      const cleanEs = editNameEs.trim() || null;
      const cleanSub = editSubDecl.trim() || null;

      const { error: updErr } = await supabase
        .from('ingredients')
        .update({
          name_es: cleanEs,
          sub_ingredients_declaration: cleanSub,
          allergens: editAllergens,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingIngId)
        .eq('bakery_id', bakeryId);

      if (updErr) throw new Error(updErr.message);

      setIngredients((prev) =>
        prev.map((ing) =>
          ing.id === editingIngId
            ? {
                ...ing,
                nameEs: cleanEs,
                subIngredientsDeclaration: cleanSub,
                allergens: editAllergens,
              }
            : ing
        )
      );
      setIngSaveMsg('Ingredient updated!');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update ingredient.'
      );
    } finally {
      setSavingIng(false);
    }
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8 print:bg-white print:text-black print:p-0">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Screen-only Header & Controls */}
        <header className="print:hidden flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              FlourBench · Labels &amp; Bench Sheets
            </h1>
            <p className="text-sm text-stone-400">
              Generate FDA Big 9 allergen labels and paper-ready production bench sheets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('labels')}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'labels'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              FDA Allergen Labels {!canPrintLabels ? '· Preview' : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bench')}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'bench'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Printable Bench Sheet
            </button>
            {activeTab === 'labels' && !canPrintLabels ? (
              <Link
                href="/settings?tab=billing"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-sm font-semibold text-amber-300 transition"
              >
                <Lock className="h-4 w-4" />
                Unlock Label Print
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => window.print()}
                disabled={loading || !selectedSku}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-stone-100 hover:bg-white disabled:opacity-50 text-sm font-semibold text-stone-950 transition cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                {activeTab === 'labels' ? 'Print Label' : 'Print Bench Sheet'}
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="print:hidden p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
            Loading SKUs, formulas, sub-recipes, and allergen declarations...
          </div>
        ) : skus.length === 0 ? (
          <div className="p-6 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
            No formulas or SKUs found yet. Create and save a formula on the Formula Bench first.
          </div>
        ) : (
          <>
            {/* Screen-only SKU Selector & Custom Weight Bar */}
            <section className="print:hidden bg-stone-900 border border-stone-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Select SKU / Formula
                  </label>
                  <select
                    value={selectedSkuId}
                    onChange={(e) => {
                      setSelectedSkuId(e.target.value);
                      setWeightSaveMsg(null);
                    }}
                    className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  >
                    {skus.map((s) => {
                      const shownWeight =
                        rawWeightOverride[s.id] !== undefined
                          ? Math.max(1, rawWeightOverride[s.id])
                          : s.unitRawWeightG;
                      return (
                        <option key={s.id} value={s.id}>
                          {s.nameEn} ({shownWeight}g raw)
                        </option>
                      );
                    })}
                  </select>
                </div>

                {effectiveSku && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-32">
                      <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                        Raw Weight (g)
                      </label>
                      <DecimalInput
                        min={1}
                        placeholder="900"
                        value={effectiveSku.unitRawWeightG}
                        onChange={(v) => {
                          setWeightSaveMsg(null);
                          setRawWeightOverride((prev) => ({
                            ...prev,
                            [effectiveSku.id]: v,
                          }));
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveUnitWeight}
                      disabled={savingWeight}
                      className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-bold text-stone-950 transition cursor-pointer"
                    >
                      {savingWeight ? 'Saving...' : 'Save Weight'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewSizeForm((prev) => !prev);
                        setNewSkuName(
                          selectedMotherDough
                            ? `${selectedMotherDough.nameEn} (Custom)`
                            : ''
                        );
                        setNewSkuWeightG(effectiveSku.unitRawWeightG);
                        setNewSkuBakeLossPct(effectiveSku.bakeLossPct);
                      }}
                      className="px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-semibold text-amber-300 transition cursor-pointer"
                    >
                      {showNewSizeForm ? 'Cancel' : '+ New Size SKU'}
                    </button>
                  </div>
                )}

                {activeTab === 'labels' && effectiveSku && (
                  <>
                    <div className="w-28">
                      <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                        Bake Loss (%)
                      </label>
                      <DecimalInput
                        value={effectiveSku.bakeLossPct}
                        onChange={(v) =>
                          setLabelBakeLossOverride((prev) => ({
                            ...prev,
                            [effectiveSku.id]: v,
                          }))
                        }
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-stone-300 pb-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={adjustWaterForBakeLoss}
                        onChange={(e) =>
                          setAdjustWaterForBakeLoss(e.target.checked)
                        }
                        className="accent-amber-500"
                      />
                      Deduct bake loss from water
                    </label>
                  </>
                )}

                {activeTab === 'bench' && (
                  <>
                    <div className="w-28">
                      <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                        Batch Units
                      </label>
                      <DecimalInput
                        integerOnly
                        min={1}
                        placeholder="24"
                        value={benchUnits}
                        onChange={setBenchUnits}
                      />
                    </div>
                    <div className="w-40">
                      <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                        Bake Date
                      </label>
                      <input
                        type="date"
                        value={bakeDateLabel}
                        onChange={(e) => setBakeDateLabel(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      />
                    </div>
                    <label
                      className={`flex items-center gap-2 text-xs pb-2 ${
                        canUseSpanish
                          ? 'text-stone-300 cursor-pointer'
                          : 'text-stone-500 cursor-not-allowed'
                      }`}
                      title={
                        canUseSpanish
                          ? 'Show Spanish ingredient names alongside English'
                          : 'Bilingual EN/ES bench sheets unlock on the Retail plan'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={isBilingualActive}
                        disabled={!canUseSpanish}
                        onChange={(e) => setBilingualMode(e.target.checked)}
                        className="accent-amber-500 disabled:opacity-40"
                      />
                      Bilingual EN / ES{!canUseSpanish ? ' (Retail+)' : ''}
                    </label>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowIngredientEditor((prev) => !prev)}
                  className="px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 transition cursor-pointer"
                >
                  {showIngredientEditor
                    ? 'Hide Ingredient Allergen Editor'
                    : 'Edit Ingredient Allergens & Sub-Declarations'}
                </button>
              </div>

              {weightSaveMsg && (
                <div className="text-xs font-semibold text-emerald-400">
                  {weightSaveMsg}
                </div>
              )}

              {/* Inline New Custom-Weight SKU Creator */}
              {showNewSizeForm && selectedMotherDough && (
                <form
                  onSubmit={handleCreateCustomSizeSku}
                  className="rounded-lg bg-stone-950 border border-amber-500/40 p-3.5 space-y-3"
                >
                  <div className="text-xs font-semibold text-amber-400">
                    Create Custom-Weight Product from &ldquo;{selectedMotherDough.nameEn}&rdquo;
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] text-stone-400 mb-1">
                        Product / Size Name
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., Country Sourdough Demi (450g)"
                        value={newSkuName}
                        onChange={(e) => setNewSkuName(e.target.value)}
                        className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-stone-400 mb-1">
                        Raw Unit Weight (g)
                      </label>
                      <DecimalInput
                        min={1}
                        placeholder="450"
                        value={newSkuWeightG}
                        onChange={setNewSkuWeightG}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-stone-400 mb-1">
                        Bake Loss (%)
                      </label>
                      <DecimalInput
                        min={0}
                        placeholder="12"
                        value={newSkuBakeLossPct}
                        onChange={setNewSkuBakeLossPct}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        disabled={creatingSku}
                        className="w-full py-1.5 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-bold text-stone-950 cursor-pointer"
                      >
                        {creatingSku ? 'Creating...' : 'Create SKU'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </section>

            {/* Screen-only Collapsible Ingredient Allergen & Sub-Declaration Editor */}
            {showIngredientEditor && (
              <section className="print:hidden bg-stone-900 border border-amber-500/40 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-amber-400">
                    Ingredient Sub-Declarations, Spanish Names &amp; Big 9 Allergens
                  </h2>
                  {ingSaveMsg && (
                    <span className="text-xs text-emerald-400">
                      {ingSaveMsg}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Ingredient
                    </label>
                    <select
                      value={editingIngId}
                      onChange={(e) =>
                        handleSelectEditIngredient(e.target.value)
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    >
                      {ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Spanish Name (for Bilingual Bench Sheets)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., Harina de fuerza"
                      value={editNameEs}
                      onChange={(e) => setEditNameEs(e.target.value)}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Sub-Ingredients Declaration (inside parentheses)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., Unbleached Wheat Flour, Malted Barley Flour"
                      value={editSubDecl}
                      onChange={(e) => setEditSubDecl(e.target.value)}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs text-stone-400">
                    FDA Big 9 Allergens
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {FDA_BIG_9.map((allergen) => {
                      const active = editAllergens.includes(allergen);
                      return (
                        <button
                          key={allergen}
                          type="button"
                          onClick={() => toggleAllergen(allergen)}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                              : 'bg-stone-950 border-stone-700 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {allergen}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveIngredientMeta}
                    disabled={savingIng || !editingIngId}
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-semibold text-stone-950 transition cursor-pointer"
                  >
                    {savingIng ? 'Saving...' : 'Save Ingredient Details'}
                  </button>
                </div>
              </section>
            )}

            {/* TAB 1: FDA ALLERGEN LABELS */}
            {activeTab === 'labels' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Print-only block if a Free user hits Ctrl+P on the Labels tab */}
                {!canPrintLabels && (
                  <div className="hidden print:block col-span-12 p-8 border-2 border-black text-center space-y-2">
                    <h2 className="text-xl font-black uppercase">
                      FlourBench FDA Label Preview Mode
                    </h2>
                    <p className="text-sm">
                      Upgrade to the FlourBench Cottage plan ($19/mo) in Settings → Billing &amp; Plan to print clean, watermark-free FDA &amp; Cottage Food labels.
                    </p>
                  </div>
                )}

                {/* Screen-only Label Metadata Form */}
                <section className="print:hidden lg:col-span-5 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-100">
                      Label Business Header &amp; Footer
                    </h2>
                    <button
                      type="button"
                      onClick={handleSaveBakeryMeta}
                      disabled={savingMeta}
                      className="px-2.5 py-1 rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-xs font-medium text-amber-300 border border-stone-700 cursor-pointer"
                    >
                      {savingMeta ? 'Saving...' : 'Save to Profile'}
                    </button>
                  </div>

                  {metaSaveMsg && (
                    <div className="text-xs text-emerald-400">
                      {metaSaveMsg}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Bakery Name
                    </label>
                    <input
                      type="text"
                      value={bakeryMeta.bakeryName}
                      onChange={(e) =>
                        updateBakeryMeta({ bakeryName: e.target.value })
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Business Address (City, State ZIP)
                    </label>
                    <input
                      type="text"
                      placeholder="123 Main St, Town, NY 10547"
                      value={bakeryMeta.businessAddress}
                      onChange={(e) =>
                        updateBakeryMeta({ businessAddress: e.target.value })
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bakeryMeta.showCottageDisclaimer}
                      onChange={(e) =>
                        updateBakeryMeta({
                          showCottageDisclaimer: e.target.checked,
                        })
                      }
                      className="accent-amber-500"
                    />
                    Include Cottage Food / Home Processor Disclaimer
                  </label>

                  {bakeryMeta.showCottageDisclaimer && (
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        Disclaimer Text
                      </label>
                      <textarea
                        rows={3}
                        value={bakeryMeta.cottageFoodDisclaimer ?? ''}
                        onChange={(e) =>
                          updateBakeryMeta({
                            cottageFoodDisclaimer: e.target.value,
                          })
                        }
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-xs text-stone-100"
                      />
                    </div>
                  )}

                  {fdaLabel && (
                    <div className="pt-2 border-t border-stone-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-stone-300">
                          Thermal Printer Plain Text (Zebra / Dymo / Rollo)
                        </span>
                        {canPrintLabels ? (
                          <button
                            type="button"
                            onClick={handleCopyThermal}
                            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-stone-950 cursor-pointer"
                          >
                            {copiedId === effectiveSku?.id
                              ? 'Copied!'
                              : 'Copy Text'}
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            Cottage+
                          </span>
                        )}
                      </div>
                      {canPrintLabels ? (
                        <pre className="p-3 rounded-lg bg-stone-950 border border-stone-800 text-xs font-mono text-stone-300 whitespace-pre-wrap break-words">
                          {fdaLabel.plainTextThermalBlock}
                        </pre>
                      ) : (
                        <div className="p-3.5 rounded-lg bg-stone-950 border border-stone-800 space-y-2.5">
                          <p className="text-xs text-stone-400">
                            Upgrade to{' '}
                            <span className="text-amber-300 font-semibold">
                              Cottage ($19/mo)
                            </span>{' '}
                            to copy thermal-printer blocks and print clean, watermark-free FDA labels.
                          </p>
                          <Link
                            href="/settings?tab=billing"
                            className="inline-block px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-stone-950 transition"
                          >
                            Upgrade to Cottage
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Printable FDA Label Preview + Weight Audit */}
                <section className="lg:col-span-7 space-y-6">
                  {!fdaLabel ? (
                    <div className="p-6 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
                      This formula has no ingredient lines yet. Add ingredients on the Formula Bench to generate its FDA label.
                    </div>
                  ) : (
                    <>
                      {/* Printable White Label Card (Watermarked & Non-Printable on Free) */}
                      <div
                        className={`relative overflow-hidden bg-white text-black rounded-xl p-6 border-2 border-black shadow-lg max-w-lg ${
                          canPrintLabels
                            ? 'print:shadow-none print:rounded-none print:max-w-none print:w-[4in]'
                            : 'select-none print:hidden'
                        }`}
                      >
                        {!canPrintLabels && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none select-none absolute inset-0 overflow-hidden flex flex-col justify-around items-center -rotate-[24deg] scale-125 opacity-25"
                          >
                            {Array.from({ length: 6 }).map((_, idx) => (
                              <div
                                key={idx}
                                className="whitespace-nowrap text-[11px] font-black tracking-[0.22em] uppercase text-red-700"
                              >
                                FLOURBENCH PREVIEW · UPGRADE TO PRINT · FLOURBENCH PREVIEW · UPGRADE TO PRINT
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="relative z-10">
                          <div className="border-b-2 border-black pb-2 mb-3">
                            <h2 className="text-xl font-black uppercase tracking-tight leading-tight">
                              {fdaLabel.skuName}
                            </h2>
                            <div className="text-xs font-bold tracking-wide mt-1">
                              {fdaLabel.netWeightStatement}
                            </div>
                          </div>

                          <p className="text-xs leading-relaxed mb-3">
                            {fdaLabel.ingredientsStatement}
                          </p>

                          {fdaLabel.containsStatement && (
                            <p className="text-xs font-extrabold uppercase tracking-wide border-t border-black pt-2 mb-3">
                              {fdaLabel.containsStatement}
                            </p>
                          )}

                          <div className="text-[11px] font-medium border-t border-neutral-400 pt-2">
                            {fdaLabel.businessFooter}
                          </div>

                          {fdaLabel.cottageDisclaimer && (
                            <div className="text-[10px] italic mt-1.5 text-neutral-700">
                              {fdaLabel.cottageDisclaimer}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Screen-only FDA Verification Footnote */}
                      <div className="print:hidden rounded-xl border border-stone-800 bg-stone-900/70 p-4 text-xs text-stone-400 leading-relaxed flex items-start gap-3">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                        <p>
                          <strong className="text-stone-200">
                            Verification Required:
                          </strong>{' '}
                          Ingredient declarations, descending weight order, and Big 9 allergen
                          statements are generated from your entered formulas and sub-recipes as a
                          drafting aid only. Always verify net weights, sub-ingredient breakdowns,
                          cottage food disclaimers, and current FDA or state labeling regulations
                          before printing or selling packaged products.
                        </p>
                      </div>

                      {!canPrintLabels && (
                        <div className="print:hidden">
                          <UpgradeGate
                            requiredTier="cottage"
                            compact
                            title="Remove Watermark & Print Ready-to-Stick FDA Labels"
                            description="You’re viewing a live FDA label preview generated from your formula. Upgrade to Cottage to print clean 4-inch labels, copy Zebra/Rollo thermal text, and unlock unlimited formulas and sub-recipes."
                          />
                        </div>
                      )}

                      {/* Screen-only Descending Weight Audit Table */}
                      <div className="print:hidden bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-semibold text-stone-100">
                            Descending Weight Audit (Per Unit)
                          </h3>
                          <span className="text-xs text-stone-400">
                            Raw {fdaLabel.rawUnitWeightG}g · Bake Loss{' '}
                            {fdaLabel.bakeLossPct}% → Net {fdaLabel.netWeightG}g
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm text-left">
                            <thead className="text-xs uppercase text-stone-400 border-b border-stone-800">
                              <tr>
                                <th className="py-2 pr-3">#</th>
                                <th className="py-2 px-3">Ingredient</th>
                                <th className="py-2 px-3">Allergens</th>
                                <th className="py-2 pl-3 text-right">
                                  Baked Wt (g)
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-800">
                              {fdaLabel.sortedLines.map((line, idx) => (
                                <tr key={line.key}>
                                  <td className="py-2 pr-3 text-xs text-stone-500">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-3">
                                    <div className="font-medium text-stone-100">
                                      {line.displayName}
                                    </div>
                                    {line.subIngredientsText && (
                                      <div className="text-xs text-stone-400">
                                        ({line.subIngredientsText})
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-xs text-amber-300">
                                    {line.allergens.length > 0
                                      ? line.allergens.join(', ')
                                      : '—'}
                                  </td>
                                  <td className="py-2 pl-3 text-right font-mono text-stone-200">
                                    {line.weightG.toFixed(1)} g
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}

            {/* TAB 2: PRINTABLE BENCH SHEET */}
            {activeTab === 'bench' && (
              <section>
                {!benchSheet || !effectiveSku || !selectedMotherDough ? (
                  <div className="p-6 rounded-xl bg-stone-900 border border-stone-800 text-sm text-stone-400">
                    Add ingredient lines to this formula on the Formula Bench to generate a bench sheet.
                  </div>
                ) : (
                  <div className="bg-white text-black rounded-xl p-6 md:p-8 border border-stone-300 space-y-6 print:border-0 print:rounded-none print:p-0">
                    {/* Bench Sheet Header */}
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-black pb-4">
                      <div>
                        <div className="text-xs uppercase tracking-widest font-bold text-neutral-600">
                          FlourBench Production Sheet · {bakeDateLabel}
                        </div>
                        <h2 className="text-2xl font-black mt-1">
                          {effectiveSku.nameEn}
                          {isBilingualActive && effectiveSku.nameEs
                            ? ` / ${effectiveSku.nameEs}`
                            : ''}
                        </h2>
                        <div className="text-xs text-neutral-700 mt-1">
                          Mother Dough: {selectedMotherDough.nameEn} · Target
                          DDT: {selectedMotherDough.targetDdtF}°F
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-3 text-right">
                        <div className="border border-black px-3 py-1.5">
                          <div className="text-[10px] uppercase font-bold text-neutral-600">
                            Units
                          </div>
                          <div className="text-lg font-black">{benchUnits}</div>
                        </div>
                        <div className="border border-black px-3 py-1.5">
                          <div className="text-[10px] uppercase font-bold text-neutral-600">
                            Scale / Unit
                          </div>
                          <div className="text-lg font-black">
                            {effectiveSku.unitRawWeightG}g
                          </div>
                        </div>
                        <div className="border border-black px-3 py-1.5">
                          <div className="text-[10px] uppercase font-bold text-neutral-600">
                            Total Batch
                          </div>
                          <div className="text-lg font-black">
                            {formatWeight(benchSheet.grandTotalG)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Levain Build Box (if used) */}
                    {benchSheet.levainBuild && (
                      <div className="border-2 border-black p-3.5 bg-neutral-50">
                        <div className="text-xs font-black uppercase tracking-wider mb-2">
                          Overnight Levain Build (
                          {selectedMotherDough.levainHydrationPct}% Hyd ·{' '}
                          {selectedMotherDough.levainSeedPct}% Seed · +
                          {selectedMotherDough.levainScrapeBufferPct}% Buffer)
                        </div>
                        <div className="grid grid-cols-4 gap-3 text-sm">
                          <div>
                            <span className="text-xs text-neutral-600 block">
                              Total Build
                            </span>
                            <span className="font-mono font-bold">
                              {formatWeight(benchSheet.levainBuild.totalG)}
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-neutral-600 block">
                              Flour
                            </span>
                            <span className="font-mono font-bold">
                              {formatWeight(benchSheet.levainBuild.flourG)}
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-neutral-600 block">
                              Water
                            </span>
                            <span className="font-mono font-bold">
                              {formatWeight(benchSheet.levainBuild.waterG)}
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-neutral-600 block">
                              Ripe Seed
                            </span>
                            <span className="font-mono font-bold">
                              {formatWeight(benchSheet.levainBuild.seedG)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Base Dough Scaling Table */}
                    <div>
                      <h3 className="text-sm font-black uppercase tracking-wider mb-2">
                        1. Base Dough Scaling (
                        {formatWeight(benchSheet.totalBaseDoughG)})
                      </h3>
                      <table className="w-full text-sm text-left border-collapse">
                        <thead>
                          <tr className="border-b-2 border-black text-xs uppercase">
                            <th className="py-2 w-8">✓</th>
                            <th className="py-2 pr-3">Ingredient</th>
                            <th className="py-2 px-3">Stage</th>
                            <th className="py-2 px-3">Zone</th>
                            <th className="py-2 px-3 text-right">
                              Baker&apos;s %
                            </th>
                            <th className="py-2 pl-3 text-right">Weight</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-300">
                          {benchSheet.baseRows.map((row) => (
                            <tr key={row.key}>
                              <td className="py-2.5 text-lg leading-none">☐</td>
                              <td className="py-2.5 pr-3 font-semibold">
                                {row.nameEn}
                                {isBilingualActive && row.nameEs && (
                                  <span className="block text-xs font-normal text-neutral-600">
                                    {row.nameEs}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-xs">
                                {formatStageLabel(row.stage)}
                              </td>
                              <td className="py-2.5 px-3 text-xs text-neutral-600">
                                {formatZoneLabel(row.zone)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {row.bakersPct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono font-bold">
                                {formatWeight(row.weightG)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Additions / Fillings / Toppings Table */}
                    {benchSheet.additionRows.length > 0 && (
                      <div>
                        <h3 className="text-sm font-black uppercase tracking-wider mb-2">
                          2. Fold-Ins, Fillings &amp; Toppings (
                          {formatWeight(benchSheet.totalAdditionsG)})
                        </h3>
                        <table className="w-full text-sm text-left border-collapse">
                          <thead>
                            <tr className="border-b-2 border-black text-xs uppercase">
                              <th className="py-2 w-8">✓</th>
                              <th className="py-2 pr-3">Item</th>
                              <th className="py-2 px-3">Stage</th>
                              <th className="py-2 px-3">Prep Lead</th>
                              <th className="py-2 pl-3 text-right">Weight</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-300">
                            {benchSheet.additionRows.map((row) => (
                              <tr key={row.key}>
                                <td className="py-2.5 text-lg leading-none">
                                  ☐
                                </td>
                                <td className="py-2.5 pr-3 font-semibold">
                                  {row.nameEn}
                                  {isBilingualActive && row.nameEs && (
                                    <span className="block text-xs font-normal text-neutral-600">
                                      {row.nameEs}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-xs">
                                  {formatStageLabel(row.stage)}
                                </td>
                                <td className="py-2.5 px-3 text-xs">
                                  {row.prepOffsetDays > 0
                                    ? `Day -${row.prepOffsetDays}`
                                    : 'Bake Day'}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-mono font-bold">
                                  {formatWeight(row.weightG)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Baker Sign-Off Strip */}
                    <div className="grid grid-cols-3 gap-6 pt-4 border-t border-neutral-400 text-xs">
                      <div>
                        <span className="font-bold">Mix Temp (°F):</span>{' '}
                        ________________
                      </div>
                      <div>
                        <span className="font-bold">Bulk End Time:</span>{' '}
                        ________________
                      </div>
                      <div>
                        <span className="font-bold">Baker Initials:</span>{' '}
                        ________________
                      </div>
                    </div>

                    {effectiveTier === 'free' && (
                      <div className="pt-2 border-t border-neutral-300 text-[10px] text-neutral-500 flex items-center justify-between">
                        <span>Scaled with FlourBench</span>
                        <span>
                          Upgrade to Cottage for unlimited formulas &amp; clean FDA labels
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}