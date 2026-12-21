'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Droplets,
  Flame,
  FolderOpen,
  Moon,
  Plus,
  Printer,
  Scale,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  IngredientRecord,
  MotherDoughLineRecord,
  MotherDoughRecord,
  TempUnit,
} from '@/lib/math/types';
import {
  normalizeFlourPercentages,
  scaleMotherDough,
} from '@/lib/math/bakers-math';
import { calculateDdt } from '@/lib/math/ddt';
import { createClient } from '@/lib/supabase/client';

type SavedFormulaSummary = {
  id: string;
  name_en: string;
  target_ddt_f: number | null;
};

type NewIngredientRole = 'flour' | 'water' | 'levain' | 'inclusion';

const DEFAULT_INGREDIENTS: Record<string, IngredientRecord> = {
  bread_flour: {
    id: 'bread_flour',
    nameEn: 'High-Extraction Bread Flour',
    storageZone: 'dry_flours',
    isFlour: true,
    hydrationPct: 0,
    allergens: ['Wheat'],
  },
  whole_wheat: {
    id: 'whole_wheat',
    nameEn: 'Whole Wheat Flour',
    storageZone: 'dry_flours',
    isFlour: true,
    hydrationPct: 0,
    allergens: ['Wheat'],
  },
  water: {
    id: 'water',
    nameEn: 'Water',
    storageZone: 'inclusions_pantry',
    isFlour: false,
    isWater: true,
    hydrationPct: 100,
    allergens: [],
  },
  levain: {
    id: 'levain',
    nameEn: 'Liquid Levain (100% Hyd.)',
    storageZone: 'inclusions_pantry',
    isFlour: false,
    isLevain: true,
    hydrationPct: 100,
    allergens: ['Wheat'],
  },
  salt: {
    id: 'salt',
    nameEn: 'Fine Sea Salt',
    storageZone: 'inclusions_pantry',
    isFlour: false,
    hydrationPct: 0,
    allergens: [],
  },
};

const INITIAL_LINES: MotherDoughLineRecord[] = [
  { ingredientId: 'bread_flour', bakersPct: 85, stage: 'base_mix', prepOffsetDays: 0 },
  { ingredientId: 'whole_wheat', bakersPct: 15, stage: 'base_mix', prepOffsetDays: 0 },
  { ingredientId: 'water', bakersPct: 76, stage: 'base_mix', prepOffsetDays: 0 },
  { ingredientId: 'levain', bakersPct: 20, stage: 'levain', prepOffsetDays: -1 },
  { ingredientId: 'salt', bakersPct: 2.2, stage: 'base_mix', prepOffsetDays: 0 },
];

export default function BenchOSHomePage() {
  const supabase = useMemo(() => createClient(), []);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Multi-formula state
  const [savedFormulas, setSavedFormulas] = useState<SavedFormulaSummary[]>([]);
  const [activeFormulaId, setActiveFormulaId] = useState<string | null>(null);
  const [formulaName, setFormulaName] = useState<string>('Country Sourdough');
  const [ingredientsMap, setIngredientsMap] =
    useState<Record<string, IngredientRecord>>(DEFAULT_INGREDIENTS);

  // Add custom ingredient form state
  const [showAddIngredient, setShowAddIngredient] = useState<boolean>(false);
  const [newIngName, setNewIngName] = useState<string>('');
  const [newIngRole, setNewIngRole] = useState<NewIngredientRole>('inclusion');
  const [newIngPct, setNewIngPct] = useState<number>(10);

  // Scaling & formula state
  const [unitCount, setUnitCount] = useState<number>(40);
  const [unitWeightG, setUnitWeightG] = useState<number>(900);
  const [lines, setLines] = useState<MotherDoughLineRecord[]>(INITIAL_LINES);

  // DDT state
  const [tempUnit, setTempUnit] = useState<TempUnit>('F');
  const [targetDdt, setTargetDdt] = useState<number>(78);
  const [ambientTemp, setAmbientTemp] = useState<number>(76);
  const [flourTemp, setFlourTemp] = useState<number>(72);
  const [useLevainTemp, setUseLevainTemp] = useState<boolean>(true);
  const [levainTemp, setLevainTemp] = useState<number>(75);
  const [mixerFriction, setMixerFriction] = useState<number>(20);
  const [tapWaterTemp, setTapWaterTemp] = useState<number>(66);

  // Bench Mode & tap-to-check state
  const [benchMode, setBenchMode] = useState<boolean>(false);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  // Load a specific formula's lines from Supabase
  const loadFormulaById = useCallback(
    async (formula: SavedFormulaSummary) => {
      setActiveFormulaId(formula.id);
      setFormulaName(formula.name_en);
      setCheckedIds({});

      if (formula.target_ddt_f) {
        const ddtF = Number(formula.target_ddt_f);
        setTargetDdt(
          tempUnit === 'F' ? ddtF : Math.round((((ddtF - 32) * 5) / 9) * 10) / 10
        );
      }

      const { data: savedLines } = await supabase
        .from('mother_dough_lines')
        .select(
          'bakers_pct, stage, prep_offset_days, sort_order, ingredients(id, name_en, storage_zone, is_flour, hydration_pct, allergens)'
        )
        .eq('mother_dough_id', formula.id)
        .order('sort_order', { ascending: true });

      if (!savedLines || savedLines.length === 0) return;

      const nextIngMap: Record<string, IngredientRecord> = { ...DEFAULT_INGREDIENTS };
      const nextLines: MotherDoughLineRecord[] = [];

      for (const row of savedLines) {
        const ing = row.ingredients as unknown as {
          id: string;
          name_en: string;
          storage_zone: string | null;
          is_flour: boolean;
          hydration_pct: number;
          allergens: string[] | null;
        } | null;

        if (!ing) continue;

        const lowerName = ing.name_en.toLowerCase();
        const isLevain =
          !ing.is_flour &&
          (row.stage === 'levain' ||
            lowerName.includes('levain') ||
            lowerName.includes('starter'));
        const isWater =
          !ing.is_flour &&
          !isLevain &&
          Number(ing.hydration_pct) === 100 &&
          (lowerName.includes('water') || lowerName.includes('milk'));

        nextIngMap[ing.id] = {
          id: ing.id,
          nameEn: ing.name_en,
          storageZone:
            ing.storage_zone === 'dry_flours' ? 'dry_flours' : 'inclusions_pantry',
          isFlour: Boolean(ing.is_flour),
          isWater,
          isLevain,
          hydrationPct: Number(ing.hydration_pct ?? 0),
          allergens: ing.allergens ?? [],
        };

        nextLines.push({
          ingredientId: ing.id,
          bakersPct: Number(row.bakers_pct),
          stage: row.stage === 'levain' ? 'levain' : 'base_mix',
          prepOffsetDays: Number(row.prep_offset_days ?? 0),
        });
      }

      if (nextLines.length > 0) {
        setIngredientsMap(nextIngMap);
        setLines(nextLines);
      }
    },
    [supabase, tempUnit]
  );

  // Load all saved formulas for this user
  const fetchSavedFormulas = useCallback(
    async (autoSelectFirst = false) => {
      const { data: doughs } = await supabase
        .from('mother_doughs')
        .select('id, name_en, target_ddt_f')
        .order('updated_at', { ascending: false });

      const list = (doughs ?? []) as SavedFormulaSummary[];
      setSavedFormulas(list);

      if (autoSelectFirst && list.length > 0) {
        await loadFormulaById(list[0]);
      }
    },
    [supabase, loadFormulaById]
  );

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const email = data.user?.email ?? null;
      setUserEmail(email);
      if (email) fetchSavedFormulas(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const email = session?.user?.email ?? null;
      setUserEmail(email);
      if (email) {
        fetchSavedFormulas(true);
      } else {
        setSavedFormulas([]);
        setActiveFormulaId(null);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [supabase, fetchSavedFormulas]);

  const handleNewFormula = () => {
    setActiveFormulaId(null);
    setFormulaName('New Dough Formula');
    setIngredientsMap(DEFAULT_INGREDIENTS);
    setLines(INITIAL_LINES);
    setCheckedIds({});
    setSaveNotice(null);
    setSaveError(null);
  };

  const handleAddCustomIngredient = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newIngName.trim();
    if (!trimmed) return;

    const customId = `custom_${Date.now()}`;
    const isFlour = newIngRole === 'flour';
    const isWater = newIngRole === 'water';
    const isLevain = newIngRole === 'levain';

    const newRecord: IngredientRecord = {
      id: customId,
      nameEn: trimmed,
      storageZone: isFlour ? 'dry_flours' : 'inclusions_pantry',
      isFlour,
      isWater,
      isLevain,
      hydrationPct: isWater || isLevain ? 100 : 0,
      allergens: isFlour || isLevain ? ['Wheat'] : [],
    };

    setIngredientsMap((prev) => ({ ...prev, [customId]: newRecord }));
    setLines((prev) => [
      ...prev,
      {
        ingredientId: customId,
        bakersPct: Number.isNaN(newIngPct) ? 0 : Math.max(0, newIngPct),
        stage: isLevain ? 'levain' : 'base_mix',
        prepOffsetDays: isLevain ? -1 : 0,
      },
    ]);

    setNewIngName('');
    setNewIngPct(10);
    setNewIngRole('inclusion');
    setShowAddIngredient(false);
  };

  const handleRemoveLine = (ingredientId: string) => {
    setLines((prev) => prev.filter((l) => l.ingredientId !== ingredientId));
  };

  const handleSaveClick = async () => {
    if (!userEmail) {
      window.location.href = '/login';
      return;
    }

    const cleanName = formulaName.trim() || 'Untitled Formula';
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      // 1. Ensure bakery workspace exists
      const { data: bakeryId, error: bakeryErr } = await supabase.rpc(
        'ensure_user_bakery',
        { default_name: 'My Bakery' }
      );
      if (bakeryErr || !bakeryId) {
        throw new Error(bakeryErr?.message || 'Could not create bakery workspace');
      }

      // 2. Ensure all ingredients used in this formula exist in Supabase
      const { data: existingIngs, error: ingFetchErr } = await supabase
        .from('ingredients')
        .select('id, name_en')
        .eq('bakery_id', bakeryId);
      if (ingFetchErr) throw new Error(ingFetchErr.message);

      const ingIdByName = new Map<string, string>();
      (existingIngs ?? []).forEach((i) => ingIdByName.set(i.name_en, i.id));

      for (const line of lines) {
        const localIng = ingredientsMap[line.ingredientId];
        if (!localIng) continue;

        if (!ingIdByName.has(localIng.nameEn)) {
          const { data: inserted, error: insertIngErr } = await supabase
            .from('ingredients')
            .insert({
              bakery_id: bakeryId,
              name_en: localIng.nameEn,
              storage_zone: localIng.storageZone,
              is_flour: localIng.isFlour,
              hydration_pct: localIng.hydrationPct,
              allergens: localIng.allergens,
            })
            .select('id')
            .single();
          if (insertIngErr) throw new Error(insertIngErr.message);
          ingIdByName.set(localIng.nameEn, inserted.id);
        }
      }

      // 3. Create or update the mother_doughs row
      const targetDdtF =
        tempUnit === 'F' ? targetDdt : Math.round(((targetDdt * 9) / 5 + 32) * 10) / 10;

      let doughId = activeFormulaId;

      if (doughId) {
        const { error: updErr } = await supabase
          .from('mother_doughs')
          .update({
            name_en: cleanName,
            target_ddt_f: targetDdtF,
            updated_at: new Date().toISOString(),
          })
          .eq('id', doughId);
        if (updErr) throw new Error(updErr.message);
      } else {
        const { data: newDough, error: insDoughErr } = await supabase
          .from('mother_doughs')
          .insert({
            bakery_id: bakeryId,
            name_en: cleanName,
            dough_type: 'lean_bread',
            target_ddt_f: targetDdtF,
            uses_levain: true,
            levain_hydration_pct: 100,
            levain_seed_pct: 20,
            levain_scrape_buffer_pct: 10,
          })
          .select('id')
          .single();
        if (insDoughErr) throw new Error(insDoughErr.message);
        doughId = newDough.id;
        setActiveFormulaId(doughId);
      }

      // 4. Replace formula lines
      await supabase
        .from('mother_dough_lines')
        .delete()
        .eq('mother_dough_id', doughId);

      const lineRows = lines
        .map((line, index) => {
          const localIng = ingredientsMap[line.ingredientId];
          const dbIngId = localIng ? ingIdByName.get(localIng.nameEn) : undefined;
          if (!dbIngId) return null;
          return {
            bakery_id: bakeryId,
            mother_dough_id: doughId,
            ingredient_id: dbIngId,
            bakers_pct: line.bakersPct,
            stage: line.stage,
            prep_offset_days: line.prepOffsetDays,
            sort_order: index,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null);

      if (lineRows.length > 0) {
        const { error: linesErr } = await supabase
          .from('mother_dough_lines')
          .insert(lineRows);
        if (linesErr) throw new Error(linesErr.message);
      }

      await fetchSavedFormulas(false);
      setSaveNotice(`Saved "${cleanName}" to your Supabase bakery!`);
      setTimeout(() => setSaveNotice(null), 4000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save formula');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFormula = async () => {
    if (!activeFormulaId) return;
    const confirmed = window.confirm(`Delete "${formulaName}" permanently?`);
    if (!confirmed) return;

    const { error } = await supabase
      .from('mother_doughs')
      .delete()
      .eq('id', activeFormulaId);

    if (error) {
      setSaveError(error.message);
      return;
    }

    handleNewFormula();
    await fetchSavedFormulas(true);
    setSaveNotice('Formula deleted.');
    setTimeout(() => setSaveNotice(null), 3000);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setUserEmail(null);
  };

  const targetBaseDoughG = Math.max(0, unitCount * unitWeightG);

  const motherDough: MotherDoughRecord = useMemo(
    () => ({
      id: activeFormulaId ?? 'unsaved-dough',
      nameEn: formulaName,
      doughType: 'lean_bread',
      targetDdtF: targetDdt,
      usesLevain: true,
      levainHydrationPct: 100,
      levainSeedPct: 20,
      levainScrapeBufferPct: 10,
      roundUpWholePatons: false,
      trimScrapPct: 0,
      lines,
    }),
    [activeFormulaId, formulaName, lines, targetDdt]
  );

  const scaled = useMemo(
    () => scaleMotherDough(motherDough, ingredientsMap, targetBaseDoughG),
    [motherDough, ingredientsMap, targetBaseDoughG]
  );

  const totalWaterWeightG = useMemo(() => {
    const waterLine = scaled.lines.find(
      (l) => ingredientsMap[l.ingredientId]?.isWater
    );
    return waterLine?.weightG ?? 0;
  }, [scaled.lines, ingredientsMap]);

  const ddt = useMemo(
    () =>
      calculateDdt({
        targetDdt,
        ambientTemp,
        flourTemp,
        tapWaterTemp,
        mixerFriction,
        levainTemp: useLevainTemp ? levainTemp : null,
        totalWaterWeightG,
        unit: tempUnit,
      }),
    [
      targetDdt,
      ambientTemp,
      flourTemp,
      tapWaterTemp,
      mixerFriction,
      useLevainTemp,
      levainTemp,
      totalWaterWeightG,
      tempUnit,
    ]
  );

  const flourSum = useMemo(
    () =>
      lines.reduce(
        (sum, l) => (ingredientsMap[l.ingredientId]?.isFlour ? sum + l.bakersPct : sum),
        0
      ),
    [lines, ingredientsMap]
  );

  const updatePct = (ingredientId: string, nextVal: number) => {
    setLines((prev) =>
      prev.map((l) =>
        l.ingredientId === ingredientId
          ? { ...l, bakersPct: Number.isNaN(nextVal) ? 0 : Math.max(0, nextVal) }
          : l
      )
    );
  };

  const handleNormalizeFlours = () => {
    setLines((prev) => normalizeFlourPercentages(prev, ingredientsMap));
  };

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleTempUnit = (next: TempUnit) => {
    if (next === tempUnit) return;
    const conv = (t: number) =>
      next === 'C'
        ? Math.round((((t - 32) * 5) / 9) * 10) / 10
        : Math.round(((t * 9) / 5 + 32) * 10) / 10;
    const convDelta = (d: number) =>
      next === 'C'
        ? Math.round((d / 1.8) * 10) / 10
        : Math.round(d * 1.8 * 10) / 10;

    setTargetDdt(conv(targetDdt));
    setAmbientTemp(conv(ambientTemp));
    setFlourTemp(conv(flourTemp));
    setLevainTemp(conv(levainTemp));
    setTapWaterTemp(conv(tapWaterTemp));
    setMixerFriction(convDelta(mixerFriction));
    setTempUnit(next);
  };

  const bgMain = benchMode ? 'bg-[#0f1115] text-zinc-100' : 'bg-stone-50 text-stone-900';
  const cardCls = benchMode
    ? 'bg-[#181b22] border-zinc-800 text-zinc-100'
    : 'bg-white border-stone-200 text-stone-900';
  const inputCls = benchMode
    ? 'bg-[#0f1115] border-zinc-700 text-white focus:border-amber-400'
    : 'bg-stone-50 border-stone-300 text-stone-900 focus:border-amber-600';
  const mutedText = benchMode ? 'text-zinc-400' : 'text-stone-500';

  return (
    <div className={`min-h-screen transition-colors ${bgMain}`}>
      {/* Top Bar */}
      <header
        className={`sticky top-0 z-20 border-b backdrop-blur ${
          benchMode ? 'bg-[#0f1115]/95 border-zinc-800' : 'bg-white/90 border-stone-200'
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 font-bold text-stone-950">
              B
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">BenchOS</h1>
              <p className={`text-xs ${mutedText}`}>
                Artisan Baker&apos;s % &amp; DDT Calculator
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* °F / °C Toggle */}
            <div
              className={`flex rounded-lg border p-0.5 text-xs font-semibold ${
                benchMode ? 'border-zinc-700 bg-zinc-900' : 'border-stone-200 bg-stone-100'
              }`}
            >
              {(['F', 'C'] as TempUnit[]).map((u) => (
                <button
                  key={u}
                  onClick={() => toggleTempUnit(u)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    tempUnit === u ? 'bg-amber-500 text-stone-950' : mutedText
                  }`}
                >
                  °{u}
                </button>
              ))}
            </div>

            {/* Bench Mode Toggle */}
            <button
              onClick={() => setBenchMode((b) => !b)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                benchMode
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
              }`}
            >
              {benchMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {benchMode ? 'Exit Bench Mode' : 'Bench Mode'}
            </button>

            <button
              onClick={() => window.print()}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                benchMode
                  ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                  : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
              }`}
            >
              <Printer className="h-4 w-4" />
              Print Sheet
            </button>

            <button
              onClick={handleSaveClick}
              disabled={saving}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-stone-950 shadow-sm hover:bg-amber-400 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {saving
                ? 'Saving...'
                : userEmail
                  ? 'Save Formula'
                  : 'Save Formula Free'}
            </button>

            {userEmail && (
              <button
                onClick={handleSignOut}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  benchMode
                    ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                    : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                Log Out
              </button>
            )}
          </div>
        </div>

        {/* Multi-Formula Switcher Bar (visible when logged in) */}
        {userEmail && (
          <div
            className={`border-t ${
              benchMode ? 'border-zinc-800 bg-[#14171d]' : 'border-stone-200 bg-stone-100/70'
            }`}
          >
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <FolderOpen className="h-4 w-4 text-amber-500" />
                <span className={`text-xs font-semibold ${mutedText}`}>Saved Formulas:</span>
                <select
                  value={activeFormulaId ?? '__new__'}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__new__') {
                      handleNewFormula();
                      return;
                    }
                    const found = savedFormulas.find((f) => f.id === val);
                    if (found) loadFormulaById(found);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold outline-none ${inputCls}`}
                >
                  {!activeFormulaId && <option value="__new__">* Unsaved: {formulaName}</option>}
                  {savedFormulas.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name_en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleNewFormula}
                  className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    benchMode
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                      : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-50'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Formula
                </button>

                {activeFormulaId && (
                  <button
                    onClick={handleDeleteFormula}
                    className="flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-500 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {saveNotice && (
          <div className="bg-emerald-500/15 px-4 py-2 text-center text-xs font-bold text-emerald-500">
            {saveNotice}
          </div>
        )}
        {saveError && (
          <div className="bg-red-500/15 px-4 py-2 text-center text-xs font-bold text-red-500">
            Save error: {saveError}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Formula & Scaling (7 cols) */}
        <section className="space-y-6 lg:col-span-7">
          {/* Batch Controls */}
          <div className={`rounded-2xl border p-5 shadow-sm ${cardCls}`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 items-center gap-2">
                <Scale className="h-5 w-5 shrink-0 text-amber-500" />
                <input
                  type="text"
                  value={formulaName}
                  onChange={(e) => setFormulaName(e.target.value)}
                  aria-label="Formula Name"
                  placeholder="Formula Name"
                  className={`w-full max-w-xs rounded-lg border px-2.5 py-1 text-base font-bold outline-none ${inputCls}`}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-500">
                  True Hydration: {scaled.trueHydrationPct}%
                </span>
                <span className={`text-xs font-semibold ${mutedText}`}>
                  Total: {(scaled.targetBaseDoughG / 1000).toFixed(2)} kg
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <label className="block">
                <span className={`text-xs font-semibold ${mutedText}`}>Loaves / Units</span>
                <input
                  type="number"
                  min={1}
                  value={unitCount}
                  onChange={(e) => setUnitCount(Number(e.target.value))}
                  className={`mt-1 w-full rounded-xl border px-3 py-2 font-mono text-lg font-bold outline-none ${inputCls}`}
                />
              </label>

              <label className="block">
                <span className={`text-xs font-semibold ${mutedText}`}>Unit Weight (g)</span>
                <input
                  type="number"
                  min={50}
                  step={10}
                  value={unitWeightG}
                  onChange={(e) => setUnitWeightG(Number(e.target.value))}
                  className={`mt-1 w-full rounded-xl border px-3 py-2 font-mono text-lg font-bold outline-none ${inputCls}`}
                />
              </label>

              <div className="col-span-2 flex flex-col justify-end sm:col-span-1">
                <div
                  className={`rounded-xl border px-3 py-2 text-center ${
                    benchMode ? 'border-zinc-700 bg-zinc-900' : 'border-stone-200 bg-stone-50'
                  }`}
                >
                  <div className={`text-[11px] font-semibold uppercase ${mutedText}`}>
                    Total Flour
                  </div>
                  <div className="font-mono text-lg font-bold">
                    {Math.round(scaled.totalFlourWeightG).toLocaleString()} g
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Formula Table (Tap-to-Check + Custom Ingredients) */}
          <div className={`rounded-2xl border p-5 shadow-sm ${cardCls}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold">Formula &amp; Bench Checklist</h3>
                <p className={`text-xs ${mutedText}`}>
                  Tap any row to check off while scaling. Edit % to adjust live.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {Math.abs(flourSum - 100) > 0.05 && (
                  <button
                    onClick={handleNormalizeFlours}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
                  >
                    Normalize Flours ({flourSum.toFixed(1)}% → 100%)
                  </button>
                )}
                <button
                  onClick={() => setShowAddIngredient((s) => !s)}
                  className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    benchMode
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                      : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-50'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Ingredient
                </button>
              </div>
            </div>

            {/* Inline Custom Ingredient Form */}
            {showAddIngredient && (
              <form
                onSubmit={handleAddCustomIngredient}
                className={`mb-4 grid grid-cols-1 gap-2 rounded-xl border p-3 sm:grid-cols-12 ${
                  benchMode ? 'border-zinc-700 bg-zinc-900/70' : 'border-stone-200 bg-stone-50'
                }`}
              >
                <input
                  type="text"
                  required
                  placeholder="Ingredient name (e.g., Sharp Cheddar)"
                  value={newIngName}
                  onChange={(e) => setNewIngName(e.target.value)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none sm:col-span-5 ${inputCls}`}
                />
                <select
                  value={newIngRole}
                  onChange={(e) => setNewIngRole(e.target.value as NewIngredientRole)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-semibold outline-none sm:col-span-3 ${inputCls}`}
                >
                  <option value="inclusion">Inclusion / Other</option>
                  <option value="flour">Flour (100% base)</option>
                  <option value="water">Water / Liquid</option>
                  <option value="levain">Levain (100% Hyd.)</option>
                </select>
                <div className="flex items-center gap-1 sm:col-span-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={newIngPct}
                    onChange={(e) => setNewIngPct(Number(e.target.value))}
                    className={`w-full rounded-lg border px-2 py-1.5 text-right font-mono text-xs font-semibold outline-none ${inputCls}`}
                  />
                  <span className={`text-xs font-semibold ${mutedText}`}>%</span>
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 sm:col-span-2"
                >
                  Add
                </button>
              </form>
            )}

            <div className="divide-y divide-stone-200/20">
              {scaled.lines.map((line) => {
                const isChecked = Boolean(checkedIds[line.ingredientId]);
                return (
                  <div
                    key={line.ingredientId}
                    onClick={() => toggleCheck(line.ingredientId)}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 transition ${
                      benchMode ? 'py-4 hover:bg-zinc-800/60' : 'py-3 hover:bg-stone-50'
                    } ${isChecked ? 'opacity-45 line-through' : ''}`}
                  >
                    <div className="flex items-center gap-3">
                      {isChecked ? (
                        <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className={`h-6 w-6 shrink-0 ${mutedText}`} />
                      )}
                      <div>
                        <div className={benchMode ? 'text-lg font-bold' : 'text-sm font-semibold'}>
                          {line.nameEn}
                        </div>
                        <div className={`text-xs ${mutedText}`}>
                          {line.isFlour
                            ? 'Flour'
                            : line.stage === 'levain'
                              ? 'Preferment'
                              : 'Base Mix'}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2 sm:gap-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.5"
                          value={line.bakersPct}
                          onChange={(e) =>
                            updatePct(line.ingredientId, Number(e.target.value))
                          }
                          className={`w-20 rounded-lg border px-2 py-1 text-right font-mono text-sm font-semibold outline-none ${inputCls}`}
                        />
                        <span className={`text-xs font-semibold ${mutedText}`}>%</span>
                      </div>

                      <div
                        className={`w-24 text-right font-mono font-bold sm:w-28 ${
                          benchMode ? 'text-xl text-amber-400' : 'text-base'
                        }`}
                      >
                        {Math.round(line.weightG).toLocaleString()} g
                      </div>

                      <button
                        onClick={() => handleRemoveLine(line.ingredientId)}
                        title="Remove ingredient"
                        className={`rounded-lg p-1.5 transition hover:bg-red-500/15 hover:text-red-500 ${mutedText}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Overnight Levain Build */}
          {scaled.levainBuild && (
            <div className={`rounded-2xl border p-5 shadow-sm ${cardCls}`}>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-bold">
                  Overnight Levain Build ({scaled.levainBuild.levainHydrationPct}% Hyd.)
                </h3>
                <span className={`text-xs font-semibold ${mutedText}`}>
                  Includes +{scaled.levainBuild.scrapeBufferPct}% scrape buffer
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  { label: 'Mature Seed', val: scaled.levainBuild.seedG },
                  { label: 'Fresh Flour', val: scaled.levainBuild.flourG },
                  { label: 'Water', val: scaled.levainBuild.waterG },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`rounded-xl border p-3 ${
                      benchMode ? 'border-zinc-700 bg-zinc-900' : 'border-stone-200 bg-stone-50'
                    }`}
                  >
                    <div className={`text-xs font-semibold ${mutedText}`}>{item.label}</div>
                    <div className="mt-1 font-mono text-lg font-bold">
                      {Math.round(item.val).toLocaleString()} g
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: DDT & Smart Ice-Water Splitter (5 cols) */}
        <section className="space-y-6 lg:col-span-5">
          <div className={`rounded-2xl border p-5 shadow-sm ${cardCls}`}>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="h-5 w-5 text-amber-500" />
                <h2 className="text-base font-bold">
                  DDT &amp; Water Temp ({ddt.factorCount}-Factor)
                </h2>
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={useLevainTemp}
                  onChange={(e) => setUseLevainTemp(e.target.checked)}
                  className="accent-amber-500"
                />
                Include Levain
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: `Target DDT (°${tempUnit})`, val: targetDdt, set: setTargetDdt },
                { label: `Room Temp (°${tempUnit})`, val: ambientTemp, set: setAmbientTemp },
                { label: `Flour Temp (°${tempUnit})`, val: flourTemp, set: setFlourTemp },
                { label: `Mixer Friction (°${tempUnit})`, val: mixerFriction, set: setMixerFriction },
                { label: `Tap Water (°${tempUnit})`, val: tapWaterTemp, set: setTapWaterTemp },
                ...(useLevainTemp
                  ? [{ label: `Levain Temp (°${tempUnit})`, val: levainTemp, set: setLevainTemp }]
                  : []),
              ].map((field) => (
                <label key={field.label} className="block">
                  <span className={`text-xs font-semibold ${mutedText}`}>{field.label}</span>
                  <input
                    type="number"
                    step="0.5"
                    value={field.val}
                    onChange={(e) => field.set(Number(e.target.value))}
                    className={`mt-1 w-full rounded-xl border px-3 py-2 font-mono text-base font-bold outline-none ${inputCls}`}
                  />
                </label>
              ))}
            </div>

            {/* Required Water Temp Readout */}
            <div
              className={`mt-5 rounded-2xl border p-4 text-center ${
                ddt.iceSplit.iceNeeded
                  ? 'border-sky-500/40 bg-sky-500/10'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
            >
              <div className="text-xs font-bold uppercase tracking-wide opacity-80">
                Required Water Temperature
              </div>
              <div className="mt-1 font-mono text-4xl font-extrabold">
                {ddt.requiredWaterTemp}°{tempUnit}
              </div>
              <div className={`mt-1 text-xs ${mutedText}`}>
                ({ddt.requiredWaterTempF}°F / {ddt.requiredWaterTempC}°C)
              </div>
            </div>

            {/* Smart Ice-Water Splitter */}
            {ddt.iceSplit.iceNeeded ? (
              <div className="mt-4 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-sky-400">
                  <Snowflake className="h-4 w-4" />
                  Smart Ice-Water Splitter Active ({ddt.iceSplit.icePct}% Ice)
                </div>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="rounded-xl bg-black/20 p-3">
                    <div className="text-xs font-semibold opacity-75">Ice Weight</div>
                    <div className="font-mono text-xl font-extrabold text-sky-300">
                      {Math.round(ddt.iceSplit.iceGrams).toLocaleString()} g
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/20 p-3">
                    <div className="text-xs font-semibold opacity-75">Tap Water</div>
                    <div className="font-mono text-xl font-extrabold">
                      {Math.round(ddt.iceSplit.tapWaterGrams).toLocaleString()} g
                    </div>
                  </div>
                </div>
                {ddt.iceSplit.recommendation && (
                  <p className="mt-2.5 text-xs text-sky-300">
                    {ddt.iceSplit.recommendation}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-400">
                <Droplets className="h-4 w-4 shrink-0" />
                No ice needed — temper {Math.round(totalWaterWeightG).toLocaleString()} g of tap
                water to {ddt.requiredWaterTemp}°{tempUnit}.
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}