import {
  CostInputMode,
  IngredientCostRecord,
  IngredientRecord,
  KG_PER_50LB_BAG,
  MotherDoughRecord,
  SkuFinancialRecord,
  SkuRecord,
  SubRecipeRecord,
  roundTo,
} from './types';
import { calculateSkuDoughRequirement, scaleMotherDough } from './bakers-math';

export interface BakeryFinancialConfig {
  dailyFixedOverhead: number;
  defaultBakerHourlyWage: number;
  payrollBurdenPct: number;
  wholesaleTierDiscountPct: number;
}

export interface SkuUnitCostBreakdown {
  skuId: string;
  skuName: string;
  rawIngredientCost: number;
  packagingCost: number;
  burdenedLaborCost: number;
  fullyLoadedUnitCost: number;
  retailPrice: number;
  effectiveWholesalePrice: number;
  retailGrossMarginPct: number;
  retailNetMarginPct: number;
  wholesaleNetMarginPct: number;
}

export interface BakeDaySkuLineInput {
  sku: SkuRecord;
  motherDough: MotherDoughRecord;
  financial: SkuFinancialRecord;
  retailUnits: number;
  wholesaleUnits: number;
}

export interface BakeDayPnLResult {
  totalUnits: number;
  retailUnits: number;
  wholesaleUnits: number;
  retailRevenue: number;
  wholesaleGrossRevenue: number;
  wholesaleDiscountAmount: number;
  wholesaleNetRevenue: number;
  totalRevenue: number;
  totalIngredientCost: number;
  totalPackagingCost: number;
  totalLaborCost: number;
  totalVariableCogs: number;
  grossContributionDollars: number;
  grossContributionMarginPct: number;
  dailyFixedOverhead: number;
  netOperatingProfit: number;
  overheadBreakEvenPct: number;
  skuBreakdowns: SkuUnitCostBreakdown[];
}

export function normalizeCostPerKg(priceInput: number, mode: CostInputMode): number {
  if (priceInput <= 0) return 0;
  return mode === 'per_50lb_bag' ? priceInput / KG_PER_50LB_BAG : priceInput;
}

export function calculateSubRecipeCostPerGram(
  subRecipe: SubRecipeRecord,
  costsByIngredientId: Record<string, IngredientCostRecord>
): number {
  if (subRecipe.yieldWeightG <= 0) return 0;
  const batchCost = subRecipe.lines.reduce((sum, line) => {
    const costRec = costsByIngredientId[line.ingredientId];
    const perG = (costRec?.costPerKg ?? 0) / 1000;
    return sum + line.weightG * perG;
  }, 0);
  return batchCost / subRecipe.yieldWeightG;
}

export function calculateSkuUnitCost(params: {
  sku: SkuRecord;
  motherDough: MotherDoughRecord;
  financial: SkuFinancialRecord;
  ingredientsById: Record<string, IngredientRecord>;
  subRecipesById: Record<string, SubRecipeRecord>;
  costsByIngredientId: Record<string, IngredientCostRecord>;
  config: BakeryFinancialConfig;
}): SkuUnitCostBreakdown {
  const {
    sku,
    motherDough,
    financial,
    ingredientsById,
    subRecipesById,
    costsByIngredientId,
    config,
  } = params;

  const singleReq = calculateSkuDoughRequirement(sku, 1);
  const scaledBase = scaleMotherDough(motherDough, ingredientsById, singleReq.baseDoughRequiredG);

  let rawIngredientCost = scaledBase.lines.reduce((sum, line) => {
    const perG = (costsByIngredientId[line.ingredientId]?.costPerKg ?? 0) / 1000;
    return sum + line.weightG * perG;
  }, 0);

  for (const add of sku.additions) {
    const addWeightG =
      add.calcMode === 'pct_of_base_dough'
        ? singleReq.baseDoughRequiredG * (add.amount / 100)
        : add.amount;

    if (add.ingredientId) {
      const perG = (costsByIngredientId[add.ingredientId]?.costPerKg ?? 0) / 1000;
      rawIngredientCost += addWeightG * perG;
    } else if (add.subRecipeId && subRecipesById[add.subRecipeId]) {
      const subPerG = calculateSubRecipeCostPerGram(
        subRecipesById[add.subRecipeId],
        costsByIngredientId
      );
      rawIngredientCost += addWeightG * subPerG;
    }
  }

  const burdenedHourlyRate =
    config.defaultBakerHourlyWage * (1 + config.payrollBurdenPct / 100);
  const batchLaborCost = burdenedHourlyRate * (financial.handsOnLaborMinsPerBatch / 60);
  const burdenedLaborCost =
    financial.laborBatchBasisUnits > 0
      ? batchLaborCost / financial.laborBatchBasisUnits
      : 0;

  const packagingCost = financial.packagingCostPerUnit;
  const fullyLoadedUnitCost = rawIngredientCost + packagingCost + burdenedLaborCost;

  const effectiveWholesalePrice =
    financial.wholesalePrice * (1 - config.wholesaleTierDiscountPct / 100);

  const safeMargin = (price: number, cost: number) =>
    price > 0 ? roundTo(((price - cost) / price) * 100, 1) : 0;

  return {
    skuId: sku.id,
    skuName: sku.nameEn,
    rawIngredientCost: roundTo(rawIngredientCost, 3),
    packagingCost: roundTo(packagingCost, 3),
    burdenedLaborCost: roundTo(burdenedLaborCost, 3),
    fullyLoadedUnitCost: roundTo(fullyLoadedUnitCost, 3),
    retailPrice: roundTo(financial.retailPrice, 2),
    effectiveWholesalePrice: roundTo(effectiveWholesalePrice, 2),
    retailGrossMarginPct: safeMargin(financial.retailPrice, rawIngredientCost),
    retailNetMarginPct: safeMargin(financial.retailPrice, fullyLoadedUnitCost),
    wholesaleNetMarginPct: safeMargin(effectiveWholesalePrice, fullyLoadedUnitCost),
  };
}

export function calculateBakeDayPnL(params: {
  items: BakeDaySkuLineInput[];
  ingredientsById: Record<string, IngredientRecord>;
  subRecipesById: Record<string, SubRecipeRecord>;
  costsByIngredientId: Record<string, IngredientCostRecord>;
  config: BakeryFinancialConfig;
}): BakeDayPnLResult {
  const { items, ingredientsById, subRecipesById, costsByIngredientId, config } = params;

  let retailUnits = 0;
  let wholesaleUnits = 0;
  let retailRevenue = 0;
  let wholesaleGrossRevenue = 0;
  let totalIngredientCost = 0;
  let totalPackagingCost = 0;
  let totalLaborCost = 0;

  const skuBreakdowns: SkuUnitCostBreakdown[] = [];

  for (const item of items) {
    const breakdown = calculateSkuUnitCost({
      sku: item.sku,
      motherDough: item.motherDough,
      financial: item.financial,
      ingredientsById,
      subRecipesById,
      costsByIngredientId,
      config,
    });
    skuBreakdowns.push(breakdown);

    const units = Math.max(0, item.retailUnits) + Math.max(0, item.wholesaleUnits);
    if (units <= 0) continue;

    retailUnits += item.retailUnits;
    wholesaleUnits += item.wholesaleUnits;
    retailRevenue += item.retailUnits * item.financial.retailPrice;
    wholesaleGrossRevenue += item.wholesaleUnits * item.financial.wholesalePrice;

    totalIngredientCost += units * breakdown.rawIngredientCost;
    totalPackagingCost += units * breakdown.packagingCost;
    totalLaborCost += units * breakdown.burdenedLaborCost;
  }

  const wholesaleDiscountAmount =
    wholesaleGrossRevenue * (config.wholesaleTierDiscountPct / 100);
  const wholesaleNetRevenue = wholesaleGrossRevenue - wholesaleDiscountAmount;
  const totalRevenue = retailRevenue + wholesaleNetRevenue;

  const totalVariableCogs = totalIngredientCost + totalPackagingCost + totalLaborCost;
  const grossContributionDollars = totalRevenue - totalVariableCogs;
  const grossContributionMarginPct =
    totalRevenue > 0 ? (grossContributionDollars / totalRevenue) * 100 : 0;

  const netOperatingProfit = grossContributionDollars - config.dailyFixedOverhead;
  const overheadBreakEvenPct =
    config.dailyFixedOverhead > 0
      ? (grossContributionDollars / config.dailyFixedOverhead) * 100
      : 100;

  return {
    totalUnits: retailUnits + wholesaleUnits,
    retailUnits,
    wholesaleUnits,
    retailRevenue: roundTo(retailRevenue, 2),
    wholesaleGrossRevenue: roundTo(wholesaleGrossRevenue, 2),
    wholesaleDiscountAmount: roundTo(wholesaleDiscountAmount, 2),
    wholesaleNetRevenue: roundTo(wholesaleNetRevenue, 2),
    totalRevenue: roundTo(totalRevenue, 2),
    totalIngredientCost: roundTo(totalIngredientCost, 2),
    totalPackagingCost: roundTo(totalPackagingCost, 2),
    totalLaborCost: roundTo(totalLaborCost, 2),
    totalVariableCogs: roundTo(totalVariableCogs, 2),
    grossContributionDollars: roundTo(grossContributionDollars, 2),
    grossContributionMarginPct: roundTo(grossContributionMarginPct, 1),
    dailyFixedOverhead: roundTo(config.dailyFixedOverhead, 2),
    netOperatingProfit: roundTo(netOperatingProfit, 2),
    overheadBreakEvenPct: roundTo(overheadBreakEvenPct, 1),
    skuBreakdowns,
  };
}