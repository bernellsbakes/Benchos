import { SkuRecord, roundTo } from './types';

export interface MixerProfile {
  name: string;
  maxBowlCapacityKg: number;
  minFillWarningPct: number;
}

export interface OvenProfile {
  name: string;
  deckCount: number;
  bakeCycleMins: number;
  pansPerRack: number;
}

export interface BranchBatchInput {
  sku: SkuRecord;
  totalUnits: number;
  baseDoughG: number;
  foldInWeightG: number;
}

export interface PlannedBowl {
  bowlIndex: number;
  label: string;
  branchSkuId: string | null;
  baseDoughKg: number;
  foldInKg: number;
  totalBowlKg: number;
  fillPct: number;
  isLowFill: boolean;
  recommendedMixOffsetMins: number;
}

export interface OvenAndRackPlan {
  totalUnits: number;
  totalOvenLoads: number;
  totalPans: number;
  totalSpeedRacks: number;
  estimatedTotalBakeMins: number;
  recommendedMixStaggerMins: number;
}

export interface PatonScrapPlan {
  wholePatonsNeeded: number;
  totalPatonDoughG: number;
  totalPatonButterG: number;
  totalLaminatedBlockG: number;
  estimatedTrimScrapG: number;
  bonusScrapSinkUnits: number;
}

export function planMixerBowls(
  branches: BranchBatchInput[],
  mixer: MixerProfile,
  mode: 'consolidated' | 'grouped_by_branch',
  staggerMinsPerBowl = 0
): PlannedBowl[] {
  const maxG = Math.max(1000, mixer.maxBowlCapacityKg * 1000);
  const activeBranches = branches.filter((b) => b.totalUnits > 0 && b.baseDoughG > 0);
  if (activeBranches.length === 0) return [];

  const bowls: PlannedBowl[] = [];

  if (mode === 'consolidated') {
    const totalBaseG = activeBranches.reduce((sum, b) => sum + b.baseDoughG, 0);
    const bowlCount = Math.max(1, Math.ceil(totalBaseG / maxG));
    const perBowlG = totalBaseG / bowlCount;
    const fillPct = (perBowlG / maxG) * 100;

    for (let i = 0; i < bowlCount; i++) {
      bowls.push({
        bowlIndex: i + 1,
        label: `Bowl ${i + 1} (Consolidated Base)`,
        branchSkuId: null,
        baseDoughKg: roundTo(perBowlG / 1000, 2),
        foldInKg: 0,
        totalBowlKg: roundTo(perBowlG / 1000, 2),
        fillPct: roundTo(fillPct, 1),
        isLowFill: fillPct < mixer.minFillWarningPct,
        recommendedMixOffsetMins: i * staggerMinsPerBowl,
      });
    }
    return bowls;
  }

  let globalIndex = 1;
  for (const branch of activeBranches) {
    const combinedG = branch.baseDoughG + branch.foldInWeightG;
    const branchBowls = Math.max(1, Math.ceil(combinedG / maxG));
    const perBowlBaseG = branch.baseDoughG / branchBowls;
    const perBowlFoldG = branch.foldInWeightG / branchBowls;
    const perBowlTotalG = combinedG / branchBowls;
    const fillPct = (perBowlTotalG / maxG) * 100;

    for (let i = 0; i < branchBowls; i++) {
      bowls.push({
        bowlIndex: globalIndex,
        label:
          branchBowls > 1
            ? `Bowl ${globalIndex} — ${branch.sku.nameEn} (${i + 1}/${branchBowls})`
            : `Bowl ${globalIndex} — ${branch.sku.nameEn}`,
        branchSkuId: branch.sku.id,
        baseDoughKg: roundTo(perBowlBaseG / 1000, 2),
        foldInKg: roundTo(perBowlFoldG / 1000, 2),
        totalBowlKg: roundTo(perBowlTotalG / 1000, 2),
        fillPct: roundTo(fillPct, 1),
        isLowFill: fillPct < mixer.minFillWarningPct,
        recommendedMixOffsetMins: (globalIndex - 1) * staggerMinsPerBowl,
      });
      globalIndex++;
    }
  }

  return bowls;
}

export function planOvensAndRacks(
  branches: BranchBatchInput[],
  oven: OvenProfile,
  bowlCount: number
): OvenAndRackPlan {
  let totalUnits = 0;
  let totalOvenLoadsRaw = 0;
  let totalPans = 0;

  for (const branch of branches) {
    if (branch.totalUnits <= 0) continue;
    totalUnits += branch.totalUnits;
    const unitsPerLoad = Math.max(1, branch.sku.ovenUnitsPerLoad);
    const unitsPerPan = Math.max(1, branch.sku.rackUnitsPerPan);
    totalOvenLoadsRaw += branch.totalUnits / unitsPerLoad;
    totalPans += Math.ceil(branch.totalUnits / unitsPerPan);
  }

  const totalOvenLoads = Math.ceil(totalOvenLoadsRaw);
  const totalSpeedRacks = Math.ceil(totalPans / Math.max(1, oven.pansPerRack));
  const estimatedTotalBakeMins = totalOvenLoads * oven.bakeCycleMins;

  const loadsPerBowl = bowlCount > 0 ? totalOvenLoads / bowlCount : 1;
  const recommendedMixStaggerMins =
    bowlCount > 1 && totalOvenLoads > 1
      ? Math.round(loadsPerBowl * oven.bakeCycleMins)
      : 0;

  return {
    totalUnits,
    totalOvenLoads,
    totalPans,
    totalSpeedRacks,
    estimatedTotalBakeMins,
    recommendedMixStaggerMins,
  };
}

export function calculatePatonsAndScrap(params: {
  totalPastriesNeeded: number;
  unitsPerPaton: number;
  patonDoughWeightG: number;
  patonButterWeightG: number;
  trimScrapPct: number;
  scrapSinkUnitWeightG: number;
}): PatonScrapPlan {
  if (params.totalPastriesNeeded <= 0 || params.unitsPerPaton <= 0) {
    return {
      wholePatonsNeeded: 0,
      totalPatonDoughG: 0,
      totalPatonButterG: 0,
      totalLaminatedBlockG: 0,
      estimatedTrimScrapG: 0,
      bonusScrapSinkUnits: 0,
    };
  }

  const wholePatonsNeeded = Math.ceil(params.totalPastriesNeeded / params.unitsPerPaton);
  const totalPatonDoughG = wholePatonsNeeded * params.patonDoughWeightG;
  const totalPatonButterG = wholePatonsNeeded * params.patonButterWeightG;
  const totalLaminatedBlockG = totalPatonDoughG + totalPatonButterG;
  const estimatedTrimScrapG = totalLaminatedBlockG * (params.trimScrapPct / 100);
  const bonusScrapSinkUnits =
    params.scrapSinkUnitWeightG > 0
      ? Math.floor(estimatedTrimScrapG / params.scrapSinkUnitWeightG)
      : 0;

  return {
    wholePatonsNeeded,
    totalPatonDoughG: roundTo(totalPatonDoughG, 1),
    totalPatonButterG: roundTo(totalPatonButterG, 1),
    totalLaminatedBlockG: roundTo(totalLaminatedBlockG, 1),
    estimatedTrimScrapG: roundTo(estimatedTrimScrapG, 1),
    bonusScrapSinkUnits,
  };
}