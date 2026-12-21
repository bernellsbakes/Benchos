import {
  GRAMS_PER_OUNCE,
  IngredientRecord,
  MotherDoughRecord,
  SkuRecord,
  SubRecipeRecord,
  roundTo,
} from './types';
import { calculateSkuDoughRequirement, scaleMotherDough } from './bakers-math';

export interface LabelLineItem {
  key: string;
  displayName: string;
  subIngredientsText: string | null;
  weightG: number;
  allergens: string[];
  isSubRecipe: boolean;
}

export interface FdaLabelOutput {
  skuName: string;
  rawUnitWeightG: number;
  bakeLossPct: number;
  netWeightG: number;
  netWeightOz: number;
  netWeightStatement: string;
  ingredientsStatement: string;
  sortedLines: LabelLineItem[];
  allergens: string[];
  containsStatement: string | null;
  businessFooter: string;
  cottageDisclaimer: string | null;
  plainTextThermalBlock: string;
}

export interface LabelBakeryMeta {
  bakeryName: string;
  businessAddress: string;
  showCottageDisclaimer: boolean;
  cottageFoodDisclaimer?: string;
}

function sanitizeFdaAllergens(rawAllergens: string[]): string[] {
  const cleaned = new Set<string>();
  for (const item of rawAllergens) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (/^coconut$/i.test(trimmed) || /^tree nuts?\s*\(coconut\)$/i.test(trimmed)) {
      continue;
    }
    cleaned.add(trimmed);
  }
  return Array.from(cleaned).sort((a, b) => a.localeCompare(b));
}

export function generateFdaLabelForSku(params: {
  sku: SkuRecord;
  motherDough: MotherDoughRecord;
  ingredientsById: Record<string, IngredientRecord>;
  subRecipesById: Record<string, SubRecipeRecord>;
  bakeryMeta: LabelBakeryMeta;
  adjustWaterForBakeLoss?: boolean;
}): FdaLabelOutput {
  const {
    sku,
    motherDough,
    ingredientsById,
    subRecipesById,
    bakeryMeta,
    adjustWaterForBakeLoss = true,
  } = params;

  const singleReq = calculateSkuDoughRequirement(sku, 1);
  const scaledBase = scaleMotherDough(motherDough, ingredientsById, singleReq.baseDoughRequiredG);

  const lineMap = new Map<string, LabelLineItem>();
  const allAllergens: string[] = [];

  const upsertIngredient = (ingredientId: string, addWeightG: number) => {
    if (addWeightG <= 0) return;
    const ing = ingredientsById[ingredientId];
    if (!ing) return;

    allAllergens.push(...ing.allergens);
    const existing = lineMap.get(ingredientId);
    if (existing) {
      existing.weightG += addWeightG;
    } else {
      lineMap.set(ingredientId, {
        key: ingredientId,
        displayName: ing.nameEn,
        subIngredientsText: ing.subIngredientsDeclaration?.trim() || null,
        weightG: addWeightG,
        allergens: sanitizeFdaAllergens(ing.allergens),
        isSubRecipe: false,
      });
    }
  };

  for (const line of scaledBase.lines) {
    const ing = ingredientsById[line.ingredientId];
    if (!ing) continue;
    upsertIngredient(line.ingredientId, line.weightG);
  }

  for (const add of sku.additions) {
    const addWeightG =
      add.calcMode === 'pct_of_base_dough'
        ? singleReq.baseDoughRequiredG * (add.amount / 100)
        : add.amount;

    if (addWeightG <= 0) continue;

    if (add.ingredientId) {
      upsertIngredient(add.ingredientId, addWeightG);
    } else if (add.subRecipeId) {
      const sub = subRecipesById[add.subRecipeId];
      if (!sub || sub.yieldWeightG <= 0) continue;

      const subScale = addWeightG / sub.yieldWeightG;
      const subChildren = sub.lines
        .map((sl) => {
          const childIng = ingredientsById[sl.ingredientId];
          if (childIng) allAllergens.push(...childIng.allergens);
          return {
            name: childIng?.nameEn ?? 'Unknown',
            subText: childIng?.subIngredientsDeclaration?.trim() || null,
            weightG: sl.weightG * subScale,
            allergens: childIng?.allergens ?? [],
          };
        })
        .sort((a, b) => b.weightG - a.weightG);

      const subDeclaration = subChildren
        .map((c) => (c.subText ? `${c.name} [${c.subText}]` : c.name))
        .join(', ');

      const subAllergens = sanitizeFdaAllergens(subChildren.flatMap((c) => c.allergens));

      lineMap.set(`sub:${sub.id}`, {
        key: `sub:${sub.id}`,
        displayName: sub.nameEn,
        subIngredientsText: subDeclaration,
        weightG: addWeightG,
        allergens: subAllergens,
        isSubRecipe: true,
      });
    }
  }

  const bakeLossG = sku.unitRawWeightG * (sku.bakeLossPct / 100);
  const netWeightG = Math.max(0, sku.unitRawWeightG - bakeLossG);
  const netWeightOz = netWeightG / GRAMS_PER_OUNCE;

  if (adjustWaterForBakeLoss && bakeLossG > 0) {
    for (const [key, item] of lineMap.entries()) {
      const ing = ingredientsById[key];
      if (ing?.isWater) {
        item.weightG = Math.max(0, item.weightG - bakeLossG);
        if (item.weightG <= 0.1) lineMap.delete(key);
        break;
      }
    }
  }

  const sortedLines = Array.from(lineMap.values())
    .map((item) => ({ ...item, weightG: roundTo(item.weightG, 1) }))
    .sort((a, b) => b.weightG - a.weightG);

  const ingredientsBody = sortedLines
    .map((item) =>
      item.subIngredientsText
        ? `${item.displayName} (${item.subIngredientsText})`
        : item.displayName
    )
    .join(', ');

  const allergens = sanitizeFdaAllergens(allAllergens);
  const ingredientsStatement = `INGREDIENTS: ${ingredientsBody}.`;
  const containsStatement =
    allergens.length > 0 ? `CONTAINS: ${allergens.join(', ')}.` : null;
  const netWeightStatement = `NET WT. ${roundTo(netWeightOz, 1)} OZ (${Math.round(netWeightG)}g)`;

  const businessFooter = bakeryMeta.businessAddress.trim()
    ? `${bakeryMeta.bakeryName} • ${bakeryMeta.businessAddress.trim()}`
    : bakeryMeta.bakeryName;

  const cottageDisclaimer =
    bakeryMeta.showCottageDisclaimer && bakeryMeta.cottageFoodDisclaimer?.trim()
      ? bakeryMeta.cottageFoodDisclaimer.trim()
      : null;

  const plainTextThermalBlock = [
    sku.nameEn.toUpperCase(),
    netWeightStatement,
    '',
    ingredientsStatement,
    containsStatement,
    '',
    businessFooter,
    cottageDisclaimer,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  return {
    skuName: sku.nameEn,
    rawUnitWeightG: roundTo(sku.unitRawWeightG, 1),
    bakeLossPct: sku.bakeLossPct,
    netWeightG: roundTo(netWeightG, 1),
    netWeightOz: roundTo(netWeightOz, 1),
    netWeightStatement,
    ingredientsStatement,
    sortedLines,
    allergens,
    containsStatement,
    businessFooter,
    cottageDisclaimer,
    plainTextThermalBlock,
  };
}