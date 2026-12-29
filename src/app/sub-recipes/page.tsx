'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ensureDefaultSkuForDough } from '@/lib/supabase/ensureDefaultSku';
import {
  getEffectiveTier,
  getPlanLimits,
  type PlanTier,
} from '@/lib/plans';
import { UpgradeGate } from '@/components/UpgradeGate';
import {
  AdditionCalcMode,
  AdditionStage,
  roundTo,
} from '@/lib/math/types';
import RecipeImportModal, {
  ImportedRecipePayload,
} from '@/components/RecipeImportModal';

type ActiveTab = 'builder' | 'attach';

interface IngredientOption {
  id: string;
  nameEn: string;
  nameEs: string | null;
}

interface SubRecipeLineDraft {
  tempId: string;
  ingredientId: string;
  weightG: number;
}

interface SubRecipeItem {
  id: string;
  nameEn: string;
  nameEs: string;
  prepOffsetDays: number;
  yieldWeightG: number;
  lines: SubRecipeLineDraft[];
}

interface SkuOption {
  id: string;
  motherDoughId: string | null;
  nameEn: string;
  unitRawWeightG: number;
  isDraft?: boolean;
}

interface SkuAdditionItem {
  id: string;
  skuId: string;
  ingredientId: string | null;
  subRecipeId: string | null;
  calcMode: AdditionCalcMode;
  amount: number;
  stage: AdditionStage;
  prepOffsetDays: number;
}

function normalizeCalcMode(val: string | null | undefined): AdditionCalcMode {
  return val === 'pct_of_base_dough' ? 'pct_of_base_dough' : 'fixed_g_per_unit';
}

function normalizeAdditionStage(val: string | null | undefined): AdditionStage {
  if (val === 'filling' || val === 'topping') return val;
  return 'fold_in';
}

function formatStageLabel(stage: AdditionStage): string {
  if (stage === 'filling') return 'Filling';
  if (stage === 'topping') return 'Topping';
  return 'Fold-In';
}

function makeTempId(): string {
  return `line_${Math.random().toString(36).slice(2, 10)}`;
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

export default function SubRecipesPage() {
  const supabase = useMemo(() => createClient(), []);

  const [bakeryId, setBakeryId] = useState<string | null>(null);
  const [effectiveTier, setEffectiveTier] = useState<PlanTier>('free');
  const [activeTab, setActiveTab] = useState<ActiveTab>('builder');

  // Master data
  const [ingredients, setIngredients] = useState<IngredientOption[]>([]);
  const [subRecipes, setSubRecipes] = useState<SubRecipeItem[]>([]);
  const [skus, setSkus] = useState<SkuOption[]>([]);
  const [additions, setAdditions] = useState<SkuAdditionItem[]>([]);

  // Sub-Recipe Builder state
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState<string>('');
  const [nameEs, setNameEs] = useState<string>('');
  const [prepOffsetDays, setPrepOffsetDays] = useState<number>(1);
  const [yieldOverrideG, setYieldOverrideG] = useState<number>(0);
  const [lines, setLines] = useState<SubRecipeLineDraft[]>([]);

  // Inline Custom Ingredient Creator state
  const [showCustomIngForm, setShowCustomIngForm] = useState<boolean>(false);
  const [customIngNameEn, setCustomIngNameEn] = useState<string>('');
  const [customIngNameEs, setCustomIngNameEs] = useState<string>('');
  const [customIngWeightG, setCustomIngWeightG] = useState<number>(100);
  const [creatingCustomIng, setCreatingCustomIng] = useState<boolean>(false);

  // SKU Attachment state (with search filter for 80+ SKU catalogs)
  const [skuSearch, setSkuSearch] = useState<string>('');
  const [selectedSkuId, setSelectedSkuId] = useState<string>('');
  const [attachSourceType, setAttachSourceType] = useState<
    'sub_recipe' | 'ingredient'
  >('sub_recipe');
  const [attachSubRecipeId, setAttachSubRecipeId] = useState<string>('');
  const [attachIngredientId, setAttachIngredientId] = useState<string>('');
  const [attachStage, setAttachStage] = useState<AdditionStage>('filling');
  const [attachCalcMode, setAttachCalcMode] =
    useState<AdditionCalcMode>('fixed_g_per_unit');
  const [attachAmount, setAttachAmount] = useState<number>(30);
  const [attachPrepOffset, setAttachPrepOffset] = useState<number>(0);

  // UI state
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Plan limits
  const planLimits = getPlanLimits(effectiveTier);
  const hasFiniteSubCap = Number.isFinite(planLimits.maxSubRecipes);
  const atSubRecipeLimit =
    hasFiniteSubCap && subRecipes.length >= planLimits.maxSubRecipes;
  const isBlockedNewSubSave = !editingSubId && atSubRecipeLimit;

  const loadSubRecipeIntoEditor = (sub: SubRecipeItem) => {
    setEditingSubId(sub.id);
    setNameEn(sub.nameEn);
    setNameEs(sub.nameEs);
    setPrepOffsetDays(sub.prepOffsetDays);
    setYieldOverrideG(sub.yieldWeightG);
    setLines(
      sub.lines.length > 0
        ? sub.lines.map((l) => ({ ...l }))
        : ingredients.length > 0
        ? [{ tempId: makeTempId(), ingredientId: ingredients[0].id, weightG: 0 }]
        : []
    );
    setStatusMsg(null);
    setError(null);
  };

  const resetNewSubRecipe = (defaultIngId?: string) => {
    setEditingSubId(null);
    setNameEn('');
    setNameEs('');
    setPrepOffsetDays(1);
    setYieldOverrideG(0);
    const firstId = defaultIngId ?? ingredients[0]?.id ?? '';
    setLines(
      firstId ? [{ tempId: makeTempId(), ingredientId: firstId, weightG: 0 }] : []
    );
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
          bakeryRes,
          ingRes,
          subRes,
          subLinesRes,
          skusRes,
          doughsRes,
          addRes,
        ] = await Promise.all([
          supabase
            .from('bakeries')
            .select('subscription_tier, subscription_status')
            .eq('id', activeBakeryId)
            .maybeSingle(),
          supabase
            .from('ingredients')
            .select('id, name_en, name_es')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sub_recipes')
            .select('id, name_en, name_es, prep_offset_days, yield_weight_g')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('sub_recipe_lines')
            .select('id, sub_recipe_id, ingredient_id, weight_g, sort_order')
            .eq('bakery_id', activeBakeryId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('skus')
            .select('id, mother_dough_id, name_en, unit_raw_weight_g, active')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
          supabase
            .from('mother_doughs')
            .select('id, name_en')
            .eq('bakery_id', activeBakeryId)
            .order('name_en', { ascending: true }),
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
          bakeryRes.error ||
          ingRes.error ||
          subRes.error ||
          subLinesRes.error ||
          skusRes.error ||
          doughsRes.error ||
          addRes.error;
        if (firstErr) throw new Error(firstErr.message);

        if (bakeryRes.data) {
          setEffectiveTier(
            getEffectiveTier(
              bakeryRes.data.subscription_tier,
              bakeryRes.data.subscription_status
            )
          );
        }

        const loadedIngredients: IngredientOption[] = (ingRes.data ?? []).map(
          (r) => ({
            id: r.id,
            nameEn: r.name_en,
            nameEs: r.name_es ?? null,
          })
        );

        const linesBySub = new Map<string, SubRecipeLineDraft[]>();
        for (const row of subLinesRes.data ?? []) {
          const list = linesBySub.get(row.sub_recipe_id) ?? [];
          list.push({
            tempId: row.id ?? makeTempId(),
            ingredientId: row.ingredient_id,
            weightG: Number(row.weight_g ?? 0),
          });
          linesBySub.set(row.sub_recipe_id, list);
        }

        const loadedSubs: SubRecipeItem[] = (subRes.data ?? []).map((s) => ({
          id: s.id,
          nameEn: s.name_en,
          nameEs: s.name_es ?? '',
          prepOffsetDays: Math.abs(Number(s.prep_offset_days ?? 0)),
          yieldWeightG: Number(s.yield_weight_g ?? 0),
          lines: linesBySub.get(s.id) ?? [],
        }));

        const activeSkus: SkuOption[] = (skusRes.data ?? [])
          .filter((s) => s.active !== false)
          .map((s) => ({
            id: s.id,
            motherDoughId: s.mother_dough_id ?? null,
            nameEn: s.name_en,
            unitRawWeightG: Number(s.unit_raw_weight_g ?? 0),
            isDraft: false,
          }));

        const doughIdsWithSku = new Set(
          activeSkus
            .map((s) => s.motherDoughId)
            .filter((id): id is string => Boolean(id))
        );

        const draftSkus: SkuOption[] = (doughsRes.data ?? [])
          .filter((d) => !doughIdsWithSku.has(d.id))
          .map((d) => ({
            id: `draft_dough_${d.id}`,
            motherDoughId: d.id,
            nameEn: d.name_en,
            unitRawWeightG: 900,
            isDraft: true,
          }));

        const loadedSkus: SkuOption[] = [...activeSkus, ...draftSkus].sort(
          (a, b) => a.nameEn.localeCompare(b.nameEn)
        );

        const loadedAdditions: SkuAdditionItem[] = (addRes.data ?? []).map(
          (a) => ({
            id: a.id,
            skuId: a.sku_id,
            ingredientId: a.ingredient_id ?? null,
            subRecipeId: a.sub_recipe_id ?? null,
            calcMode: normalizeCalcMode(a.calc_mode),
            amount: Number(a.amount ?? 0),
            stage: normalizeAdditionStage(a.stage),
            prepOffsetDays: Math.abs(Number(a.prep_offset_days ?? 0)),
          })
        );

        setIngredients(loadedIngredients);
        setSubRecipes(loadedSubs);
        setSkus(loadedSkus);
        setAdditions(loadedAdditions);

        if (loadedSubs.length > 0) {
          setEditingSubId(loadedSubs[0].id);
          setNameEn(loadedSubs[0].nameEn);
          setNameEs(loadedSubs[0].nameEs);
          setPrepOffsetDays(loadedSubs[0].prepOffsetDays);
          setYieldOverrideG(loadedSubs[0].yieldWeightG);
          setLines(
            loadedSubs[0].lines.length > 0
              ? loadedSubs[0].lines.map((l) => ({ ...l }))
              : loadedIngredients.length > 0
              ? [
                  {
                    tempId: makeTempId(),
                    ingredientId: loadedIngredients[0].id,
                    weightG: 0,
                  },
                ]
              : []
          );
          setAttachSubRecipeId(loadedSubs[0].id);
        } else if (loadedIngredients.length > 0) {
          setLines([
            {
              tempId: makeTempId(),
              ingredientId: loadedIngredients[0].id,
              weightG: 0,
            },
          ]);
        }

        if (loadedIngredients.length > 0) {
          setAttachIngredientId(loadedIngredients[0].id);
        }

        if (loadedSkus.length > 0) {
          setSelectedSkuId(loadedSkus[0].id);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load sub-recipes.'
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
    const map: Record<string, IngredientOption> = {};
    for (const ing of ingredients) map[ing.id] = ing;
    return map;
  }, [ingredients]);

  const subRecipesById = useMemo(() => {
    const map: Record<string, SubRecipeItem> = {};
    for (const sub of subRecipes) map[sub.id] = sub;
    return map;
  }, [subRecipes]);

  const filteredSkus = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return skus;
    return skus.filter((s) => s.nameEn.toLowerCase().includes(q));
  }, [skus, skuSearch]);

  useEffect(() => {
    if (
      filteredSkus.length > 0 &&
      !filteredSkus.some((s) => s.id === selectedSkuId)
    ) {
      setSelectedSkuId(filteredSkus[0].id);
    }
  }, [filteredSkus, selectedSkuId]);

  const selectedSkuAdditions = useMemo(
    () => additions.filter((a) => a.skuId === selectedSkuId),
    [additions, selectedSkuId]
  );

  const computedLineSumG = useMemo(
    () =>
      roundTo(
        lines.reduce((sum, l) => sum + Math.max(0, l.weightG), 0),
        1
      ),
    [lines]
  );

  const effectiveYieldG =
    yieldOverrideG > 0 ? yieldOverrideG : computedLineSumG;

  const handleAddLine = () => {
    if (ingredients.length === 0) {
      setShowCustomIngForm(true);
      return;
    }
    setLines((prev) => [
      ...prev,
      { tempId: makeTempId(), ingredientId: ingredients[0].id, weightG: 0 },
    ]);
  };

  const handleImportSubRecipe = async (payload: ImportedRecipePayload) => {
    if (!bakeryId) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const currentIngs = [...ingredients];
      const newLines: SubRecipeLineDraft[] = [];

      for (const item of payload.ingredients) {
        let match = currentIngs.find(
          (i) => i.nameEn.toLowerCase() === item.name.toLowerCase()
        );

        if (!match) {
          const { data: inserted, error: insErr } = await supabase
            .from('ingredients')
            .insert({
              bakery_id: bakeryId,
              name_en: item.name,
              storage_zone: 'inclusions_pantry',
              is_flour: false,
              hydration_pct: 0,
              allergens: [],
            })
            .select('id, name_en, name_es')
            .single();

          if (insErr || !inserted) {
            throw new Error(insErr?.message || `Failed to create ${item.name}`);
          }

          match = {
            id: inserted.id,
            nameEn: inserted.name_en,
            nameEs: inserted.name_es ?? null,
          };
          currentIngs.push(match);
        }

        newLines.push({
          tempId: makeTempId(),
          ingredientId: match.id,
          weightG: item.weightG,
        });
      }

      setIngredients(
        currentIngs.sort((a, b) => a.nameEn.localeCompare(b.nameEn))
      );
      setEditingSubId(null);
      setNameEn(payload.name);
      setNameEs('');
      setYieldOverrideG(0);
      setLines(newLines);
      setStatusMsg(
        `Imported "${payload.name}" (${newLines.length} ingredients). Review and click Save Sub-Recipe.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to import sub-recipe.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bakeryId) return;

    const cleanName = customIngNameEn.trim();
    if (!cleanName) {
      setError('Enter a name for the custom ingredient.');
      return;
    }

    setCreatingCustomIng(true);
    setError(null);
    setStatusMsg(null);

    try {
      const existing = ingredients.find(
        (i) => i.nameEn.toLowerCase() === cleanName.toLowerCase()
      );

      let targetIng: IngredientOption;

      if (existing) {
        targetIng = existing;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('ingredients')
          .insert({
            bakery_id: bakeryId,
            name_en: cleanName,
            name_es: customIngNameEs.trim() || null,
            storage_zone: 'inclusions_pantry',
            is_flour: false,
            hydration_pct: 0,
            allergens: [],
          })
          .select('id, name_en, name_es')
          .single();

        if (insErr || !inserted) {
          throw new Error(
            insErr?.message || 'Failed to create custom ingredient.'
          );
        }

        targetIng = {
          id: inserted.id,
          nameEn: inserted.name_en,
          nameEs: inserted.name_es ?? null,
        };

        setIngredients((prev) =>
          [...prev, targetIng].sort((a, b) => a.nameEn.localeCompare(b.nameEn))
        );
        if (!attachIngredientId) {
          setAttachIngredientId(targetIng.id);
        }
      }

      setLines((prev) => [
        ...prev,
        {
          tempId: makeTempId(),
          ingredientId: targetIng.id,
          weightG: Math.max(0, customIngWeightG),
        },
      ]);

      setCustomIngNameEn('');
      setCustomIngNameEs('');
      setCustomIngWeightG(100);
      setShowCustomIngForm(false);
      setStatusMsg(
        existing
          ? `Added existing ingredient "${targetIng.nameEn}" to this sub-recipe.`
          : `Created "${targetIng.nameEn}" and added it to this sub-recipe.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create custom ingredient.'
      );
    } finally {
      setCreatingCustomIng(false);
    }
  };

  const handleSaveSubRecipe = async () => {
    if (!bakeryId) return;

    if (!editingSubId && atSubRecipeLimit) {
      setError(
        `Your ${planLimits.label} plan includes up to ${planLimits.maxSubRecipes} sub-recipes. Delete one or upgrade to Cottage ($19/mo) for unlimited sub-recipes.`
      );
      return;
    }

    const cleanName = nameEn.trim();
    if (!cleanName) {
      setError('Enter a sub-recipe name before saving.');
      return;
    }

    const validLines = lines.filter((l) => l.ingredientId && l.weightG > 0);
    if (validLines.length === 0) {
      setError('Add at least one ingredient with a weight greater than 0g.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      // Double-check live count on new sub-recipe creation for finite caps
      if (!editingSubId && hasFiniteSubCap) {
        const { count, error: countErr } = await supabase
          .from('sub_recipes')
          .select('id', { count: 'exact', head: true })
          .eq('bakery_id', bakeryId);

        if (countErr) throw new Error(countErr.message);
        if ((count ?? 0) >= planLimits.maxSubRecipes) {
          throw new Error(
            `Free plan limit reached (${planLimits.maxSubRecipes} sub-recipes). Upgrade to Cottage ($19/mo) in Settings → Billing & Plan for unlimited sub-recipes.`
          );
        }
      }

      const finalYieldG =
        yieldOverrideG > 0
          ? yieldOverrideG
          : roundTo(
              validLines.reduce((sum, l) => sum + l.weightG, 0),
              1
            );

      let subId = editingSubId;

      if (subId) {
        const { error: updErr } = await supabase
          .from('sub_recipes')
          .update({
            name_en: cleanName,
            name_es: nameEs.trim() || null,
            prep_offset_days: -Math.abs(Math.round(prepOffsetDays)),
            yield_weight_g: finalYieldG,
            updated_at: new Date().toISOString(),
          })
          .eq('id', subId)
          .eq('bakery_id', bakeryId);

        if (updErr) throw new Error(updErr.message);

        const { error: delLinesErr } = await supabase
          .from('sub_recipe_lines')
          .delete()
          .eq('sub_recipe_id', subId)
          .eq('bakery_id', bakeryId);

        if (delLinesErr) throw new Error(delLinesErr.message);
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('sub_recipes')
          .insert({
            bakery_id: bakeryId,
            name_en: cleanName,
            name_es: nameEs.trim() || null,
            prep_offset_days: -Math.abs(Math.round(prepOffsetDays)),
            yield_weight_g: finalYieldG,
          })
          .select('id')
          .single();

        if (insErr || !inserted) {
          throw new Error(insErr?.message || 'Failed to create sub-recipe.');
        }
        subId = inserted.id;
      }

      const linePayloads = validLines.map((l, idx) => ({
        bakery_id: bakeryId,
        sub_recipe_id: subId!,
        ingredient_id: l.ingredientId,
        weight_g: l.weightG,
        sort_order: idx,
      }));

      const { error: linesInsErr } = await supabase
        .from('sub_recipe_lines')
        .insert(linePayloads);

      if (linesInsErr) throw new Error(linesInsErr.message);

      const savedSub: SubRecipeItem = {
        id: subId!,
        nameEn: cleanName,
        nameEs: nameEs.trim(),
        prepOffsetDays: Math.max(0, Math.round(prepOffsetDays)),
        yieldWeightG: finalYieldG,
        lines: validLines,
      };

      setSubRecipes((prev) => {
        const exists = prev.some((s) => s.id === savedSub.id);
        const next = exists
          ? prev.map((s) => (s.id === savedSub.id ? savedSub : s))
          : [...prev, savedSub];
        return next.sort((a, b) => a.nameEn.localeCompare(b.nameEn));
      });
      setEditingSubId(savedSub.id);
      setYieldOverrideG(finalYieldG);
      if (!attachSubRecipeId) {
        setAttachSubRecipeId(savedSub.id);
      }
      setStatusMsg(`Saved "${savedSub.nameEn}" (${finalYieldG}g yield).`);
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
    if (
      !window.confirm(
        'Delete this sub-recipe? Any SKU links using it will also be removed.'
      )
    ) {
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      const { error: delErr } = await supabase
        .from('sub_recipes')
        .delete()
        .eq('id', editingSubId)
        .eq('bakery_id', bakeryId);

      if (delErr) throw new Error(delErr.message);

      const remaining = subRecipes.filter((s) => s.id !== editingSubId);
      setSubRecipes(remaining);
      setAdditions((prev) =>
        prev.filter((a) => a.subRecipeId !== editingSubId)
      );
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

  const handleAttachAddition = async () => {
    if (!bakeryId || !selectedSkuId) return;
    if (attachAmount <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (attachSourceType === 'sub_recipe' && !attachSubRecipeId) {
      setError('Select a sub-recipe to attach.');
      return;
    }
    if (attachSourceType === 'ingredient' && !attachIngredientId) {
      setError('Select an ingredient to attach.');
      return;
    }

    const targetSku = skus.find((s) => s.id === selectedSkuId);
    if (!targetSku) return;

    setSaving(true);
    setError(null);
    setStatusMsg(null);

    try {
      let resolvedSkuId = targetSku.id;

      // Auto-create a default SKU row if this formula doesn't have one yet
      if (targetSku.isDraft && targetSku.motherDoughId) {
        resolvedSkuId = await ensureDefaultSkuForDough(supabase, {
          bakeryId,
          motherDoughId: targetSku.motherDoughId,
          nameEn: targetSku.nameEn,
          unitRawWeightG: targetSku.unitRawWeightG,
        });

        setSkus((prev) =>
          prev.map((s) =>
            s.id === targetSku.id
              ? { ...s, id: resolvedSkuId, isDraft: false }
              : s
          )
        );
        setSelectedSkuId(resolvedSkuId);
      }

      const { data: inserted, error: insErr } = await supabase
        .from('sku_additions')
        .insert({
          bakery_id: bakeryId,
          sku_id: resolvedSkuId,
          sub_recipe_id:
            attachSourceType === 'sub_recipe' ? attachSubRecipeId : null,
          ingredient_id:
            attachSourceType === 'ingredient' ? attachIngredientId : null,
          stage: attachStage,
          calc_mode: attachCalcMode,
          amount: attachAmount,
          prep_offset_days: -Math.abs(Math.round(attachPrepOffset)),
          sort_order: selectedSkuAdditions.length,
        })
        .select(
          'id, sku_id, ingredient_id, sub_recipe_id, calc_mode, amount, stage, prep_offset_days'
        )
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || 'Failed to attach addition.');
      }

      const created: SkuAdditionItem = {
        id: inserted.id,
        skuId: inserted.sku_id,
        ingredientId: inserted.ingredient_id ?? null,
        subRecipeId: inserted.sub_recipe_id ?? null,
        calcMode: normalizeCalcMode(inserted.calc_mode),
        amount: Number(inserted.amount ?? 0),
        stage: normalizeAdditionStage(inserted.stage),
        prepOffsetDays: Math.abs(Number(inserted.prep_offset_days ?? 0)),
      };

      setAdditions((prev) => [...prev, created]);
      setStatusMsg(
        'Attached to SKU! It will now flow into Planner, Costing, and Labels.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to attach addition to SKU.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAddition = async (additionId: string) => {
    if (!bakeryId) return;
    setError(null);

    const { error: delErr } = await supabase
      .from('sku_additions')
      .delete()
      .eq('id', additionId)
      .eq('bakery_id', bakeryId);

    if (delErr) {
      setError(delErr.message);
      return;
    }

    setAdditions((prev) => prev.filter((a) => a.id !== additionId));
    setStatusMsg('Removed addition from SKU.');
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              FlourBench · Sub-Recipes &amp; Additions
            </h1>
            <p className="text-sm text-stone-400">
              Build fillings, glazes, and inclusions, then attach them to SKUs for automated scaling, costing, and allergen labels.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('builder');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'builder'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Sub-Recipe Builder ({subRecipes.length}
              {hasFiniteSubCap ? `/${planLimits.maxSubRecipes}` : ''})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('attach');
                setStatusMsg(null);
                setError(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                activeTab === 'attach'
                  ? 'bg-amber-500 text-stone-950'
                  : 'bg-stone-800 hover:bg-stone-700 text-stone-200'
              }`}
            >
              Attach to SKUs ({skus.length})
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
            Loading sub-recipes, ingredients, and SKUs...
          </div>
        ) : activeTab === 'builder' ? (
          /* TAB 1: SUB-RECIPE BUILDER */
          <div className="space-y-5">
            {isBlockedNewSubSave && (
              <UpgradeGate
                requiredTier="cottage"
                compact
                title={`You’ve Reached Your ${planLimits.maxSubRecipes} Sub-Recipe Limit`}
                description="You can still edit your existing sub-recipes or attach them to SKUs. Upgrade to Cottage for unlimited sub-recipes, formulas, custom dough stages, and print-ready FDA labels."
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Saved Sub-Recipes List */}
              <aside className="lg:col-span-4 bg-stone-900 border border-stone-800 rounded-xl p-4 space-y-3 h-fit">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-stone-100">
                      Saved Sub-Recipes
                    </h2>
                    {hasFiniteSubCap && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                          atSubRecipeLimit
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                            : 'border-stone-700 bg-stone-950 text-stone-400'
                        }`}
                      >
                        {subRecipes.length} / {planLimits.maxSubRecipes} Free
                      </span>
                    )}
                  </div>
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
                    No sub-recipes yet. Create almond frangipane, cinnamon schmear, pastry cream, or soaked fruit.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {subRecipes.map((sub) => {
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
                          <div className="font-medium text-sm text-stone-100">
                            {sub.nameEn}
                          </div>
                          <div className="text-xs text-stone-400 mt-0.5">
                            Yield {sub.yieldWeightG}g ·{' '}
                            {sub.prepOffsetDays > 0
                              ? `Prep Day -${sub.prepOffsetDays}`
                              : 'Bake Day'}{' '}
                            · {sub.lines.length} ingredients
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </aside>

              {/* Editor */}
              <section className="lg:col-span-8 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
                  <h2 className="text-lg font-semibold text-stone-100">
                    {editingSubId ? 'Edit Sub-Recipe' : 'Create Sub-Recipe'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowImportModal(true)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 cursor-pointer"
                    >
                      Import / Paste
                    </button>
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
                      disabled={saving || isBlockedNewSubSave}
                      className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                    >
                      {saving
                        ? 'Saving...'
                        : isBlockedNewSubSave
                          ? `Limit Reached (${planLimits.maxSubRecipes}/${planLimits.maxSubRecipes})`
                          : 'Save Sub-Recipe'}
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
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Spanish Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., Crema de almendras"
                      value={nameEs}
                      onChange={(e) => setNameEs(e.target.value)}
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-3 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Prep Lead Time (Days Before Bake)
                    </label>
                    <DecimalInput
                      integerOnly
                      suffix="days"
                      value={prepOffsetDays}
                      onChange={setPrepOffsetDays}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Final Yield Weight (0 = Auto-sum {computedLineSumG}g)
                    </label>
                    <DecimalInput
                      suffix="g"
                      value={yieldOverrideG}
                      onChange={setYieldOverrideG}
                    />
                  </div>
                </div>

                {/* Ingredient Lines */}
                <div className="space-y-3 pt-2 border-t border-stone-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-stone-200">
                      Ingredients (Total: {computedLineSumG}g · Yield:{' '}
                      {effectiveYieldG}g)
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCustomIngForm((prev) => !prev);
                          setError(null);
                        }}
                        className="px-3 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-medium text-amber-300 cursor-pointer"
                      >
                        {showCustomIngForm ? 'Cancel Custom' : '+ Custom Ingredient'}
                      </button>
                      <button
                        type="button"
                        onClick={handleAddLine}
                        className="px-3 py-1 rounded bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                      >
                        + Add Ingredient
                      </button>
                    </div>
                  </div>

                  {/* Inline Custom Ingredient Creator */}
                  {showCustomIngForm && (
                    <form
                      onSubmit={handleCreateCustomIngredient}
                      className="rounded-lg bg-stone-950 border border-amber-500/40 p-3.5 space-y-3"
                    >
                      <div className="text-xs font-semibold text-amber-400">
                        Create New Bakery Ingredient &amp; Add to Sub-Recipe
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] text-stone-400 mb-1">
                            Ingredient Name (EN)
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g., Almond Flour, Brown Sugar"
                            value={customIngNameEn}
                            onChange={(e) => setCustomIngNameEn(e.target.value)}
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] text-stone-400 mb-1">
                            Spanish (Opt.)
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., Harina de almendra"
                            value={customIngNameEs}
                            onChange={(e) => setCustomIngNameEs(e.target.value)}
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-stone-400 mb-1">
                            Weight
                          </label>
                          <DecimalInput
                            suffix="g"
                            value={customIngWeightG}
                            onChange={setCustomIngWeightG}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            disabled={creatingCustomIng}
                            className="w-full py-1.5 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-semibold text-stone-950 cursor-pointer"
                          >
                            {creatingCustomIng ? 'Adding...' : 'Create & Add'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2">
                    {lines.map((line) => (
                      <div
                        key={line.tempId}
                        className="grid grid-cols-12 gap-2 items-center"
                      >
                        <div className="col-span-7">
                          <select
                            value={line.ingredientId}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.tempId === line.tempId
                                    ? { ...l, ingredientId: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          >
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
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.tempId === line.tempId
                                    ? { ...l, weightG: val }
                                    : l
                                )
                              )
                            }
                          />
                        </div>
                        <div className="col-span-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setLines((prev) =>
                                prev.filter((l) => l.tempId !== line.tempId)
                              )
                            }
                            className="px-2.5 py-1.5 rounded bg-stone-950 hover:bg-red-950 border border-stone-800 text-xs text-stone-400 hover:text-red-300 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          </div>
        ) : (
          /* TAB 2: ATTACH TO SKUS (WITH SEARCH FILTER) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* SKU Selector + Search */}
            <section className="lg:col-span-5 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4 h-fit">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-stone-100">
                  1. Select Target SKU
                </h2>
                <span className="text-xs text-stone-400">
                  {filteredSkus.length} of {skus.length} SKUs
                </span>
              </div>

              {/* Search Input for Large Wholesale Catalogs */}
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search SKUs (e.g., Almond, Country, Brioche)..."
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  className="w-full rounded-lg bg-stone-950 border border-stone-700 pl-3 pr-14 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                />
                {skuSearch && (
                  <button
                    type="button"
                    onClick={() => setSkuSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded bg-stone-800 hover:bg-stone-700 text-[11px] text-stone-300 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {filteredSkus.length === 0 ? (
                <p className="text-xs text-stone-400 py-2">
                  No SKUs match &ldquo;{skuSearch}&rdquo;.
                </p>
              ) : (
                <select
                  value={selectedSkuId}
                  onChange={(e) => setSelectedSkuId(e.target.value)}
                  size={Math.min(10, Math.max(4, filteredSkus.length))}
                  className="w-full rounded-lg bg-stone-950 border border-stone-700 p-1.5 text-sm text-stone-100 focus:outline-none focus:border-amber-500"
                >
                  {filteredSkus.map((s) => {
                    const count = additions.filter(
                      (a) => a.skuId === s.id
                    ).length;
                    return (
                      <option
                        key={s.id}
                        value={s.id}
                        className="py-1.5 px-2 rounded"
                      >
                        {s.nameEn}{' '}
                        {s.isDraft
                          ? '(Formula)'
                          : `(${s.unitRawWeightG}g)`}
                        {count > 0 ? ` · ${count} attached` : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </section>

            {/* Attachment Form + Active Additions */}
            <section className="lg:col-span-7 space-y-5">
              <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-amber-400">
                  2. Attach Filling, Fold-In, or Topping
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Source Type
                    </label>
                    <select
                      value={attachSourceType}
                      onChange={(e) =>
                        setAttachSourceType(
                          e.target.value === 'ingredient'
                            ? 'ingredient'
                            : 'sub_recipe'
                        )
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    >
                      <option value="sub_recipe">Sub-Recipe</option>
                      <option value="ingredient">Direct Ingredient</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      {attachSourceType === 'sub_recipe'
                        ? 'Sub-Recipe'
                        : 'Ingredient'}
                    </label>
                    {attachSourceType === 'sub_recipe' ? (
                      <select
                        value={attachSubRecipeId}
                        onChange={(e) => setAttachSubRecipeId(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      >
                        {subRecipes.length === 0 ? (
                          <option value="">Create a sub-recipe first</option>
                        ) : (
                          subRecipes.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nameEn}
                            </option>
                          ))
                        )}
                      </select>
                    ) : (
                      <select
                        value={attachIngredientId}
                        onChange={(e) => setAttachIngredientId(e.target.value)}
                        className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                      >
                        {ingredients.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.nameEn}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Stage
                    </label>
                    <select
                      value={attachStage}
                      onChange={(e) =>
                        setAttachStage(normalizeAdditionStage(e.target.value))
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    >
                      <option value="fold_in">Fold-In</option>
                      <option value="filling">Filling</option>
                      <option value="topping">Topping</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Scaling Basis
                    </label>
                    <select
                      value={attachCalcMode}
                      onChange={(e) =>
                        setAttachCalcMode(normalizeCalcMode(e.target.value))
                      }
                      className="w-full rounded-md bg-stone-950 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                    >
                      <option value="fixed_g_per_unit">g / unit</option>
                      <option value="pct_of_base_dough">% of dough</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Amount
                    </label>
                    <DecimalInput
                      suffix={attachCalcMode === 'pct_of_base_dough' ? '%' : 'g'}
                      value={attachAmount}
                      onChange={setAttachAmount}
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-stone-400 mb-1">
                      Prep Offset
                    </label>
                    <DecimalInput
                      integerOnly
                      suffix="d"
                      value={attachPrepOffset}
                      onChange={setAttachPrepOffset}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAttachAddition}
                    disabled={saving || !selectedSkuId}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-sm font-semibold text-stone-950 cursor-pointer"
                  >
                    {saving ? 'Attaching...' : '+ Attach to SKU'}
                  </button>
                </div>
              </div>

              {/* Currently Attached List */}
              <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
                <h3 className="text-base font-semibold text-stone-100">
                  Attached to{' '}
                  <span className="text-amber-300">
                    {skus.find((s) => s.id === selectedSkuId)?.nameEn ?? 'SKU'}
                  </span>{' '}
                  ({selectedSkuAdditions.length})
                </h3>

                {selectedSkuAdditions.length === 0 ? (
                  <p className="text-xs text-stone-400">
                    No fillings, fold-ins, or toppings attached to this SKU yet.
                  </p>
                ) : (
                  <div className="divide-y divide-stone-800 border border-stone-800 rounded-lg bg-stone-950">
                    {selectedSkuAdditions.map((add) => {
                      const label = add.subRecipeId
                        ? subRecipesById[add.subRecipeId]?.nameEn ??
                          'Sub-Recipe'
                        : add.ingredientId
                        ? ingredientsById[add.ingredientId]?.nameEn ??
                          'Ingredient'
                        : 'Addition';
                      const qtyText =
                        add.calcMode === 'pct_of_base_dough'
                          ? `${add.amount}% of base dough`
                          : `${add.amount}g per unit`;

                      return (
                        <div
                          key={add.id}
                          className="p-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-medium text-stone-100">
                              {label}
                            </div>
                            <div className="text-xs text-stone-400">
                              {formatStageLabel(add.stage)} · {qtyText}
                              {add.prepOffsetDays > 0
                                ? ` · Day -${add.prepOffsetDays}`
                                : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveAddition(add.id)}
                            className="px-2.5 py-1 rounded bg-stone-900 hover:bg-red-950 border border-stone-800 text-xs text-stone-400 hover:text-red-300 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      <RecipeImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        mode="sub_recipe"
        onConfirmImport={handleImportSubRecipe}
      />
    </main>
  );
}