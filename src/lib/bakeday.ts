export interface PlannerIngredientLine {
  ingredientId: string;
  name: string;
  category: 'flour' | 'liquid' | 'levain' | 'salt' | 'inclusion' | 'other';
  bakersPercent: number; // e.g., 100 for flour, 75 for water, 20 for levain, 2 for salt
}

export interface PlannedSku {
  formulaId: string;
  formulaName: string;
  targetUnits: number;      // e.g., 40 loaves
  unitWeightGrams: number;  // e.g., 900g per loaf
  lines: PlannerIngredientLine[];
}

export interface AggregatedIngredient {
  ingredientId: string;
  name: string;
  category: PlannerIngredientLine['category'];
  totalGrams: number;
}

export interface SkuBatchSummary {
  formulaId: string;
  formulaName: string;
  targetUnits: number;
  totalDoughGrams: number;
  mixerBatches: number;
  gramsPerBatch: number;
}

export interface LevainBuildSummary {
  requiredGrams: number;
  bufferPercent: number;
  totalBuildGrams: number;
  hydrationPercent: number;
  seedRatioPercent: number; // e.g., 20% seed (1:2.5:2.5 at 100% hydration)
  flourGrams: number;
  waterGrams: number;
  seedGrams: number;
}

export interface BakeDayPlanResult {
  totalUnits: number;
  totalDoughGrams: number;
  skuSummaries: SkuBatchSummary[];
  masterPull: AggregatedIngredient[];
  levainBuild: LevainBuildSummary;
}

export function calculateBakeDayPlan(
  skus: PlannedSku[],
  options: {
    maxMixerCapacityGrams?: number; // e.g., 40000 for a 40kg spiral mixer
    levainBufferPercent?: number;   // e.g., 10 for 10% extra so you don't scrape the tub
    levainHydrationPercent?: number; // default 100% liquid levain
    levainSeedPercent?: number;      // default 20% seed
  } = {}
): BakeDayPlanResult {
  const maxMixer = options.maxMixerCapacityGrams ?? 40000;
  const levainBuffer = options.levainBufferPercent ?? 10;
  const levainHydration = options.levainHydrationPercent ?? 100;
  const levainSeed = options.levainSeedPercent ?? 20;

  const ingredientMap = new Map<string, AggregatedIngredient>();
  const skuSummaries: SkuBatchSummary[] = [];

  let totalUnits = 0;
  let totalDoughGrams = 0;
  let totalLevainRequiredGrams = 0;

  for (const sku of skus) {
    if (sku.targetUnits <= 0 || sku.unitWeightGrams <= 0) continue;

    const skuDoughGrams = sku.targetUnits * sku.unitWeightGrams;
    const totalBakersPercent = sku.lines.reduce(
      (sum, line) => sum + line.bakersPercent,
      0
    );

    if (totalBakersPercent <= 0) continue;

    const totalFlourGrams = (skuDoughGrams / totalBakersPercent) * 100;
    const mixerBatches = Math.max(1, Math.ceil(skuDoughGrams / maxMixer));
    const gramsPerBatch = Math.round(skuDoughGrams / mixerBatches);

    totalUnits += sku.targetUnits;
    totalDoughGrams += skuDoughGrams;

    skuSummaries.push({
      formulaId: sku.formulaId,
      formulaName: sku.formulaName,
      targetUnits: sku.targetUnits,
      totalDoughGrams: Math.round(skuDoughGrams),
      mixerBatches,
      gramsPerBatch,
    });

    for (const line of sku.lines) {
      const grams = (totalFlourGrams * line.bakersPercent) / 100;

      if (line.category === 'levain') {
        totalLevainRequiredGrams += grams;
      }

      const existing = ingredientMap.get(line.ingredientId);
      if (existing) {
        existing.totalGrams += grams;
      } else {
        ingredientMap.set(line.ingredientId, {
          ingredientId: line.ingredientId,
          name: line.name,
          category: line.category,
          totalGrams: grams,
        });
      }
    }
  }

  // Sort master pull by category priority, then heaviest first
  const categoryOrder: Record<PlannerIngredientLine['category'], number> = {
    flour: 1,
    liquid: 2,
    levain: 3,
    salt: 4,
    inclusion: 5,
    other: 6,
  };

  const masterPull = Array.from(ingredientMap.values())
    .map((item) => ({ ...item, totalGrams: Math.round(item.totalGrams) }))
    .sort((a, b) => {
      if (categoryOrder[a.category] !== categoryOrder[b.category]) {
        return categoryOrder[a.category] - categoryOrder[b.category];
      }
      return b.totalGrams - a.totalGrams;
    });

  // Calculate overnight levain build (flour + water + seed = totalBuildGrams)
  const totalBuildGrams = Math.round(
    totalLevainRequiredGrams * (1 + levainBuffer / 100)
  );
  const totalParts = 100 + levainHydration + levainSeed;
  const levainFlourGrams =
    totalBuildGrams > 0 ? Math.round((totalBuildGrams * 100) / totalParts) : 0;
  const levainWaterGrams =
    totalBuildGrams > 0
      ? Math.round((totalBuildGrams * levainHydration) / totalParts)
      : 0;
  const levainSeedGrams = Math.max(
    0,
    totalBuildGrams - levainFlourGrams - levainWaterGrams
  );

  return {
    totalUnits,
    totalDoughGrams: Math.round(totalDoughGrams),
    skuSummaries,
    masterPull,
    levainBuild: {
      requiredGrams: Math.round(totalLevainRequiredGrams),
      bufferPercent: levainBuffer,
      totalBuildGrams,
      hydrationPercent: levainHydration,
      seedRatioPercent: levainSeed,
      flourGrams: levainFlourGrams,
      waterGrams: levainWaterGrams,
      seedGrams: levainSeedGrams,
    },
  };
}