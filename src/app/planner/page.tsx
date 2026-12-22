'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  calculateBakeDayPlan,
  PlannedSku,
  PlannerIngredientLine,
} from '@/lib/bakeday';

interface LoadedFormula {
  id: string;
  name_en: string;
  lines: PlannerIngredientLine[];
}

interface SkuInputState {
  targetUnits: number;
  unitWeightGrams: number;
}

function inferCategory(
  nameEn: string,
  isFlour: boolean,
  hydrationPct: number,
  stage: string | null
): PlannerIngredientLine['category'] {
  const name = nameEn.toLowerCase();
  const stg = (stage ?? '').toLowerCase();

  if (isFlour) return 'flour';
  if (
    stg.includes('levain') ||
    name.includes('levain') ||
    name.includes('starter')
  ) {
    return 'levain';
  }
  if (
    hydrationPct >= 80 ||
    name.includes('water') ||
    name.includes('milk')
  ) {
    return 'liquid';
  }
  if (name.includes('salt')) return 'salt';
  if (stg.includes('inclusion') || stg.includes('fold')) return 'inclusion';
  return 'other';
}

function formatWeight(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2)} kg`;
  }
  return `${grams.toLocaleString()} g`;
}

export default function BakeDayPlannerPage() {
  const supabase = useMemo(() => createClient(), []);

  const [formulas, setFormulas] = useState<LoadedFormula[]>([]);
  const [skuInputs, setSkuInputs] = useState<Record<string, SkuInputState>>({});
  const [maxMixerKg, setMaxMixerKg] = useState<number>(40);
  const [levainBufferPct, setLevainBufferPct] = useState<number>(10);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadFormulas() {
      setLoading(true);
      setError(null);

      const { data: doughs, error: doughErr } = await supabase
        .from('mother_doughs')
        .select('id, name_en')
        .order('name_en', { ascending: true });

      if (doughErr) {
        setError(doughErr.message);
        setLoading(false);
        return;
      }

      if (!doughs || doughs.length === 0) {
        setFormulas([]);
        setLoading(false);
        return;
      }

      const doughIds = doughs.map((d) => d.id);
      const { data: linesData, error: linesErr } = await supabase
        .from('mother_dough_lines')
        .select(
          'mother_dough_id, bakers_pct, stage, sort_order, ingredients(id, name_en, is_flour, hydration_pct)'
        )
        .in('mother_dough_id', doughIds)
        .order('sort_order', { ascending: true });

      if (linesErr) {
        setError(linesErr.message);
        setLoading(false);
        return;
      }

      const linesByDough = new Map<string, PlannerIngredientLine[]>();
      for (const row of linesData ?? []) {
        const ing = row.ingredients as unknown as {
          id: string;
          name_en: string;
          is_flour: boolean;
          hydration_pct: number;
        } | null;

        if (!ing) continue;

        const list = linesByDough.get(row.mother_dough_id) ?? [];
        list.push({
          ingredientId: ing.id,
          name: ing.name_en,
          category: inferCategory(
            ing.name_en,
            ing.is_flour,
            Number(ing.hydration_pct ?? 0),
            row.stage
          ),
          bakersPercent: Number(row.bakers_pct ?? 0),
        });
        linesByDough.set(row.mother_dough_id, list);
      }

      const loaded: LoadedFormula[] = doughs.map((d) => ({
        id: d.id,
        name_en: d.name_en,
        lines: linesByDough.get(d.id) ?? [],
      }));

      setFormulas(loaded);
      setSkuInputs((prev) => {
        const next = { ...prev };
        for (const f of loaded) {
          if (!next[f.id]) {
            next[f.id] = { targetUnits: 0, unitWeightGrams: 900 };
          }
        }
        return next;
      });
      setLoading(false);
    }

    loadFormulas();
  }, [supabase]);

  const plannedSkus: PlannedSku[] = useMemo(() => {
    return formulas.map((f) => {
      const input = skuInputs[f.id] ?? { targetUnits: 0, unitWeightGrams: 900 };
      return {
        formulaId: f.id,
        formulaName: f.name_en,
        targetUnits: input.targetUnits,
        unitWeightGrams: input.unitWeightGrams,
        lines: f.lines,
      };
    });
  }, [formulas, skuInputs]);

  const plan = useMemo(
    () =>
      calculateBakeDayPlan(plannedSkus, {
        maxMixerCapacityGrams: Math.max(1, maxMixerKg) * 1000,
        levainBufferPercent: Math.max(0, levainBufferPct),
        levainHydrationPercent: 100,
        levainSeedPercent: 20,
      }),
    [plannedSkus, maxMixerKg, levainBufferPct]
  );

  const updateSkuInput = (
    formulaId: string,
    field: keyof SkuInputState,
    value: number
  ) => {
    setSkuInputs((prev) => ({
      ...prev,
      [formulaId]: {
        ...(prev[formulaId] ?? { targetUnits: 0, unitWeightGrams: 900 }),
        [field]: Number.isNaN(value) ? 0 : Math.max(0, value),
      },
    }));
  };

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Navigation */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-amber-400">
              BenchOS · Bake Day Planner
            </h1>
            <p className="text-sm text-stone-400">
              Combine multiple saved formulas into one master pull, levain build, and mixer schedule.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="px-4 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-sm font-medium text-stone-200 transition"
            >
              ← Formula Bench
            </Link>
          </div>
        </header>

        {/* Global Settings */}
        <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 bg-stone-900 border border-stone-800 rounded-xl p-4">
          <div>
            <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
              Max Mixer Capacity (kg)
            </label>
            <input
              type="number"
              min={1}
              placeholder="40"
              value={maxMixerKg === 0 ? '' : maxMixerKg}
              onChange={(e) => setMaxMixerKg(Number(e.target.value))}
              className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-stone-400 mb-1">
              Levain Scrape Buffer (%)
            </label>
            <input
              type="number"
              min={0}
              placeholder="10"
              value={levainBufferPct === 0 ? '' : levainBufferPct}
              onChange={(e) => setLevainBufferPct(Number(e.target.value))}
              className="w-full rounded-lg bg-stone-950 border border-stone-700 px-3 py-2 text-sm text-stone-100"
            />
          </div>
          <div className="bg-stone-950/60 rounded-lg p-3 border border-stone-800">
            <div className="text-xs uppercase tracking-wider text-stone-400">
              Total Units
            </div>
            <div className="text-2xl font-bold text-stone-100">
              {plan.totalUnits.toLocaleString()}
            </div>
          </div>
          <div className="bg-stone-950/60 rounded-lg p-3 border border-stone-800">
            <div className="text-xs uppercase tracking-wider text-stone-400">
              Total Dough Weight
            </div>
            <div className="text-2xl font-bold text-amber-400">
              {formatWeight(plan.totalDoughGrams)}
            </div>
          </div>
        </section>

        {error && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm">
            Error loading formulas: {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Formula Production Counts */}
          <section className="lg:col-span-5 bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-4">
            <h2 className="text-lg font-semibold text-stone-100">
              1. Select Bake Day Quantities
            </h2>

            {loading ? (
              <p className="text-sm text-stone-400">Loading saved formulas...</p>
            ) : formulas.length === 0 ? (
              <p className="text-sm text-stone-400">
                No saved formulas found yet. Go back to the Formula Bench and save at least one formula first.
              </p>
            ) : (
              <div className="space-y-3">
                {formulas.map((f) => {
                  const input = skuInputs[f.id] ?? {
                    targetUnits: 0,
                    unitWeightGrams: 900,
                  };
                  return (
                    <div
                      key={f.id}
                      className="p-3 rounded-lg bg-stone-950 border border-stone-800 space-y-2"
                    >
                      <div className="font-medium text-stone-100">
                        {f.name_en}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-stone-400 mb-1">
                            Loaves / Units
                          </label>
                          <input
                            type="number"
                            min={0}
                            placeholder="0"
                            value={input.targetUnits === 0 ? '' : input.targetUnits}
                            onChange={(e) =>
                              updateSkuInput(
                                f.id,
                                'targetUnits',
                                Number(e.target.value)
                              )
                            }
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-stone-400 mb-1">
                            Unit Weight (g)
                          </label>
                          <input
                            type="number"
                            min={1}
                            placeholder="900"
                            value={
                              input.unitWeightGrams === 0
                                ? ''
                                : input.unitWeightGrams
                            }
                            onChange={(e) =>
                              updateSkuInput(
                                f.id,
                                'unitWeightGrams',
                                Number(e.target.value)
                              )
                            }
                            className="w-full rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-sm text-stone-100"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Column: Levain Build, Mixer Splits & Master Pull */}
          <section className="lg:col-span-7 space-y-6">
            {/* Overnight Levain Build */}
            <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-amber-400">
                  2. Overnight Levain Build (100% Hyd · 20% Seed)
                </h2>
                <span className="text-xs text-stone-400">
                  Includes +{plan.levainBuild.bufferPercent}% buffer
                </span>
              </div>

              {plan.levainBuild.requiredGrams === 0 ? (
                <p className="text-sm text-stone-400">
                  Enter unit counts for any levain-based formula to calculate your overnight build.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-stone-950 border border-stone-800">
                    <div className="text-xs text-stone-400">Total Build</div>
                    <div className="text-lg font-bold text-amber-400">
                      {formatWeight(plan.levainBuild.totalBuildGrams)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-stone-950 border border-stone-800">
                    <div className="text-xs text-stone-400">Flour</div>
                    <div className="text-lg font-semibold text-stone-100">
                      {formatWeight(plan.levainBuild.flourGrams)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-stone-950 border border-stone-800">
                    <div className="text-xs text-stone-400">Water</div>
                    <div className="text-lg font-semibold text-stone-100">
                      {formatWeight(plan.levainBuild.waterGrams)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-stone-950 border border-stone-800">
                    <div className="text-xs text-stone-400">Ripe Seed</div>
                    <div className="text-lg font-semibold text-stone-100">
                      {formatWeight(plan.levainBuild.seedGrams)}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Mixer Bowl Splits */}
            <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
              <h2 className="text-lg font-semibold text-stone-100">
                3. Mixer Batch Splits
              </h2>
              {plan.skuSummaries.length === 0 ? (
                <p className="text-sm text-stone-400">
                  Enter at least one unit count to see mixer splits.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-stone-400 border-b border-stone-800">
                      <tr>
                        <th className="py-2 pr-3">Formula</th>
                        <th className="py-2 px-3">Units</th>
                        <th className="py-2 px-3">Total Dough</th>
                        <th className="py-2 pl-3">Mixer Split</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-800">
                      {plan.skuSummaries.map((sku) => (
                        <tr key={sku.formulaId}>
                          <td className="py-2.5 pr-3 font-medium text-stone-100">
                            {sku.formulaName}
                          </td>
                          <td className="py-2.5 px-3 text-stone-300">
                            {sku.targetUnits}
                          </td>
                          <td className="py-2.5 px-3 text-stone-300">
                            {formatWeight(sku.totalDoughGrams)}
                          </td>
                          <td className="py-2.5 pl-3 text-amber-300 font-medium">
                            {sku.mixerBatches} × {formatWeight(sku.gramsPerBatch)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Master Ingredient Pull */}
            <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 space-y-3">
              <h2 className="text-lg font-semibold text-stone-100">
                4. Master Ingredient Pull
              </h2>
              {plan.masterPull.length === 0 ? (
                <p className="text-sm text-stone-400">
                  Your combined flour, water, salt, and inclusion weights will appear here.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-stone-400 border-b border-stone-800">
                      <tr>
                        <th className="py-2 pr-3">Ingredient</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 pl-3 text-right">Total Pull</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-800">
                      {plan.masterPull.map((item) => (
                        <tr key={item.ingredientId}>
                          <td className="py-2.5 pr-3 font-medium text-stone-100">
                            {item.name}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-stone-400">
                            {item.category}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono text-stone-100">
                            {formatWeight(item.totalGrams)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}