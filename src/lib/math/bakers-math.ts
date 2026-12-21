import {
  IngredientRecord,
  MotherDoughLineRecord,
  MotherDoughRecord,
  SkuRecord,
  roundTo,
} from './types';

export interface ScaledLineResult {
  ingredientId: string;
  nameEn: string;
  nameEs?: string | null;
  bakersPct: number;
  weightG: number;
  stage: MotherDoughLineRecord['stage'];
  prepOffsetDays: number;
  isFlour: boolean;
}

export interface LevainBuildResult {
  requiredLevainG: number;
  buildTotalWithBufferG: number;
  scrapeBufferPct: number;
  seedG: number;
  flourG: number;
  waterG: number;
  levainHydrationPct: number;
}

export interface ScaledMotherDoughResult {
  targetBaseDoughG: number;
  totalFlourWeightG: number;
  totalFormulaPct: number;
  trueHydrationPct: number;
  lines: ScaledLineResult[];
  levainBuild: LevainBuildResult | null;
}

export interface SkuDoughRequirement {
  skuId: string;
  totalUnits: number;
  totalRawFinishedG: number;
  baseDoughRequiredG: number;
  foldInWeightG: number;
  fixedAdditionWeightG: number;
}

export function normalizeFlourPercentages(
  lines: MotherDoughLineRecord[],
  ingredientsById: Record<string, IngredientRecord>
): MotherDoughLineRecord[] {
  const flourSum = lines.reduce((sum, line) => {
    const ing = ingredientsById[line.ingredientId];
    return ing?.isFlour && line.stage === 'base_mix' ? sum + line.bakersPct : sum;
  }, 0);

  if (flourSum <= 0) return lines;

  return lines.map((line) => {
    const ing = ingredientsById[line.ingredientId];
    if (!ing?.isFlour || line.stage !== 'base_mix') return line;
    return {
      ...line,
      bakersPct: roundTo((line.bakersPct / flourSum) * 100, 2),
    };
  });
}

export function calculateTrueHydrationPct(
  lines: MotherDoughLineRecord[],
  ingredientsById: Record<string, IngredientRecord>,
  levainHydrationPct = 100
): number {
  let totalFlourPct = 0;
  let totalLiquidPct = 0;

  for (const line of lines) {
    if (line.stage === 'tourage_butter') continue;
    const ing = ingredientsById[line.ingredientId];
    if (!ing) continue;

    if (ing.isLevain || line.stage === 'levain') {
      const hydRatio = levainHydrationPct / 100;
      const levainFlour = line.bakersPct / (1 + hydRatio);
      const levainWater = line.bakersPct - levainFlour;
      totalFlourPct += levainFlour;
      totalLiquidPct += levainWater;
    } else if (ing.isFlour) {
      totalFlourPct += line.bakersPct;
    } else if (ing.hydrationPct > 0) {
      totalLiquidPct += line.bakersPct * (ing.hydrationPct / 100);
    }
  }

  if (totalFlourPct <= 0) return 0;
  return roundTo((totalLiquidPct / totalFlourPct) * 100, 1);
}

export function calculateSkuDoughRequirement(
  sku: SkuRecord,
  totalUnits: number
): SkuDoughRequirement {
  if (totalUnits <= 0) {
    return {
      skuId: sku.id,
      totalUnits: 0,
      totalRawFinishedG: 0,
      baseDoughRequiredG: 0,
      foldInWeightG: 0,
      fixedAdditionWeightG: 0,
    };
  }

  const totalRawFinishedG = sku.unitRawWeightG * totalUnits;

  const fixedPerUnitG = sku.additions
    .filter((a) => a.calcMode === 'fixed_g_per_unit')
    .reduce((sum, a) => sum + a.amount, 0);

  const pctOfBaseSum = sku.additions
    .filter((a) => a.calcMode === 'pct_of_base_dough')
    .reduce((sum, a) => sum + a.amount, 0);

  const fixedAdditionWeightG = fixedPerUnitG * totalUnits;
  const doughPlusPctInclusionsG = Math.max(0, totalRawFinishedG - fixedAdditionWeightG);
  const baseDoughRequiredG = doughPlusPctInclusionsG / (1 + pctOfBaseSum / 100);
  const foldInWeightG = doughPlusPctInclusionsG - baseDoughRequiredG;

  return {
    skuId: sku.id,
    totalUnits,
    totalRawFinishedG: roundTo(totalRawFinishedG, 1),
    baseDoughRequiredG: roundTo(baseDoughRequiredG, 1),
    foldInWeightG: roundTo(foldInWeightG, 1),
    fixedAdditionWeightG: roundTo(fixedAdditionWeightG, 1),
  };
}

export function scaleMotherDough(
  dough: MotherDoughRecord,
  ingredientsById: Record<string, IngredientRecord>,
  targetBaseDoughG: number
): ScaledMotherDoughResult {
  const baseFormulaPct = dough.lines
    .filter((l) => l.stage !== 'tourage_butter')
    .reduce((sum, l) => sum + l.bakersPct, 0);

  const totalFlourWeightG = baseFormulaPct > 0 ? (targetBaseDoughG / baseFormulaPct) * 100 : 0;

  let totalLevainRequiredG = 0;

  const lines: ScaledLineResult[] = dough.lines.map((line) => {
    const ing = ingredientsById[line.ingredientId];
    const weightG = roundTo(totalFlourWeightG * (line.bakersPct / 100), 1);

    if (ing?.isLevain || line.stage === 'levain') {
      totalLevainRequiredG += weightG;
    }

    return {
      ingredientId: line.ingredientId,
      nameEn: ing?.nameEn ?? 'Unknown Ingredient',
      nameEs: ing?.nameEs,
      bakersPct: line.bakersPct,
      weightG,
      stage: line.stage,
      prepOffsetDays: line.prepOffsetDays,
      isFlour: Boolean(ing?.isFlour),
    };
  });

  const trueHydrationPct = calculateTrueHydrationPct(
    dough.lines,
    ingredientsById,
    dough.levainHydrationPct
  );

  let levainBuild: LevainBuildResult | null = null;
  if (dough.usesLevain && totalLevainRequiredG > 0) {
    const bufferMult = 1 + dough.levainScrapeBufferPct / 100;
    const buildTotalWithBufferG = totalLevainRequiredG * bufferMult;

    const totalLevainRatio = dough.levainSeedPct + 100 + dough.levainHydrationPct;
    const freshFlourG = (buildTotalWithBufferG * 100) / totalLevainRatio;
    const freshWaterG = (buildTotalWithBufferG * dough.levainHydrationPct) / totalLevainRatio;
    const seedG = (buildTotalWithBufferG * dough.levainSeedPct) / totalLevainRatio;

    levainBuild = {
      requiredLevainG: roundTo(totalLevainRequiredG, 1),
      buildTotalWithBufferG: roundTo(buildTotalWithBufferG, 1),
      scrapeBufferPct: dough.levainScrapeBufferPct,
      seedG: roundTo(seedG, 1),
      flourG: roundTo(freshFlourG, 1),
      waterG: roundTo(freshWaterG, 1),
      levainHydrationPct: dough.levainHydrationPct,
    };
  }

  return {
    targetBaseDoughG: roundTo(targetBaseDoughG, 1),
    totalFlourWeightG: roundTo(totalFlourWeightG, 1),
    totalFormulaPct: roundTo(baseFormulaPct, 2),
    trueHydrationPct,
    lines,
    levainBuild,
  };
}