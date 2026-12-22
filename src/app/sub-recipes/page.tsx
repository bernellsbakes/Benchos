'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { calculateSubRecipeCostPerGram } from '@/lib/math/costing';
import {
  AdditionCalcMode,
  AdditionStage,
  CostInputMode,
  IngredientCostRecord,
  SubRecipeRecord,
  roundTo,
} from '@/lib/math/types';

type ActiveTab = 'sub_recipes' | 'sku_additions';
type AdditionSourceType = 'ingredient' | 'sub_recipe';

interface SimpleIngredient {
  id: string;
  nameEn: string;
  nameEs: string | null;
}

interface SimpleMotherDough {
  id: string;
  nameEn: string;
}

interface SimpleSku {
  id: string;
  motherDoughId: string;
  nameEn: string;
  nameEs: string | null;
  unitRawWeightG: number;
  bakeLossPct: number;
}

interface LoadedSubRecipe extends SubRecipeRecord {
  notes: string;
}

interface SubRecipeLineDraft {
  localKey: string;
  ingredientId: string;
  weightG: number;
}

interface SkuAdditionDraft {
  localKey: string;
  sourceType: AdditionSourceType;
  ingredientId: string;
  subRecipeId: string;
  calcMode: AdditionCalcMode;
  amount: number;
  stage: AdditionStage;
  prepOffsetDays: number;
}

function makeKey(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function toDbPrepOffset(daysBeforeBake: number): number {
  const clean = Math.max(0, Math.round(daysBeforeBake));
  return clean === 0 ? 0 : -clean;
}

function normalizeCalcMode(val: string | null | undefined): AdditionCalcMode {
  return val === 'pct_of_base_dough' ? 'pct_of_base_dough' : 'fixed_g_per_unit';
}

function normalizeAdditionStage(val: string | null | undefined): AdditionStage {
  if (val === 'filling' || val === 'topping') return val;
  return 'fold_in';
}

function normalizeCostMode(val: string | null | undefined): CostInputMode {
  return val === 'per_50lb_bag' ? 'per_50lb_bag' : 'per_kg';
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

function formatWeight(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2)} kg`;
  }
  return `${roundTo(grams, 1).toLocaleString()} g`;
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

export default function SubRecipesPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('sub_recipes');

  const [ingredients, setIngredients] = useState<SimpleIngredient[]>([]);
  const [costsByIngredientId, setCostsByIngredientId] = useState<
    Record<string, IngredientCostRecord>
  >({});
  const [motherDoughs, setMotherDoughs] = useState<SimpleMotherDough[]>([]);
  const [skus, setSkus] = useState<SimpleSku[]>([]);
  const [subRecipes, setSubRecipes] = useState<LoadedSubRecipe[]>([]);
  const [additionsBySkuId, setAdditionsBySkuId] = useState<
    Record<string, SkuAdditionDraft[]>
  >({});

  // Sub-Recipe Editor State
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [subNameEn, setSubNameEn] = useState('');
  const [subNameEs, setSubNameEs] = useState('');
  const [subPrepOffsetDays, setSubPrepOffsetDays] = useState(1);
  const [subYieldWeightG, setSubYieldWeightG] = useState(0);
  const [autoSyncYield, setAutoSyncYield] = useState(true);
  const [subNotes, setSubNotes] = useState('');
  const [subLines, setSubLines] = useState<SubRecipeLineDraft[]>([]);

  // SKU Additions & New SKU State
  const [selectedSkuId, setSelectedSkuId] = useState<string>('');
  const [currentAdditions, setCurrentAdditions] = useState<SkuAdditionDraft[]>(
    []
  );
  const [showNewSkuForm, setShowNewSkuForm] = useState(false);
  const [newSkuNameEn, setNewSkuNameEn] = useState('');
  const [newSkuNameEs, setNewSkuNameEs] = useState('');
  const [newSkuMotherDoughId, setNewSkuMotherDoughId] = useState('');
  const [newSkuRawWeightG, setNewSkuRawWeightG] = useState(120);
  const [newSkuBakeLossPct, setNewSkuBakeLossPct] = useState(12);

  // Status
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSubRecipeIntoEditor = (sub: LoadedSubRecipe) => {
    setEditingSubId(sub.id);
    setSubNameEn(sub.nameEn);
    setSubNameEs(sub.nameEs ?? '');
    setSubPrepOffsetDays(Math.abs(sub.prepOffsetDays));
    setSubYieldWeightG(sub.yieldWeightG);
    const sumLines = sub.lines.reduce((s, l) => s + l.weightG, 0);
    setAutoSyncYield(Math.abs(sumLines - sub.yieldWeightG) < 0.5);
    setSubNotes(sub.notes);
    setSubLines(
      sub.lines.length > 0
        ? sub.lines.map((l) => ({
            localKey: makeKey('srl'),
            ingredientId: l.ingredientId,
            weightG: l.weightG,
          }))
        : [
            {
              localKey: makeKey('srl'),
              ingredientId: ingredients[0]?.id ?? '',
              weightG: 0,
            },
          ]
    );
    setStatusMsg(null);
    setError(null);
  };

  const resetNewSubRecipe = (firstIngId?: string) => {
    setEditingSubId(null);
    setSubNameEn('');
    setSubNameEs('');
    setSubPrepOffsetDays(1);
    setSubYieldWeightG(0);
    setAutoSyncYield(true);
    setSubNotes('');
    setSubLines([
      {
        localKey: makeKey('srl'),
        ingredientId: firstIngId ?? ingredients[0]?.id ?? '',
        weightG: 0,
      },
    ]);
    setStatusMsg(null);
    setError(null);
  };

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
          ingRes,
          costRes,
          doughRes,
          skuRes,
          subRes,
          subLineRes,
          addRes,
        ] = await Promise.all([
          supabase
            .from('ingredients')
            .select('id, name_en, name_es')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('ingredient_costs')
            .select('ingredient_id, cost_per_kg, cost_input_mode')
            .eq('bakery_id', activeBakeryId),
          supabase
            .from('mother_doughs')
            .select('id, name_en')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('skus')
            .select(
              'id, mother_dough_id, name_en, name_es, unit_raw_weight_g, bake_loss_pct, active'
            )
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sub_recipes')
            .select('id, name_en, name_es, prep_offset_days, yield_weight_g, notes')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sub_recipe_lines')
            .select('sub_recipe_id, ingredient_id, weight_g, sort_order')
            .eq('bakery_id', activeBakeryId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('sku_additions')
            .select(
              'id, sku_id, ingredient_id, sub_recipe_id, calc_mode, amount, stage, prep_offset_days, sort_order'
            )
            .eq('bakery_id', activeBakeryId)
            .order('sort_order', { ascending: true }),
        ]);

        if (!active) return;

        const firstErr =
          ingRes.error ||
          costRes.error ||
          doughRes.error ||
          skuRes.error ||
          subRes.error ||
          subLineRes.error ||
          addRes.error;

        if (firstErr) throw new Error(firstErr.message);

        const loadedIngs: SimpleIngredient[] = (ingRes.data ?? []).map((r) => ({
          id: r.id,
          nameEn: r.name_en,
          nameEs: r.name_es ?? null,
        }));

        const loadedCosts: Record<string, IngredientCostRecord> = {};
        for (const row of costRes.data ?? []) {
          loadedCosts[row.ingredient_id] = {
            ingredientId: row.ingredient_id,
            costPerKg: Number(row.cost_per_kg ?? 0),
            costInputMode: normalizeCostMode(row.cost_input_mode),
          };
        }

        const loadedDoughs: SimpleMotherDough[] = (doughRes.data ?? []).map(
          (d) => ({
            id: d.id,
            nameEn: d.name_en,
          })
        );

        const loadedSkus: SimpleSku[] = (skuRes.data ?? [])
          .filter((s) => s.active !== false)
          .map((s) => ({
            id: s.id,
            motherDoughId: s.mother_dough_id,
            nameEn: s.name_en,
            nameEs: s.name_es ?? null,
            unitRawWeightG: Number(s.unit_raw_weight_g ?? 900),
            bakeLossPct: Number(s.bake_loss_pct ?? 12),
          }));

        const linesBySub = new Map<
          string,
          Array<{ ingredientId: string; weightG: number }>
        >();
        for (const row of subLineRes.data ?? []) {
          const list = linesBySub.get(row.sub_recipe_id) ?? [];
          list.push({
            ingredientId: row.ingredient_id,
            weightG: Number(row.weight_g ?? 0),
          });
          linesBySub.set(row.sub_recipe_id, list);
        }

        const loadedSubs: LoadedSubRecipe[] = (subRes.data ?? []).map((s) => ({
          id: s.id,
          nameEn: s.name_en,
          nameEs: s.name_es ?? null,
          prepOffsetDays: Math.abs(Number(s.prep_offset_days ?? 0)),
          yieldWeightG: Number(s.yield_weight_g ?? 0),
          notes: s.notes ?? '',
          lines: linesBySub.get(s.id) ?? [],
        }));

        const loadedAdds: Record<string, SkuAdditionDraft[]> = {};
        for (const row of addRes.data ?? []) {
          const list = loadedAdds[row.sku_id] ?? [];
          const isSub = Boolean(row.sub_recipe_id && !row.ingredient_id);
          list.push({
            localKey: row.id || makeKey('add'),
            sourceType: isSub ? 'sub_recipe' : 'ingredient',
            ingredientId: row.ingredient_id ?? '',
            subRecipeId: row.sub_recipe_id ?? '',
            calcMode: normalizeCalcMode(row.calc_mode),
            amount: Number(row.amount ?? 0),
            stage: normalizeAdditionStage(row.stage),
            prepOffsetDays: Math.abs(Number(row.prep_offset_days ?? 0)),
          });
          loadedAdds[row.sku_id] = list;
        }

        setIngredients(loadedIngs);
        setCostsByIngredientId(loadedCosts);
        setMotherDoughs(loadedDoughs);
        setSkus(loadedSkus);
        setSubRecipes(loadedSubs);
        setAdditionsBySkuId(loadedAdds);

        if (loadedDoughs.length > 0) {
          setNewSkuMotherDoughId(loadedDoughs[0].id);
        }

        if (loadedSubs.length > 0) {
          const first = loadedSubs[0];
          setEditingSubId(first.id);
          setSubNameEn(first.nameEn);
          setSubNameEs(first.nameEs ?? '');
          setSubPrepOffsetDays(Math.abs(first.prepOffsetDays));
          setSubYieldWeightG(first.yieldWeightG);
          const sumLines = first.lines.reduce((s, l) => s + l.weightG, 0);
          setAutoSyncYield(Math.abs(sumLines - first.yieldWeightG) < 0.5);
          setSubNotes(first.notes);
          setSubLines(
            first.lines.length > 0
              ? first.lines.map((l) => ({
                  localKey: makeKey('srl'),
                  ingredientId: l.ingredientId,
                  weightG: l.weightG,
                }))
              : [
                  {
                    localKey: makeKey('srl'),
                    ingredientId: loadedIngs[0]?.id ?? '',
                    weightG: 0,
                  },
                ]
          );
        } else {
          setSubLines([
            {
              localKey: makeKey('srl'),
              ingredientId: loadedIngs[0]?.id ?? '',
              weightG: 0,
            },
          ]);
        }

        if (loadedSkus.length > 0) {
          const firstSkuId = loadedSkus[0].id;
          setSelectedSkuId(firstSkuId);
          setCurrentAdditions(loadedAdds[firstSkuId] ?? []);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load sub-recipes and SKU additions.'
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

  const totalDraftInputWeightG = useMemo(
    () => subLines.reduce((sum, l) => sum + (l.weightG || 0), 0),
    [subLines]
  );

  const effectiveDraftYieldG = autoSyncYield
    ? totalDraftInputWeightG
    : subYieldWeightG;

  const draftSubCostStats = useMemo(() => {
    const batchCost = subLines.reduce((sum, l) => {
      const perG = (costsByIngredientId[l.ingredientId]?.costPerKg ?? 0) / 1000;
      return sum + (l.weightG || 0) * perG;
    }, 0);
    const perG =
      effectiveDraftYieldG > 0 ? batchCost / effectiveDraftYieldG : 0;
    return {
      batchCost,
      perKg: perG * 1000,
      perG,
    };
  }, [subLines, costsByIngredientId, effectiveDraftYieldG]);

  const subRecipesById = useMemo(() => {
    const map: Record<string, LoadedSubRecipe> = {};
    for (const s of subRecipes) map[s.id] = s;
    return map;
  }, [subRecipes]);

  const selectedSku = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) ?? null,
    [skus, selectedSkuId]
  );

  const handleSelectSku = (skuId: string) => {
    setSelectedSkuId(skuId);
    setCurrentAdditions(additionsBySkuId[skuId] ?? []);
    setStatusMsg(null);
    setError(null);
  };

  const handleSaveSubRecipe = async () => {
    if (!bakeryId) return;
    const trimmedName = subNameEn.trim();
    if (!trimmedName) {
      setError('Enter a name for the sub-recipe before saving.');
      return;
    }

    const validLines = subLines.filter(
      (l) => l.ingredientId && l.weightG > 0
    );
    if (validLines.length === 0) {
      setError('Add at least one ingredient with a weight greater than 0g.');
      return;
    }

    const finalYield =
      effectiveDraftYieldG > 0 ? effectiveDraftYieldG : totalDraftInputWeightG;

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      let savedId = editingSubId;
      const cleanLeadDays = Math.max(0, Math.round(subPrepOffsetDays));
      const payload = {
        name_en: trimmedName,
        name_es: subNameEs.trim() || null,
        prep_offset_days: toDbPrepOffset(cleanLeadDays),
        yield_weight_g: roundTo(finalYield, 2),
        notes: subNotes.trim() || null,
      };

      if (savedId) {
        const { error: updErr } = await supabase
          .from('sub_recipes')
          .update(payload)
          .eq('id', savedId)
          .eq('bakery_id', bakeryId);

        if (updErr) throw new Error(updErr.message);

        const { error: delErr } = await supabase
          .from('sub_recipe_lines')
          .delete()
          .eq('sub_recipe_id', savedId)
          .eq('bakery_id', bakeryId);

        if (delErr) throw new Error(delErr.message);
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('sub_recipes')
          .insert({
            bakery_id: bakeryId,
            ...payload,
          })
          .select('id')
          .single();

        if (insErr || !inserted) {
          throw new Error(insErr?.message || 'Failed to create sub-recipe.');
        }
        savedId = inserted.id;
      }

      const lineRows = validLines.map((l, idx) => ({
        bakery_id: bakeryId,
        sub_recipe_id: savedId,
        ingredient_id: l.ingredientId,
        weight_g: roundTo(l.weightG, 2),
        sort_order: idx,
      }));

      const { error: linesInsErr } = await supabase
        .from('sub_recipe_lines')
        .insert(lineRows);

      if (linesInsErr) throw new Error(linesInsErr.message);

      const savedSub: LoadedSubRecipe = {
        id: savedId!,
        nameEn: trimmedName,
        nameEs: subNameEs.trim() || null,
        prepOffsetDays: cleanLeadDays,
        yieldWeightG: roundTo(finalYield, 2),
        notes: subNotes.trim(),
        lines: validLines.map((l) => ({
          ingredientId: l.ingredientId,
          weightG: roundTo(l.weightG, 2),
        })),
      };

      setSubRecipes((prev) => {
        const exists = prev.some((s) => s.id === savedSub.id);
        const next = exists
          ? prev.map((s) => (s.id === savedSub.id ? savedSub : s))
          : [...prev, savedSub];
        return next.sort((a, b) => a.nameEn.localeCompare(b.nameEn));
      });
      setEditingSubId(savedSub.id);
      setSubYieldWeightG(savedSub.yieldWeightG);
      setStatusMsg(`Saved "${savedSub.nameEn}"!`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save sub-recipe.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubRecipe = async () => {
    if (!bakeryId || !editingSubId) return;
    if (!window.confirm('Delete this sub-recipe and its lines?')) return;

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: delLinesErr } = await supabase
        .from('sub_recipe_lines')
        .delete()
        .eq('sub_recipe_id', editingSubId)
        .eq('bakery_id', bakeryId);
      if (delLinesErr) throw new Error(delLinesErr.message);

      const { error: delSubErr } = await supabase
        .from('sub_recipes')
        .delete()
        .eq('id', editingSubId)
        .eq('bakery_id', bakeryId);
      if (delSubErr) throw new Error(delSubErr.message);

      const remaining = subRecipes.filter((s) => s.id !== editingSubId);
      setSubRecipes(remaining);
      if (remaining.length > 0) {
        loadSubRecipeIntoEditor(remaining[0]);
      } else {
        resetNewSubRecipe();
      }
      setStatusMsg('Sub-recipe deleted.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete sub-recipe.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSku = async () => {
    if (!bakeryId) return;
    const trimmed = newSkuNameEn.trim();
    if (!trimmed) {
      setError('Enter a name for the new SKU.');
      return;
    }
    if (!newSkuMotherDoughId) {
      setError('Select a Mother Dough for this SKU.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { data: inserted, error: insErr } = await supabase
        .from('skus')
        .insert({
          bakery_id: bakeryId,
          mother_dough_id: newSkuMotherDoughId,
          name_en: trimmed,
          name_es: newSkuNameEs.trim() || null,
          unit_raw_weight_g: Math.max(1, newSkuRawWeightG),
          bake_loss_pct: Math.max(0, newSkuBakeLossPct),
          is_scrap_sink: false,
          oven_units_per_load: 1,
          rack_units_per_pan: 1,
          active: true,
        })
        .select(
          'id, mother_dough_id, name_en, name_es, unit_raw_weight_g, bake_loss_pct'
        )
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || 'Failed to create SKU.');
      }

      const created: SimpleSku = {
        id: inserted.id,
        motherDoughId: inserted.mother_dough_id,
        nameEn: inserted.name_en,
        nameEs: inserted.name_es ?? null,
        unitRawWeightG: Number(inserted.unit_raw_weight_g ?? 900),
        bakeLossPct: Number(inserted.bake_loss_pct ?? 12),
      };

      setSkus((prev) =>
        [...prev, created].sort((a, b) => a.nameEn.localeCompare(b.nameEn))
      );
      setSelectedSkuId(created.id);
      setCurrentAdditions([]);
      setNewSkuNameEn('');
      setNewSkuNameEs('');
      setShowNewSkuForm(false);
      setStatusMsg(`Created SKU "${created.nameEn}"!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create SKU.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAdditionRow = () => {
    const defaultToSub = subRecipes.length > 0;
    setCurrentAdditions((prev) => [
      ...prev,
      {
        localKey: makeKey('add'),
        sourceType: defaultToSub ? 'sub_recipe' : 'ingredient',
        ingredientId: defaultToSub ? '' : ingredients[0]?.id ?? '',
        subRecipeId: defaultToSub ? subRecipes[0]?.id ?? '' : '',
        calcMode: 'fixed_g_per_unit',
        amount: 30,
        stage: 'filling',
        prepOffsetDays: defaultToSub
          ? Math.abs(subRecipes[0]?.prepOffsetDays ?? 0)
          : 0,
      },
    ]);
  };

  const handleSaveAdditions = async () => {
    if (!bakeryId || !selectedSkuId) return;

    const validAdds = currentAdditions.filter((a) => {
      if (a.amount <= 0) return false;
      if (a.sourceType === 'sub_recipe') return Boolean(a.subRecipeId);
      return Boolean(a.ingredientId);
    });

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: delErr } = await supabase
        .from('sku_additions')
        .delete()
        .eq('sku_id', selectedSkuId)
        .eq('bakery_id', bakeryId);

      if (delErr) throw new Error(delErr.message);

      if (validAdds.length > 0) {
        const rows = validAdds.map((a, idx) => ({
          bakery_id: bakeryId,
          sku_id: selectedSkuId,
          ingredient_id: a.sourceType === 'ingredient' ? a.ingredientId : null,
          sub_recipe_id: a.sourceType === 'sub_recipe' ? a.subRecipeId : null,
          calc_mode: a.calcMode,
          amount: roundTo(a.amount, 2),
          stage: a.stage,
          prep_offset_days: toDbPrepOffset(a.prepOffsetDays),
          sort_order: idx,
        }));

        const { error: insErr } = await supabase
          .from('sku_additions')
          .insert(rows);

        if (insErr) throw new Error(insErr.message);
      }

      setAdditionsBySkuId((prev) => ({
        ...prev,
        [selectedSkuId]: validAdds,
      }));
      setCurrentAdditions(validAdds);
      setStatusMsg('SKU additions saved! Labels & Bench Sheets updated.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save SKU additions.'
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
              BenchOS · Sub-Recipes &amp; SKU Additions
            </h1>
            <p className="text-sm text-stone-400">
              Build fillings, creams, and toppings, then attach them to SKUs for bench sheets and FDA labels.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('sub_recipes');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'sub_recipes'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              1. Sub-Recipes ({subRecipes.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('sku_additions');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'sku_additions'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              2. SKU Additions ({skus.length} SKUs)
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
            Loading sub-recipes, SKUs, and ingredient costs...
          </div>
        ) : activeTab === 'sub_recipes' ? (
          /* TAB 1: SUB-RECIPE BUILDER */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Sidebar: Saved Sub-Recipes */}
            <aside className="lg:col-span-4 bg-stone-900 border border-stone-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-stone-100">
                  Saved Sub-Recipes
                </h2>
                <button
                  type="button"
                  onClick={() => resetNewSubRecipe()}
                  className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-stone-950 cursor-pointer"
                >
                  + New
                </button>
              </div>

              {subRecipes.length === 0 ? (
                <p className="text-xs text-stone-400 py-2">
                  No sub-recipes yet. Build something like Frangipane, Pastry Cream, or Cinnamon Sugar on the right.
                </p>
              ) : (
                <div className="space-y-2">
                  {subRecipes.map((sub) => {
                    const perG = calculateSubRecipeCostPerGram(
                      sub,
                      costsByIngredientId
                    );
                    const isSelected = editingSubId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => loadSubRecipeIntoEditor(sub)}
                        className={`w-full text-left p-3 rounded-lg border transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-500'
                            : 'bg-stone-950 border-stone-800 hover:border-stone-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm text-stone-100">
                            {sub.nameEn}
                          </span>
                          <span className="text-[11px] text-stone-400">
                            {sub.prepOffsetDays > 0
                              ? `Day -${sub.prepOffsetDays}`
                              : 'Bake Day'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-400 mt-1">
                          <span>
                            Yield: {formatWeight(sub.yieldWeightG)} (
                            {sub.lines.length} ing.)
                          </span>
                          <span className="font-mono text-amber-300">
                            {formatMoney(perG * 1000)}/kg
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Right Editor: Sub-Recipe Form */}
            <section className="lg:col-span-8 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                <h2 className="text-lg font-semibold text-stone-100">
                  {editingSubId ? 'Edit Sub-Recipe' : 'Create New Sub-Recipe'}
                </h2>
                <div className="flex items-center gap-2">
                  {editingSubId && (
                    <button
                      type="button"
                      onClick={handleDeleteSubRecipe}
                      disabled={saving}
                      className="px-3 py-1.5 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-800 text-xs font-medium text-red-200 cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveSubRecipe}
                    disabled={saving}
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save Sub-Recipe'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Sub-Recipe Name (EN)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Almond Frangipane"
                    value={subNameEn}
                    onChange={(e) => setSubNameEn(e.target.value)}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Spanish Name (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Crema de almendra"
                    value={subNameEs}
                    onChange={(e) => setSubNameEs(e.target.value)}
                    className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Prep Lead Time (Days Before Bake)
                  </label>
                  <DecimalInput
                    integerOnly
                    min={0}
                    placeholder="1"
                    value={subPrepOffsetDays}
                    onChange={setSubPrepOffsetDays}
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Finished Yield Weight (g)
                  </label>
                  {autoSyncYield ? (
                    <div className="w-full rounded-md bg-stone-950/60 border border-stone-800 px-3 py-1.5 text-sm font-mono text-amber-300">
                      {roundTo(totalDraftInputWeightG, 1)} g (auto)
                    </div>
                  ) : (
                    <DecimalInput
                      min={1}
                      suffix="g"
                      value={subYieldWeightG}
                      onChange={setSubYieldWeightG}
                    />
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-stone-300 pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncYield}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAutoSyncYield(checked);
                      if (!checked && subYieldWeightG === 0) {
                        setSubYieldWeightG(totalDraftInputWeightG);
                      }
                    }}
                    className="accent-amber-500"
                  />
                  Yield = sum of ingredients
                </label>
              </div>

              {/* Ingredient Lines */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-stone-200">
                    Ingredients (Batch Weights)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setSubLines((prev) => [
                        ...prev,
                        {
                          localKey: makeKey('srl'),
                          ingredientId: ingredients[0]?.id ?? '',
                          weightG: 0,
                        },
                      ])
                    }
                    className="px-3 py-1 rounded-md bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                  >
                    + Add Ingredient
                  </button>
                </div>

                {ingredients.length === 0 ? (
                  <p className="text-xs text-stone-400">
                    No ingredients found yet. Add ingredients on the Formula Bench first.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {subLines.map((line) => {
                      const perKg =
                        costsByIngredientId[line.ingredientId]?.costPerKg ?? 0;
                      const lineCost = (line.weightG / 1000) * perKg;
                      return (
                        <div
                          key={line.localKey}
                          className="grid grid-cols-12 gap-2 items-center bg-stone-950 border border-stone-800 rounded-lg p-2.5"
                        >
                          <div className="col-span-6">
                            <select
                              value={line.ingredientId}
                              onChange={(e) =>
                                setSubLines((prev) =>
                                  prev.map((row) =>
                                    row.localKey === line.localKey
                                      ? { ...row, ingredientId: e.target.value }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                            >
                              <option value="">Select ingredient...</option>
                              {ingredients.map((ing) => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.nameEn}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-3">
                            <DecimalInput
                              suffix="g"
                              value={line.weightG}
                              onChange={(val) =>
                                setSubLines((prev) =>
                                  prev.map((row) =>
                                    row.localKey === line.localKey
                                      ? { ...row, weightG: val }
                                      : row
                                  )
                                )
                              }
                            />
                          </div>
                          <div className="col-span-2 text-right font-mono text-xs text-stone-400">
                            {formatMoney(lineCost, 2)}
                          </div>
                          <div className="col-span-1 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSubLines((prev) =>
                                  prev.filter(
                                    (row) => row.localKey !== line.localKey
                                  )
                                )
                              }
                              className="text-xs text-stone-500 hover:text-red-400 cursor-pointer px-1"
                              title="Remove line"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Cost & Yield Summary Strip */}
              <div className="grid grid-cols-3 gap-3 bg-stone-950 border border-stone-800 rounded-lg p-3.5 text-xs">
                <div>
                  <div className="text-stone-400">Batch Yield</div>
                  <div className="text-base font-bold text-stone-100 mt-0.5">
                    {formatWeight(effectiveDraftYieldG)}
                  </div>
                </div>
                <div>
                  <div className="text-stone-400">Est. Batch Cost</div>
                  <div className="text-base font-bold text-stone-100 mt-0.5">
                    {formatMoney(draftSubCostStats.batchCost)}
                  </div>
                </div>
                <div>
                  <div className="text-stone-400">Cost per kg</div>
                  <div className="text-base font-bold text-amber-400 mt-0.5">
                    {formatMoney(draftSubCostStats.perKg)}/kg
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-stone-400 mb-1">
                  Prep Notes / Method (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g., Paddle butter and sugar on speed 1, add eggs slowly, refrigerate overnight."
                  value={subNotes}
                  onChange={(e) => setSubNotes(e.target.value)}
                  className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-2 text-xs text-stone-100"
                />
              </div>
            </section>
          </div>
        ) : (
          /* TAB 2: SKU ADDITIONS & BRANCHING */
          <div className="space-y-6">
            {/* SKU Selector + Create New SKU Drawer */}
            <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex-1 min-w-[240px]">
                  <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
                    Select SKU to Configure Additions
                  </label>
                  {skus.length === 0 ? (
                    <p className="text-sm text-stone-400">
                      No SKUs created yet. Click &ldquo;+ New SKU from Mother Dough&rdquo; to create your first one.
                    </p>
                  ) : (
                    <select
                      value={selectedSkuId}
                      onChange={(e) => handleSelectSku(e.target.value)}
                      className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
                    >
                      {skus.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nameEn} ({s.unitRawWeightG}g raw ·{' '}
                          {(additionsBySkuId[s.id] ?? []).length} additions)
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewSkuForm((prev) => !prev)}
                  className="px-4 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-sm font-medium text-stone-200 cursor-pointer"
                >
                  {showNewSkuForm
                    ? 'Cancel New SKU'
                    : '+ New SKU from Mother Dough'}
                </button>
              </div>

              {showNewSkuForm && (
                <div className="pt-4 border-t border-stone-800 space-y-3">
                  <h3 className="text-sm font-semibold text-amber-400">
                    Branch a New SKU from a Saved Mother Dough
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        Mother Dough
                      </label>
                      <select
                        value={newSkuMotherDoughId}
                        onChange={(e) =>
                          setNewSkuMotherDoughId(e.target.value)
                        }
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      >
                        {motherDoughs.map((md) => (
                          <option key={md.id} value={md.id}>
                            {md.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        SKU Name (EN)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Almond Croissant"
                        value={newSkuNameEn}
                        onChange={(e) => setNewSkuNameEn(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        Spanish Name (Opt.)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Croissant de almendra"
                        value={newSkuNameEs}
                        onChange={(e) => setNewSkuNameEs(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        Unit Raw Wt (g)
                      </label>
                      <DecimalInput
                        min={1}
                        suffix="g"
                        value={newSkuRawWeightG}
                        onChange={setNewSkuRawWeightG}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-400 mb-1">
                        Bake Loss (%)
                      </label>
                      <DecimalInput
                        suffix="%"
                        value={newSkuBakeLossPct}
                        onChange={setNewSkuBakeLossPct}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleCreateSku}
                      disabled={saving}
                      className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-semibold text-stone-950 cursor-pointer"
                    >
                      {saving ? 'Creating...' : 'Create SKU'}
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Additions List for Selected SKU */}
            {selectedSku && (
              <section className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                  <div>
                    <h2 className="text-lg font-semibold text-stone-100">
                      Additions for {selectedSku.nameEn}
                    </h2>
                    <p className="text-xs text-stone-400">
                      Attach fold-ins (like roasted garlic or walnuts), fillings (like frangipane), or toppings (like sesame seeds).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddAdditionRow}
                      className="px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                    >
                      + Add Line
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAdditions}
                      disabled={saving}
                      className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                    >
                      {saving ? 'Saving...' : 'Save Additions'}
                    </button>
                  </div>
                </div>

                {currentAdditions.length === 0 ? (
                  <p className="text-sm text-stone-400 py-4">
                    No additions attached to {selectedSku.nameEn} yet. Click &ldquo;+ Add Line&rdquo; to attach an ingredient or sub-recipe.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {currentAdditions.map((add) => {
                      const estWeightG =
                        add.calcMode === 'pct_of_base_dough'
                          ? selectedSku.unitRawWeightG * (add.amount / 100)
                          : add.amount;

                      let estUnitCost = 0;
                      if (add.sourceType === 'ingredient' && add.ingredientId) {
                        const perG =
                          (costsByIngredientId[add.ingredientId]?.costPerKg ??
                            0) / 1000;
                        estUnitCost = estWeightG * perG;
                      } else if (
                        add.sourceType === 'sub_recipe' &&
                        add.subRecipeId &&
                        subRecipesById[add.subRecipeId]
                      ) {
                        const perG = calculateSubRecipeCostPerGram(
                          subRecipesById[add.subRecipeId],
                          costsByIngredientId
                        );
                        estUnitCost = estWeightG * perG;
                      }

                      return (
                        <div
                          key={add.localKey}
                          className="bg-stone-950 border border-stone-800 rounded-lg p-3.5 space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                            {/* Source Type */}
                            <div className="lg:col-span-2">
                              <label className="block text-xs text-stone-400 mb-1">
                                Source
                              </label>
                              <select
                                value={add.sourceType}
                                onChange={(e) => {
                                  const nextType = e.target
                                    .value as AdditionSourceType;
                                  setCurrentAdditions((prev) =>
                                    prev.map((row) =>
                                      row.localKey === add.localKey
                                        ? {
                                            ...row,
                                            sourceType: nextType,
                                            ingredientId:
                                              nextType === 'ingredient'
                                                ? row.ingredientId ||
                                                  ingredients[0]?.id ||
                                                  ''
                                                : '',
                                            subRecipeId:
                                              nextType === 'sub_recipe'
                                                ? row.subRecipeId ||
                                                  subRecipes[0]?.id ||
                                                  ''
                                                : '',
                                          }
                                        : row
                                    )
                                  );
                                }}
                                className="w-full rounded-md bg-stone-900 border border-stone-700 px-2 py-1.5 text-xs text-stone-100"
                              >
                                <option value="sub_recipe">Sub-Recipe</option>
                                <option value="ingredient">
                                  Raw Ingredient
                                </option>
                              </select>
                            </div>

                            {/* Picker */}
                            <div className="lg:col-span-3">
                              <label className="block text-xs text-stone-400 mb-1">
                                {add.sourceType === 'sub_recipe'
                                  ? 'Sub-Recipe'
                                  : 'Ingredient'}
                              </label>
                              {add.sourceType === 'sub_recipe' ? (
                                <select
                                  value={add.subRecipeId}
                                  onChange={(e) => {
                                    const subId = e.target.value;
                                    const sub = subRecipesById[subId];
                                    setCurrentAdditions((prev) =>
                                      prev.map((row) =>
                                        row.localKey === add.localKey
                                          ? {
                                              ...row,
                                              subRecipeId: subId,
                                              prepOffsetDays: Math.abs(
                                                sub?.prepOffsetDays ??
                                                  row.prepOffsetDays
                                              ),
                                            }
                                          : row
                                      )
                                    );
                                  }}
                                  className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                                >
                                  <option value="">Select sub-recipe...</option>
                                  {subRecipes.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.nameEn}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <select
                                  value={add.ingredientId}
                                  onChange={(e) =>
                                    setCurrentAdditions((prev) =>
                                      prev.map((row) =>
                                        row.localKey === add.localKey
                                          ? {
                                              ...row,
                                              ingredientId: e.target.value,
                                            }
                                          : row
                                      )
                                    )
                                  }
                                  className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                                >
                                  <option value="">Select ingredient...</option>
                                  {ingredients.map((ing) => (
                                    <option key={ing.id} value={ing.id}>
                                      {ing.nameEn}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>

                            {/* Stage */}
                            <div className="lg:col-span-2">
                              <label className="block text-xs text-stone-400 mb-1">
                                Stage
                              </label>
                              <select
                                value={add.stage}
                                onChange={(e) =>
                                  setCurrentAdditions((prev) =>
                                    prev.map((row) =>
                                      row.localKey === add.localKey
                                        ? {
                                            ...row,
                                            stage: normalizeAdditionStage(
                                              e.target.value
                                            ),
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="w-full rounded-md bg-stone-900 border border-stone-700 px-2 py-1.5 text-xs text-stone-100"
                              >
                                <option value="fold_in">Fold-In</option>
                                <option value="filling">Filling</option>
                                <option value="topping">Topping</option>
                              </select>
                            </div>

                            {/* Calc Mode */}
                            <div className="lg:col-span-2">
                              <label className="block text-xs text-stone-400 mb-1">
                                Calc Mode
                              </label>
                              <select
                                value={add.calcMode}
                                onChange={(e) =>
                                  setCurrentAdditions((prev) =>
                                    prev.map((row) =>
                                      row.localKey === add.localKey
                                        ? {
                                            ...row,
                                            calcMode: normalizeCalcMode(
                                              e.target.value
                                            ),
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="w-full rounded-md bg-stone-900 border border-stone-700 px-2 py-1.5 text-xs text-stone-100"
                              >
                                <option value="fixed_g_per_unit">
                                  Fixed g / unit
                                </option>
                                <option value="pct_of_base_dough">
                                  % of base dough
                                </option>
                              </select>
                            </div>

                            {/* Amount */}
                            <div className="lg:col-span-1">
                              <label className="block text-xs text-stone-400 mb-1">
                                {add.calcMode === 'pct_of_base_dough'
                                  ? '%'
                                  : 'g'}
                              </label>
                              <DecimalInput
                                value={add.amount}
                                onChange={(val) =>
                                  setCurrentAdditions((prev) =>
                                    prev.map((row) =>
                                      row.localKey === add.localKey
                                        ? { ...row, amount: val }
                                        : row
                                    )
                                  )
                                }
                              />
                            </div>

                            {/* Prep Offset */}
                            <div className="lg:col-span-1">
                              <label className="block text-xs text-stone-400 mb-1">
                                Day -
                              </label>
                              <DecimalInput
                                integerOnly
                                value={add.prepOffsetDays}
                                onChange={(val) =>
                                  setCurrentAdditions((prev) =>
                                    prev.map((row) =>
                                      row.localKey === add.localKey
                                        ? { ...row, prepOffsetDays: val }
                                        : row
                                    )
                                  )
                                }
                              />
                            </div>

                            {/* Remove */}
                            <div className="lg:col-span-1 text-right pb-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setCurrentAdditions((prev) =>
                                    prev.filter(
                                      (row) => row.localKey !== add.localKey
                                    )
                                  )
                                }
                                className="text-xs text-stone-500 hover:text-red-400 cursor-pointer px-1.5"
                                title="Remove addition"
                              >
                                ✕
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs text-stone-400 pt-1 border-t border-stone-800/70">
                            <span>
                              Per unit: ~{roundTo(estWeightG, 1)} g
                            </span>
                            <span className="font-mono text-amber-300">
                              Est. addition cost: {formatMoney(estUnitCost, 3)}
                              /unit
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}