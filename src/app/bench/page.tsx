'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  Droplets,
  Flame,
  FolderOpen,
  Lock,
  Moon,
  Play,
  Plus,
  Printer,
  Scale,
  Snowflake,
  Sparkles,
  Sun,
  Timer,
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
import BrandMark from '@/components/BrandMark';
import { calculateDdt } from '@/lib/math/ddt';
import { ensureDefaultSkuForDough } from '@/lib/supabase/ensureDefaultSku';
import { createClient } from '@/lib/supabase/client';
import {
  getEffectiveTier,
  getPlanLimits,
  hasFeatureAccess,
  type PlanTier,
} from '@/lib/plans';
import { UpgradeGate } from '@/components/UpgradeGate';
import RecipeImportModal, {
  ImportedRecipePayload,
} from '@/components/RecipeImportModal';
import {
  DOUGH_TIMER_PRESETS,
  DoughProcessStep,
  useDoughTimers,
} from '@/components/DoughTimerProvider';

type SavedFormulaSummary = {
  id: string;
  name_en: string;
  target_ddt_f: number | null;
  default_unit_count: number | null;
  default_unit_weight_g: number | null;
  process_steps: DoughProcessStep[] | null;
};

type NewIngredientRole = 'flour' | 'water' | 'levain' | 'inclusion';
type FormulaInputMode = 'pct' | 'grams';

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

function roundTo(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function makeStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatTotalMins(totalMins: number): string {
  const safe = Math.max(0, Math.round(totalMins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function sanitizeProcessSteps(raw: unknown): DoughProcessStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: DoughProcessStep[] = [];

  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name : '';
    if (!name.trim()) continue;
    const durationMins = Number(obj.durationMins ?? 0);
    const note = typeof obj.note === 'string' ? obj.note : '';
    const id =
      typeof obj.id === 'string' && obj.id ? obj.id : `step_${idx}_${Date.now()}`;

    steps.push({
      id,
      name,
      durationMins: Number.isFinite(durationMins)
        ? Math.max(1, durationMins)
        : 15,
      note,
    });
  }

  return steps;
}

function DecimalInput({
  value,
  onChange,
  placeholder = '0',
  min = 0,
  integerOnly = false,
  allowNegative = false,
  className = '',
  ariaLabel,
}: {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  min?: number;
  integerOnly?: boolean;
  allowNegative?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused ? draft : value === 0 ? '' : String(value);

  return (
    <input
      type="text"
      inputMode={integerOnly ? 'numeric' : 'decimal'}
      aria-label={ariaLabel}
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
          onChange(allowNegative ? parsed : Math.max(min, parsed));
        } else {
          onChange(allowNegative ? 0 : min);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const pattern = allowNegative
          ? integerOnly
            ? /^-?\d*$/
            : /^-?\d*\.?\d*$/
          : integerOnly
            ? /^\d*$/
            : /^\d*\.?\d*$/;

        if (raw === '' || pattern.test(raw)) {
          setDraft(raw);
          if (raw === '' || raw === '.' || raw === '-' || raw === '-.') {
            onChange(allowNegative ? 0 : 0);
          } else {
            const parsed = integerOnly ? parseInt(raw, 10) : parseFloat(raw);
            if (Number.isFinite(parsed)) {
              onChange(allowNegative ? parsed : Math.max(0, parsed));
            }
          }
        }
      }}
      className={className}
    />
  );
}

export default function FormulaBenchPage() {
  const supabase = useMemo(() => createClient(), []);
  const { startTimer } = useDoughTimers();

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [effectiveTier, setEffectiveTier] = useState<PlanTier>('free');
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
  const [newIngAmount, setNewIngAmount] = useState<number>(10);

  // Scaling & formula state
  const [unitCount, setUnitCount] = useState<number>(1);
  const [unitWeightG, setUnitWeightG] = useState<number>(900);
  const [lines, setLines] = useState<MotherDoughLineRecord[]>(INITIAL_LINES);
  const [inputMode, setInputMode] = useState<FormulaInputMode>('pct');
  const [gramWeightsById, setGramWeightsById] = useState<Record<string, number>>({});

  // Dough Process Timer Stages state
  const [processSteps, setProcessSteps] = useState<DoughProcessStep[]>([]);
  const [showAddStep, setShowAddStep] = useState<boolean>(false);
  const [newStepName, setNewStepName] = useState<string>('');
  const [newStepMins, setNewStepMins] = useState<number>(30);
  const [newStepNote, setNewStepNote] = useState<string>('');

  // DDT state
  const [tempUnit, setTempUnit] = useState<TempUnit>('F');
  const [targetDdt, setTargetDdt] = useState<number>(78);
  const [ambientTemp, setAmbientTemp] = useState<number>(76);
  const [flourTemp, setFlourTemp] = useState<number>(72);
  const [useLevainTemp, setUseLevainTemp] = useState<boolean>(true);
  const [levainTemp, setLevainTemp] = useState<number>(75);
  const [mixerFriction, setMixerFriction] = useState<number>(20);
  const [tapWaterTemp, setTapWaterTemp] = useState<number>(66);

  // Bench Mode, Import Modal & tap-to-check state
  const [benchMode, setBenchMode] = useState<boolean>(false);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  // Plan limits & feature gates
  const planLimits = getPlanLimits(effectiveTier);
  const canCustomizeStages = hasFeatureAccess(effectiveTier, 'custom_stages');
  const hasFiniteFormulaCap = Number.isFinite(planLimits.maxFormulas);
  const atFormulaLimit =
    hasFiniteFormulaCap && savedFormulas.length >= planLimits.maxFormulas;
  const isBlockedNewSave = Boolean(userEmail && !activeFormulaId && atFormulaLimit);

  // Load a specific formula's lines & timer stages from Supabase
  const loadFormulaById = useCallback(
    async (formula: SavedFormulaSummary) => {
      setActiveFormulaId(formula.id);
      setFormulaName(formula.name_en);
      setCheckedIds({});
      setInputMode('pct');
      setGramWeightsById({});
      setProcessSteps(sanitizeProcessSteps(formula.process_steps));

      if (formula.default_unit_count && Number(formula.default_unit_count) > 0) {
        setUnitCount(Number(formula.default_unit_count));
      }
      if (formula.default_unit_weight_g && Number(formula.default_unit_weight_g) > 0) {
        setUnitWeightG(Number(formula.default_unit_weight_g));
      }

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

  // Load bakery subscription tier + all saved formulas for this user
  const fetchSavedFormulas = useCallback(
    async (autoSelectFirst = false) => {
      const [{ data: resolvedBakeryId }, { data: doughs }] = await Promise.all([
        supabase.rpc('ensure_user_bakery', { default_name: 'My Bakery' }),
        supabase
          .from('mother_doughs')
          .select(
            'id, name_en, target_ddt_f, default_unit_count, default_unit_weight_g, process_steps'
          )
          .order('updated_at', { ascending: false }),
      ]);

      if (resolvedBakeryId) {
        const { data: bakeryRow } = await supabase
          .from('bakeries')
          .select('subscription_tier, subscription_status')
          .eq('id', String(resolvedBakeryId))
          .maybeSingle();

        if (bakeryRow) {
          setEffectiveTier(
            getEffectiveTier(
              bakeryRow.subscription_tier,
              bakeryRow.subscription_status
            )
          );
        }
      }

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
        setEffectiveTier('free');
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [supabase, fetchSavedFormulas]);

  const recalcPctsFromGrams = useCallback(
    (
      nextGrams: Record<string, number>,
      currentLines: MotherDoughLineRecord[],
      ingMap: Record<string, IngredientRecord>
    ): MotherDoughLineRecord[] => {
      const totalFlourG = currentLines.reduce(
        (sum, l) =>
          ingMap[l.ingredientId]?.isFlour
            ? sum + Math.max(0, nextGrams[l.ingredientId] ?? 0)
            : sum,
        0
      );
      if (totalFlourG <= 0) return currentLines;

      return currentLines.map((l) => {
        const g = Math.max(0, nextGrams[l.ingredientId] ?? 0);
        return {
          ...l,
          bakersPct: roundTo((g / totalFlourG) * 100, 2),
        };
      });
    },
    []
  );

  const handleNewFormula = () => {
    setActiveFormulaId(null);
    setFormulaName('New Dough Formula');
    setIngredientsMap(DEFAULT_INGREDIENTS);
    setLines(INITIAL_LINES);
    setUnitCount(1);
    setUnitWeightG(900);
    setProcessSteps([]);
    setInputMode('pct');
    setGramWeightsById({});
    setCheckedIds({});
    setSaveNotice(null);
    setSaveError(null);
  };

  const handleLoadSampleSourdough = () => {
    setActiveFormulaId(null);
    setFormulaName('Country Sourdough');
    setIngredientsMap(DEFAULT_INGREDIENTS);
    setLines(INITIAL_LINES);
    setUnitCount(2);
    setUnitWeightG(900);
    setInputMode('pct');
    setGramWeightsById({});
    setCheckedIds({});

    // Set 4-factor DDT defaults in °F
    setTempUnit('F');
    setTargetDdt(78);
    setAmbientTemp(76);
    setFlourTemp(72);
    setUseLevainTemp(true);
    setLevainTemp(75);
    setMixerFriction(20);
    setTapWaterTemp(66);

    // Load the first built-in timer preset (Artisan Sourdough)
    const sourdoughPreset = Object.values(DOUGH_TIMER_PRESETS)[0];
    if (sourdoughPreset) {
      setProcessSteps(
        sourdoughPreset.steps.map((s) => ({
          id: makeStepId(),
          name: s.name,
          durationMins: s.durationMins,
          note: s.note ?? '',
        }))
      );
    }

    setSaveError(null);
    setSaveNotice(
      'Loaded 2 × 900g Country Sourdough — tweak the loaves or click Save Formula to add it to your bakery.'
    );
    setTimeout(() => setSaveNotice(null), 5000);
  };

  const handleImportFormula = (payload: ImportedRecipePayload) => {
    const nextIngMap: Record<string, IngredientRecord> = { ...ingredientsMap };
    const nextLines: MotherDoughLineRecord[] = [];
    const nextGrams: Record<string, number> = {};

    payload.ingredients.forEach((ing, idx) => {
      const id = `imported_${Date.now()}_${idx}`;
      const isFlour = ing.role === 'flour';
      const isWater = ing.role === 'water';
      const isLevain = ing.role === 'levain';

      nextIngMap[id] = {
        id,
        nameEn: ing.name,
        storageZone: isFlour ? 'dry_flours' : 'inclusions_pantry',
        isFlour,
        isWater,
        isLevain,
        hydrationPct: isWater || isLevain ? 100 : 0,
        allergens: isFlour || isLevain ? ['Wheat'] : [],
      };

      nextLines.push({
        ingredientId: id,
        bakersPct: 0,
        stage: isLevain ? 'levain' : 'base_mix',
        prepOffsetDays: isLevain ? -1 : 0,
      });

      nextGrams[id] = ing.weightG;
    });

    const totalImportedG = roundTo(
      Object.values(nextGrams).reduce((sum, g) => sum + g, 0),
      1
    );

    setActiveFormulaId(null);
    setFormulaName(payload.name);
    setIngredientsMap(nextIngMap);
    setGramWeightsById(nextGrams);
    setUnitCount(1);
    if (totalImportedG > 0) setUnitWeightG(totalImportedG);
    setProcessSteps([]);
    setInputMode('grams');
    setLines(recalcPctsFromGrams(nextGrams, nextLines, nextIngMap));
    setCheckedIds({});
    setSaveNotice(`Imported "${payload.name}" — review weights and click Save Formula.`);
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

    const nextIngMap = { ...ingredientsMap, [customId]: newRecord };
    const safeAmt = Number.isNaN(newIngAmount) ? 0 : Math.max(0, newIngAmount);
    const newLine: MotherDoughLineRecord = {
      ingredientId: customId,
      bakersPct: inputMode === 'pct' ? safeAmt : 0,
      stage: isLevain ? 'levain' : 'base_mix',
      prepOffsetDays: isLevain ? -1 : 0,
    };

    const appendedLines = [...lines, newLine];
    setIngredientsMap(nextIngMap);

    if (inputMode === 'grams') {
      const nextGrams = { ...gramWeightsById, [customId]: safeAmt };
      const totalG = appendedLines.reduce(
        (sum, l) => sum + Math.max(0, nextGrams[l.ingredientId] ?? 0),
        0
      );
      setGramWeightsById(nextGrams);
      if (totalG > 0) {
        setUnitWeightG(roundTo(totalG / Math.max(1, unitCount), 1));
      }
      setLines(recalcPctsFromGrams(nextGrams, appendedLines, nextIngMap));
    } else {
      setLines(appendedLines);
    }

    setNewIngName('');
    setNewIngAmount(inputMode === 'grams' ? 100 : 10);
    setNewIngRole('inclusion');
    setShowAddIngredient(false);
  };

  const handleRemoveLine = (ingredientId: string) => {
    const remaining = lines.filter((l) => l.ingredientId !== ingredientId);
    if (inputMode === 'grams') {
      const nextGrams = { ...gramWeightsById };
      delete nextGrams[ingredientId];
      const totalG = remaining.reduce(
        (sum, l) => sum + Math.max(0, nextGrams[l.ingredientId] ?? 0),
        0
      );
      setGramWeightsById(nextGrams);
      if (totalG > 0) {
        setUnitWeightG(roundTo(totalG / Math.max(1, unitCount), 1));
      }
      setLines(recalcPctsFromGrams(nextGrams, remaining, ingredientsMap));
    } else {
      setLines(remaining);
    }
  };

  const handleMoveLine = (ingredientId: string, direction: 'up' | 'down') => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.ingredientId === ingredientId);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  // Process Timer Stage Handlers
  const handleLoadTimerPreset = (key: keyof typeof DOUGH_TIMER_PRESETS) => {
    if (
      processSteps.length > 0 &&
      !window.confirm('Replace current process stages with this preset?')
    ) {
      return;
    }
    const preset = DOUGH_TIMER_PRESETS[key];
    setProcessSteps(
      preset.steps.map((s) => ({
        id: makeStepId(),
        name: s.name,
        durationMins: s.durationMins,
        note: s.note ?? '',
      }))
    );
  };

  const handleAddProcessStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCustomizeStages) return;
    const cleanName = newStepName.trim();
    if (!cleanName) return;
    setProcessSteps((prev) => [
      ...prev,
      {
        id: makeStepId(),
        name: cleanName,
        durationMins: Math.max(1, Math.round(newStepMins || 15)),
        note: newStepNote.trim(),
      },
    ]);
    setNewStepName('');
    setNewStepMins(30);
    setNewStepNote('');
    setShowAddStep(false);
  };

  const handleUpdateStep = (
    stepId: string,
    patch: Partial<DoughProcessStep>
  ) => {
    if (!canCustomizeStages) return;
    setProcessSteps((prev) =>
      prev.map((s) => (s.id === stepId ? { ...s, ...patch } : s))
    );
  };

  const handleMoveStep = (stepId: string, direction: 'up' | 'down') => {
    if (!canCustomizeStages) return;
    setProcessSteps((prev) => {
      const idx = prev.findIndex((s) => s.id === stepId);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleRemoveStep = (stepId: string) => {
    if (!canCustomizeStages) return;
    setProcessSteps((prev) => prev.filter((s) => s.id !== stepId));
  };

  const totalProcessMins = useMemo(
    () => processSteps.reduce((sum, s) => sum + Math.max(0, s.durationMins), 0),
    [processSteps]
  );

  const gramsModeTotalG = useMemo(
    () =>
      lines.reduce(
        (sum, l) => sum + Math.max(0, gramWeightsById[l.ingredientId] ?? 0),
        0
      ),
    [lines, gramWeightsById]
  );

  const handleSaveClick = async () => {
    if (!userEmail) {
      window.location.href = '/login';
      return;
    }

    if (!activeFormulaId && atFormulaLimit) {
      setSaveError(
        `Your ${planLimits.label} plan includes up to ${planLimits.maxFormulas} saved formulas. Delete one or upgrade to Cottage ($19/mo) for unlimited formulas.`
      );
      return;
    }

    const cleanName = formulaName.trim() || 'Untitled Formula';
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      const { data: bakeryId, error: bakeryErr } = await supabase.rpc(
        'ensure_user_bakery',
        { default_name: 'My Bakery' }
      );
      if (bakeryErr || !bakeryId) {
        throw new Error(bakeryErr?.message || 'Could not create bakery workspace');
      }

      // Double-check live count on new formula creation for finite caps
      if (!activeFormulaId && hasFiniteFormulaCap) {
        const { count, error: countErr } = await supabase
          .from('mother_doughs')
          .select('id', { count: 'exact', head: true })
          .eq('bakery_id', bakeryId);

        if (countErr) throw new Error(countErr.message);
        if ((count ?? 0) >= planLimits.maxFormulas) {
          throw new Error(
            `Free plan limit reached (${planLimits.maxFormulas} saved formulas). Upgrade to Cottage ($19/mo) in Settings → Billing & Plan for unlimited formulas.`
          );
        }
      }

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

      const targetDdtF =
        tempUnit === 'F' ? targetDdt : Math.round(((targetDdt * 9) / 5 + 32) * 10) / 10;

      const effectiveUnitCount = Math.max(1, Math.round(unitCount));
      const effectiveUnitWeightG =
        inputMode === 'grams' && gramsModeTotalG > 0
          ? roundTo(gramsModeTotalG / effectiveUnitCount, 1)
          : Math.max(1, unitWeightG);

      const cleanedSteps: DoughProcessStep[] = processSteps
        .filter((s) => s.name.trim() !== '')
        .map((s) => ({
          id: s.id,
          name: s.name.trim(),
          durationMins: Math.max(1, Math.round(s.durationMins)),
          note: s.note?.trim() ?? '',
        }));

      setUnitCount(effectiveUnitCount);
      setUnitWeightG(effectiveUnitWeightG);
      if (canCustomizeStages) {
        setProcessSteps(cleanedSteps);
      }

      let doughId = activeFormulaId;

      if (doughId) {
        const updatePayload: Record<string, unknown> = {
          name_en: cleanName,
          target_ddt_f: targetDdtF,
          default_unit_count: effectiveUnitCount,
          default_unit_weight_g: effectiveUnitWeightG,
          updated_at: new Date().toISOString(),
        };
        if (canCustomizeStages) {
          updatePayload.process_steps = cleanedSteps;
        }

        const { error: updErr } = await supabase
          .from('mother_doughs')
          .update(updatePayload)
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
            default_unit_count: effectiveUnitCount,
            default_unit_weight_g: effectiveUnitWeightG,
            process_steps: canCustomizeStages ? cleanedSteps : [],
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

      if (doughId) {
        await ensureDefaultSkuForDough(supabase, {
          bakeryId: String(bakeryId),
          motherDoughId: doughId,
          nameEn: cleanName,
          unitRawWeightG: effectiveUnitWeightG,
        });
      }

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
      setSaveNotice(`Saved "${cleanName}" (${effectiveUnitCount} × ${effectiveUnitWeightG}g)!`);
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

  const targetBaseDoughG =
    inputMode === 'grams'
      ? Math.max(0, gramsModeTotalG)
      : Math.max(0, unitCount * unitWeightG);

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

  const handleSwitchInputMode = (nextMode: FormulaInputMode) => {
    if (nextMode === inputMode) return;
    if (nextMode === 'grams') {
      const snapshot: Record<string, number> = {};
      for (const l of scaled.lines) {
        snapshot[l.ingredientId] = roundTo(l.weightG, 1);
      }
      setGramWeightsById(snapshot);
      setNewIngAmount(100);
    } else {
      setNewIngAmount(10);
    }
    setInputMode(nextMode);
  };

  const handleUnitCountChange = (nextCount: number) => {
    setUnitCount(nextCount);
    if (inputMode === 'grams') {
      const nextScaled = scaleMotherDough(
        motherDough,
        ingredientsMap,
        Math.max(0, nextCount * unitWeightG)
      );
      const nextGrams: Record<string, number> = {};
      for (const l of nextScaled.lines) {
        nextGrams[l.ingredientId] = roundTo(l.weightG, 1);
      }
      setGramWeightsById(nextGrams);
    }
  };

  const handleUnitWeightChange = (nextWeightG: number) => {
    setUnitWeightG(nextWeightG);
    if (inputMode === 'grams') {
      const nextScaled = scaleMotherDough(
        motherDough,
        ingredientsMap,
        Math.max(0, unitCount * nextWeightG)
      );
      const nextGrams: Record<string, number> = {};
      for (const l of nextScaled.lines) {
        nextGrams[l.ingredientId] = roundTo(l.weightG, 1);
      }
      setGramWeightsById(nextGrams);
    }
  };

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

  const updateGrams = (ingredientId: string, nextGramsVal: number) => {
    const safeVal = Number.isNaN(nextGramsVal) ? 0 : Math.max(0, nextGramsVal);
    const nextGrams = { ...gramWeightsById, [ingredientId]: safeVal };
    const totalG = lines.reduce(
      (sum, l) => sum + Math.max(0, nextGrams[l.ingredientId] ?? 0),
      0
    );
    setGramWeightsById(nextGrams);
    if (totalG > 0) {
      setUnitWeightG(roundTo(totalG / Math.max(1, unitCount), 1));
    }
    setLines((prev) => recalcPctsFromGrams(nextGrams, prev, ingredientsMap));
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
    <div className={`min-h-screen overflow-x-hidden pb-28 transition-colors ${bgMain}`}>
      {/* Top Bar */}
      <header
        className={`sticky top-0 z-20 border-b backdrop-blur print:hidden ${
          benchMode ? 'bg-[#0f1115]/95 border-zinc-800' : 'bg-white/90 border-stone-200'
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-3 py-3 sm:px-4">
          <div className="flex items-center gap-2.5">
            <BrandMark size="md" />
            <div>
              <h1 className="text-lg font-bold tracking-tight">Formula Bench</h1>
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
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                benchMode
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
              }`}
            >
              {benchMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {benchMode ? 'Exit Bench' : 'Bench Mode'}
            </button>

            <button
              onClick={() => window.print()}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                benchMode
                  ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                  : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
              }`}
            >
              <Printer className="h-4 w-4" />
              Print
            </button>

            <button
              onClick={handleSaveClick}
              disabled={saving || isBlockedNewSave}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 shadow-sm hover:bg-amber-400 disabled:opacity-50 sm:px-3.5"
            >
              <Sparkles className="h-4 w-4" />
              {saving
                ? 'Saving...'
                : isBlockedNewSave
                  ? 'Limit Reached (3/3)'
                  : userEmail
                    ? 'Save Formula'
                    : 'Save Free'}
            </button>

            {userEmail && (
              <button
                onClick={handleSignOut}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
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
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <FolderOpen className="h-4 w-4 shrink-0 text-amber-500" />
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
                  className={`max-w-full min-w-0 rounded-lg border px-2.5 py-1 text-xs font-semibold outline-none ${inputCls}`}
                >
                  {!activeFormulaId && <option value="__new__">* Unsaved: {formulaName}</option>}
                  {savedFormulas.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name_en}
                    </option>
                  ))}
                </select>

                {hasFiniteFormulaCap && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                      atFormulaLimit
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-500'
                        : benchMode
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-400'
                          : 'border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {savedFormulas.length} / {planLimits.maxFormulas} Free
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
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
      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:space-y-6 sm:px-4 sm:py-6">
        {/* First-Run Starter Banner for New Free Accounts */}
        {userEmail && savedFormulas.length === 0 && (
          <div
            className={`print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
              benchMode
                ? 'border-amber-500/40 bg-amber-500/10 text-zinc-100'
                : 'border-amber-300 bg-amber-50 text-stone-900'
            }`}
          >
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-bold text-amber-500">
                <Sparkles className="h-4 w-4" />
                New to FlourBench? Test-drive a live bake in one click.
              </div>
              <p className={`text-xs ${mutedText}`}>
                Load a 2-loaf Country Sourdough with Baker&apos;s %, 100% liquid levain build, 4-factor DDT water temp, and fold timers—then hit <strong>Save Formula</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadSampleSourdough}
              className="shrink-0 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 shadow-sm hover:bg-amber-400 transition cursor-pointer"
            >
              Load Sample Sourdough
            </button>
          </div>
        )}

        {/* Free Tier Formula Limit Gate Banner */}
        {isBlockedNewSave && (
          <div className="print:hidden">
            <UpgradeGate
              requiredTier="cottage"
              compact
              title="You’ve Reached Your 3 Saved Formula Limit"
              description="You can still use the calculator below or switch to and edit any of your 3 saved formulas. Upgrade to Cottage for unlimited saved formulas, sub-recipes, custom dough timers, and print-ready FDA labels."
            />
          </div>
        )}

        <div className="grid gap-5 sm:gap-6 lg:grid-cols-12">
          {/* LEFT COLUMN: Formula & Scaling (7 cols) */}
          <section className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-7">
            {/* Batch Controls */}
            <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${cardCls}`}>
              <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Scale className="h-5 w-5 shrink-0 text-amber-500" />
                  <input
                    type="text"
                    value={formulaName}
                    onChange={(e) => setFormulaName(e.target.value)}
                    aria-label="Formula Name"
                    placeholder="Formula Name"
                    className={`min-w-0 w-full rounded-lg border px-2.5 py-1.5 text-base font-bold outline-none sm:max-w-xs ${inputCls}`}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-500">
                    True Hydration: {scaled.trueHydrationPct}%
                  </span>
                  <span className={`whitespace-nowrap text-xs font-semibold ${mutedText}`}>
                    Total: {(scaled.targetBaseDoughG / 1000).toFixed(2)} kg
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                <label className="block min-w-0">
                  <span className={`text-xs font-semibold ${mutedText}`}>Loaves / Units</span>
                  <DecimalInput
                    integerOnly
                    min={1}
                    placeholder="1"
                    value={unitCount}
                    onChange={handleUnitCountChange}
                    ariaLabel="Loaves or Units"
                    className={`mt-1 w-full rounded-xl border px-3 py-2 font-mono text-lg font-bold outline-none ${inputCls}`}
                  />
                </label>

                <label className="block min-w-0">
                  <span className={`text-xs font-semibold ${mutedText}`}>Unit Weight (g)</span>
                  <DecimalInput
                    min={1}
                    placeholder="900"
                    value={unitWeightG}
                    onChange={handleUnitWeightChange}
                    ariaLabel="Unit Weight in grams"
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

            {/* Formula Table */}
            <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${cardCls}`}>
              <div className="mb-3 space-y-3">
                <div>
                  <h3 className="text-base font-bold">Formula &amp; Bench Checklist</h3>
                  <p className={`text-xs ${mutedText}`}>
                    {inputMode === 'pct'
                      ? 'Tap any row to check off while scaling. Edit % or use ↑/↓ to reorder.'
                      : 'Enter weights in grams — Baker’s % updates automatically from total flour.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <div
                    className={`flex rounded-lg border p-0.5 text-xs font-semibold ${
                      benchMode ? 'border-zinc-700 bg-zinc-900' : 'border-stone-200 bg-stone-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSwitchInputMode('pct')}
                      className={`rounded-md px-2.5 py-1 transition ${
                        inputMode === 'pct' ? 'bg-amber-500 text-stone-950' : mutedText
                      }`}
                    >
                      Baker&apos;s %
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchInputMode('grams')}
                      className={`rounded-md px-2.5 py-1 transition ${
                        inputMode === 'grams' ? 'bg-amber-500 text-stone-950' : mutedText
                      }`}
                    >
                      Grams (g)
                    </button>
                  </div>

                  {inputMode === 'pct' && Math.abs(flourSum - 100) > 0.05 && (
                    <button
                      type="button"
                      onClick={handleNormalizeFlours}
                      className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
                    >
                      Normalize Flours ({flourSum.toFixed(1)}% → 100%)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowImportModal(true)}
                    className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-500 hover:bg-amber-500/25 transition"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    Import / Paste
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAddIngredient((s) => !s)}
                    className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      benchMode
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                        : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-50'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    Add Ingredient
                  </button>
                </div>
              </div>

              {showAddIngredient && (
                <form
                  onSubmit={handleAddCustomIngredient}
                  className={`mb-4 grid grid-cols-1 gap-2 rounded-xl border p-3 sm:grid-cols-12 print:hidden ${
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
                    <DecimalInput
                      min={0}
                      value={newIngAmount}
                      onChange={setNewIngAmount}
                      ariaLabel={
                        inputMode === 'grams' ? 'New ingredient grams' : 'New ingredient percent'
                      }
                      className={`w-full rounded-lg border px-2 py-1.5 text-right font-mono text-xs font-semibold outline-none ${inputCls}`}
                    />
                    <span className={`text-xs font-semibold ${mutedText}`}>
                      {inputMode === 'grams' ? 'g' : '%'}
                    </span>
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
                {scaled.lines.map((line, idx) => {
                  const isChecked = Boolean(checkedIds[line.ingredientId]);
                  const isFirst = idx === 0;
                  const isLast = idx === scaled.lines.length - 1;

                  return (
                    <div
                      key={line.ingredientId}
                      onClick={() => toggleCheck(line.ingredientId)}
                      className={`flex cursor-pointer flex-col gap-2.5 rounded-xl px-2 transition sm:flex-row sm:items-center sm:justify-between sm:px-3 ${
                        benchMode ? 'py-3.5 hover:bg-zinc-800/60' : 'py-3 hover:bg-stone-50'
                      } ${isChecked ? 'opacity-45 line-through' : ''}`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5 sm:flex-1 sm:gap-3">
                        {isChecked ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500 sm:h-6 sm:w-6" />
                        ) : (
                          <Circle className={`h-5 w-5 shrink-0 sm:h-6 sm:w-6 ${mutedText}`} />
                        )}
                        <div className="min-w-0 flex-1">
                          <div
                            className={`break-words leading-snug ${
                              benchMode ? 'text-lg font-bold' : 'text-sm font-semibold'
                            }`}
                          >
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
                        className="flex items-center justify-between gap-2 pl-7 sm:shrink-0 sm:justify-end sm:gap-2.5 sm:pl-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-0.5 print:hidden">
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => handleMoveLine(line.ingredientId, 'up')}
                            title="Move ingredient up"
                            aria-label={`Move ${line.nameEn} up`}
                            className={`rounded p-1 transition hover:bg-amber-500/15 hover:text-amber-500 disabled:opacity-25 disabled:hover:bg-transparent ${mutedText}`}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => handleMoveLine(line.ingredientId, 'down')}
                            title="Move ingredient down"
                            aria-label={`Move ${line.nameEn} down`}
                            className={`rounded p-1 transition hover:bg-amber-500/15 hover:text-amber-500 disabled:opacity-25 disabled:hover:bg-transparent ${mutedText}`}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2 sm:gap-2.5">
                          {inputMode === 'pct' ? (
                            <>
                              <div className="flex items-center gap-1">
                                <DecimalInput
                                  min={0}
                                  value={line.bakersPct}
                                  onChange={(val) => updatePct(line.ingredientId, val)}
                                  ariaLabel={`${line.nameEn} percent`}
                                  className={`w-16 rounded-lg border px-1.5 py-1 text-right font-mono text-sm font-semibold outline-none sm:w-20 sm:px-2 ${inputCls}`}
                                />
                                <span className={`text-xs font-semibold ${mutedText}`}>%</span>
                              </div>

                              <div
                                className={`min-w-[4.75rem] whitespace-nowrap text-right font-mono font-bold sm:w-24 ${
                                  benchMode ? 'text-lg text-amber-400 sm:text-xl' : 'text-sm sm:text-base'
                                }`}
                              >
                                {Math.round(line.weightG).toLocaleString()} g
                              </div>
                            </>
                          ) : (
                            <>
                              <div
                                className={`w-14 whitespace-nowrap text-right font-mono text-xs font-semibold sm:w-16 ${mutedText}`}
                              >
                                {line.bakersPct.toFixed(1)}%
                              </div>

                              <div className="flex items-center gap-1">
                                <DecimalInput
                                  min={0}
                                  value={gramWeightsById[line.ingredientId] ?? 0}
                                  onChange={(val) => updateGrams(line.ingredientId, val)}
                                  ariaLabel={`${line.nameEn} grams`}
                                  className={`w-20 rounded-lg border px-2 py-1 text-right font-mono text-sm font-bold outline-none sm:w-24 ${inputCls}`}
                                />
                                <span className={`text-xs font-semibold ${mutedText}`}>g</span>
                              </div>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.ingredientId)}
                            title="Remove ingredient"
                            className={`rounded-lg p-1.5 transition hover:bg-red-500/15 hover:text-red-500 print:hidden ${mutedText}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Overnight Levain Build */}
            {scaled.levainBuild && (
              <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${cardCls}`}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">
                    Overnight Levain Build ({scaled.levainBuild.levainHydrationPct}% Hyd.)
                  </h3>
                  <span className={`text-xs font-semibold ${mutedText}`}>
                    Includes +{scaled.levainBuild.scrapeBufferPct}% scrape buffer
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center sm:gap-3">
                  {[
                    { label: 'Mature Seed', val: scaled.levainBuild.seedG },
                    { label: 'Fresh Flour', val: scaled.levainBuild.flourG },
                    { label: 'Water', val: scaled.levainBuild.waterG },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className={`rounded-xl border p-2.5 sm:p-3 ${
                        benchMode ? 'border-zinc-700 bg-zinc-900' : 'border-stone-200 bg-stone-50'
                      }`}
                    >
                      <div className={`text-[11px] font-semibold sm:text-xs ${mutedText}`}>
                        {item.label}
                      </div>
                      <div className="mt-1 font-mono text-base font-bold sm:text-lg">
                        {Math.round(item.val).toLocaleString()} g
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN: DDT & Dough Process Timers (5 cols) */}
          <section className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-5">
            {/* DDT Card */}
            <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${cardCls}`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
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
                  <label key={field.label} className="block min-w-0">
                    <span className={`text-xs font-semibold ${mutedText}`}>{field.label}</span>
                    <DecimalInput
                      allowNegative
                      value={field.val}
                      onChange={field.set}
                      ariaLabel={field.label}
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
                    <Snowflake className="h-4 w-4 shrink-0" />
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

            {/* Dough Process & Multi-Stage Timer Card */}
            <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${cardCls}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Timer className="h-5 w-5 text-amber-500" />
                  <div>
                    <h2 className="text-base font-bold">Dough Process &amp; Timers</h2>
                    <p className={`text-xs ${mutedText}`}>
                      {processSteps.length > 0
                        ? `${processSteps.length} stages · Total ${formatTotalMins(totalProcessMins)}`
                        : canCustomizeStages
                          ? 'Custom mix, autolyse, fold, bulk & bake timers'
                          : 'Basic preset timers (Custom stages on Cottage+)'}
                    </p>
                  </div>
                </div>

                {processSteps.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      startTimer({
                        formulaId: activeFormulaId,
                        formulaName,
                        steps: processSteps,
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 shadow-sm hover:bg-amber-400 cursor-pointer print:hidden"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start Timer
                  </button>
                )}
              </div>

              {/* Quick Presets + Add Stage */}
              <div className="mb-3 flex flex-wrap items-center gap-1.5 print:hidden">
                {(
                  Object.keys(DOUGH_TIMER_PRESETS) as Array<
                    keyof typeof DOUGH_TIMER_PRESETS
                  >
                ).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleLoadTimerPreset(key)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      benchMode
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-500/60'
                        : 'border-stone-200 bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    + {DOUGH_TIMER_PRESETS[key].label}
                  </button>
                ))}

                {canCustomizeStages ? (
                  <button
                    type="button"
                    onClick={() => setShowAddStep((s) => !s)}
                    className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-500 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Add Stage
                  </button>
                ) : (
                  <Link
                    href="/settings?tab=billing"
                    className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-500 hover:bg-amber-500/20"
                  >
                    <Lock className="h-3 w-3" />
                    Custom Stages · Cottage+
                  </Link>
                )}
              </div>

              {/* Inline Add Stage Form (Cottage+) */}
              {canCustomizeStages && showAddStep && (
                <form
                  onSubmit={handleAddProcessStep}
                  className={`mb-3 space-y-2 rounded-xl border p-3 print:hidden ${
                    benchMode ? 'border-zinc-700 bg-zinc-900/70' : 'border-stone-200 bg-stone-50'
                  }`}
                >
                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Stage (e.g., Autolyse, Fold 1, Steam Bake)"
                      value={newStepName}
                      onChange={(e) => setNewStepName(e.target.value)}
                      className={`col-span-8 rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none ${inputCls}`}
                    />
                    <div className="col-span-4 flex items-center gap-1">
                      <DecimalInput
                        integerOnly
                        min={1}
                        value={newStepMins}
                        onChange={setNewStepMins}
                        ariaLabel="Stage minutes"
                        className={`w-full rounded-lg border px-2 py-1.5 text-right font-mono text-xs font-bold outline-none ${inputCls}`}
                      />
                      <span className={`text-xs font-semibold ${mutedText}`}>m</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Optional note (e.g., 78°F target, 500°F steam)"
                      value={newStepNote}
                      onChange={(e) => setNewStepNote(e.target.value)}
                      className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              {/* Stage List */}
              {processSteps.length === 0 ? (
                <p
                  className={`rounded-xl border border-dashed p-3.5 text-xs ${
                    benchMode ? 'border-zinc-800 text-zinc-400' : 'border-stone-300 text-stone-500'
                  }`}
                >
                  {canCustomizeStages ? (
                    <>
                      Pick a preset above or click <strong>+ Add Stage</strong> to build custom autolyse, mix, fold, proof, and bake timers for <strong>{formulaName}</strong>. Click <strong>Save Formula</strong> to keep them permanently.
                    </>
                  ) : (
                    <>
                      Pick any built-in preset above and hit <strong>Start Timer</strong> to run your bake. Upgrade to{' '}
                      <Link
                        href="/settings?tab=billing"
                        className="font-semibold text-amber-500 underline"
                      >
                        Cottage ($19/mo)
                      </Link>{' '}
                      to customize and save your own fold, proof, and bake stages per formula.
                    </>
                  )}
                </p>
              ) : (
                <div className="space-y-2">
                  {processSteps.map((step, idx) => (
                    <div
                      key={step.id}
                      className={`rounded-xl border p-2.5 ${
                        benchMode ? 'border-zinc-800 bg-zinc-900/60' : 'border-stone-200 bg-stone-50'
                      }`}
                    >
                      {canCustomizeStages ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <div className="flex flex-col print:hidden">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveStep(step.id, 'up')}
                                aria-label={`Move ${step.name} up`}
                                className={`rounded p-0.5 hover:text-amber-500 disabled:opacity-25 ${mutedText}`}
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === processSteps.length - 1}
                                onClick={() => handleMoveStep(step.id, 'down')}
                                aria-label={`Move ${step.name} down`}
                                className={`rounded p-0.5 hover:text-amber-500 disabled:opacity-25 ${mutedText}`}
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>

                            <input
                              type="text"
                              value={step.name}
                              onChange={(e) =>
                                handleUpdateStep(step.id, { name: e.target.value })
                              }
                              aria-label="Stage name"
                              className={`min-w-0 flex-1 rounded-md border px-2 py-1 text-xs font-bold outline-none ${inputCls}`}
                            />

                            <div className="flex shrink-0 items-center gap-1">
                              <DecimalInput
                                integerOnly
                                min={1}
                                value={step.durationMins}
                                onChange={(val) =>
                                  handleUpdateStep(step.id, { durationMins: Math.max(1, val) })
                                }
                                ariaLabel={`${step.name} duration in minutes`}
                                className={`w-14 rounded-md border px-1.5 py-1 text-right font-mono text-xs font-bold outline-none ${inputCls}`}
                              />
                              <span className={`text-[11px] font-semibold ${mutedText}`}>m</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveStep(step.id)}
                              title="Remove stage"
                              className={`rounded p-1 hover:bg-red-500/15 hover:text-red-500 print:hidden ${mutedText}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <input
                            type="text"
                            value={step.note ?? ''}
                            onChange={(e) =>
                              handleUpdateStep(step.id, { note: e.target.value })
                            }
                            placeholder="Add temp / fold / oven note..."
                            className={`mt-1.5 w-full rounded-md border px-2 py-1 text-[11px] outline-none ${inputCls}`}
                          />
                        </>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold">
                              {idx + 1}. {step.name}
                            </div>
                            {step.note && (
                              <div className={`mt-0.5 text-[11px] ${mutedText}`}>
                                {step.note}
                              </div>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold text-amber-500">
                            {step.durationMins}m
                          </span>
                        </div>
                      )}
                    </div>
                  ))}

                  {!canCustomizeStages && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] print:hidden">
                      <span className={benchMode ? 'text-amber-200' : 'text-amber-900'}>
                        Upgrade to Cottage ($19/mo) to edit, reorder, and save custom stages.
                      </span>
                      <Link
                        href="/settings?tab=billing"
                        className="shrink-0 font-bold text-amber-500 hover:underline"
                      >
                        Upgrade
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>

        {effectiveTier === 'free' && (
          <div className="hidden print:flex items-center justify-between border-t border-stone-300 pt-2 text-[10px] text-stone-500">
            <span>Scaled with FlourBench</span>
            <span>Upgrade to Cottage for unlimited formulas &amp; clean FDA labels</span>
          </div>
        )}
      </main>

      <RecipeImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        mode="formula"
        onConfirmImport={handleImportFormula}
      />
    </div>
  );
}