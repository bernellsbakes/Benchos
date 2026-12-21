export type TempUnit = 'F' | 'C';
export type StorageZone = 'dry_flours' | 'cold_dairy_eggs' | 'inclusions_pantry';
export type FormulaStage = 'levain' | 'base_mix' | 'tourage_butter';
export type AdditionCalcMode = 'pct_of_base_dough' | 'fixed_g_per_unit';
export type AdditionStage = 'fold_in' | 'filling' | 'topping';
export type CostInputMode = 'per_kg' | 'per_50lb_bag';

export const KG_PER_50LB_BAG = 22.6796185;
export const GRAMS_PER_OUNCE = 28.349523125;

export interface IngredientRecord {
  id: string;
  nameEn: string;
  nameEs?: string | null;
  storageZone: StorageZone;
  isFlour: boolean;
  hydrationPct: number;
  isWater?: boolean;
  isLevain?: boolean;
  bagSizeKg?: number;
  subIngredientsDeclaration?: string | null;
  allergens: string[];
}

export interface SubRecipeLineRecord {
  ingredientId: string;
  weightG: number;
}

export interface SubRecipeRecord {
  id: string;
  nameEn: string;
  nameEs?: string | null;
  prepOffsetDays: number;
  yieldWeightG: number;
  lines: SubRecipeLineRecord[];
}

export interface MotherDoughLineRecord {
  ingredientId: string;
  bakersPct: number;
  stage: FormulaStage;
  prepOffsetDays: number;
}

export interface MotherDoughRecord {
  id: string;
  nameEn: string;
  nameEs?: string | null;
  doughType: 'lean_bread' | 'laminated' | 'enriched';
  targetDdtF: number;
  usesLevain: boolean;
  levainHydrationPct: number;
  levainSeedPct: number;
  levainScrapeBufferPct: number;
  roundUpWholePatons: boolean;
  patonDoughWeightG?: number | null;
  patonButterWeightG?: number | null;
  trimScrapPct: number;
  lines: MotherDoughLineRecord[];
}

export interface SkuAdditionRecord {
  id: string;
  ingredientId?: string | null;
  subRecipeId?: string | null;
  calcMode: AdditionCalcMode;
  amount: number;
  stage: AdditionStage;
  prepOffsetDays: number;
}

export interface SkuRecord {
  id: string;
  motherDoughId: string;
  nameEn: string;
  nameEs?: string | null;
  unitRawWeightG: number;
  bakeLossPct: number;
  unitsPerPaton?: number | null;
  isScrapSink: boolean;
  ovenUnitsPerLoad: number;
  rackUnitsPerPan: number;
  additions: SkuAdditionRecord[];
}

export interface IngredientCostRecord {
  ingredientId: string;
  costPerKg: number;
  costInputMode: CostInputMode;
}

export interface SkuFinancialRecord {
  skuId: string;
  retailPrice: number;
  wholesalePrice: number;
  packagingCostPerUnit: number;
  handsOnLaborMinsPerBatch: number;
  laborBatchBasisUnits: number;
}

export function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}