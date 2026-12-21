import { TempUnit, roundTo } from './types';

export interface DdtInput {
  targetDdt: number;
  ambientTemp: number;
  flourTemp: number;
  tapWaterTemp: number;
  mixerFriction: number;
  levainTemp?: number | null;
  totalWaterWeightG: number;
  unit: TempUnit;
  bowlFillPct?: number;
}

export interface IceWaterSplitResult {
  iceNeeded: boolean;
  iceGrams: number;
  tapWaterGrams: number;
  icePct: number;
  impossibleWithIceOnly: boolean;
  recommendation: string | null;
}

export interface DdtResult {
  factorCount: 3 | 4;
  unit: TempUnit;
  effectiveFriction: number;
  lowFillFrictionWarning: string | null;
  requiredWaterTemp: number;
  requiredWaterTempF: number;
  requiredWaterTempC: number;
  iceSplit: IceWaterSplitResult;
}

export function fToC(tempF: number): number {
  return ((tempF - 32) * 5) / 9;
}

export function cToF(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function calculateIceWaterSplit(
  totalWaterWeightG: number,
  requiredWaterTempC: number,
  tapWaterTempC: number
): IceWaterSplitResult {
  if (totalWaterWeightG <= 0 || requiredWaterTempC >= tapWaterTempC) {
    return {
      iceNeeded: false,
      iceGrams: 0,
      tapWaterGrams: roundTo(Math.max(0, totalWaterWeightG), 1),
      icePct: 0,
      impossibleWithIceOnly: false,
      recommendation: null,
    };
  }

  const impossibleWithIceOnly = requiredWaterTempC <= 0;
  const clampedTargetC = Math.max(0, requiredWaterTempC);
  const rawIceG =
    (totalWaterWeightG * (tapWaterTempC - clampedTargetC)) / (tapWaterTempC + 80);

  const iceGrams = Math.min(totalWaterWeightG, Math.max(0, rawIceG));
  const tapWaterGrams = Math.max(0, totalWaterWeightG - iceGrams);
  const icePct = totalWaterWeightG > 0 ? (iceGrams / totalWaterWeightG) * 100 : 0;

  let recommendation: string | null = null;
  if (impossibleWithIceOnly) {
    recommendation =
      'Required water temp is at or below freezing. Use chilled flour or pre-chill the mixer bowl in addition to ice.';
  } else if (icePct > 35) {
    recommendation =
      'High ice ratio (>35%): crush ice finely or blend with tap water first to protect spiral hooks and avoid uneven hydration.';
  }

  return {
    iceNeeded: iceGrams > 0.5,
    iceGrams: roundTo(iceGrams, 1),
    tapWaterGrams: roundTo(tapWaterGrams, 1),
    icePct: roundTo(icePct, 1),
    impossibleWithIceOnly,
    recommendation,
  };
}

export function calculateDdt(input: DdtInput): DdtResult {
  const hasLevain = input.levainTemp !== null && input.levainTemp !== undefined;
  const factorCount: 3 | 4 = hasLevain ? 4 : 3;

  let effectiveFriction = input.mixerFriction;
  let lowFillFrictionWarning: string | null = null;
  if (input.bowlFillPct !== undefined && input.bowlFillPct > 0 && input.bowlFillPct < 40) {
    const reductionDelta = input.unit === 'F' ? 4 : 2.2;
    effectiveFriction = Math.max(0, roundTo(input.mixerFriction - reductionDelta, 1));
    lowFillFrictionWarning = `Low bowl fill (${roundTo(input.bowlFillPct, 0)}%): spiral friction reduced by ${reductionDelta}°${input.unit} to prevent under-temp dough.`;
  }

  const baseTempSum =
    input.ambientTemp +
    input.flourTemp +
    effectiveFriction +
    (hasLevain ? (input.levainTemp as number) : 0);

  const requiredWaterTemp = roundTo(factorCount * input.targetDdt - baseTempSum, 1);
  const requiredWaterTempF =
    input.unit === 'F' ? requiredWaterTemp : roundTo(cToF(requiredWaterTemp), 1);
  const requiredWaterTempC =
    input.unit === 'C' ? requiredWaterTemp : roundTo(fToC(requiredWaterTemp), 1);
  const tapWaterTempC =
    input.unit === 'C' ? input.tapWaterTemp : fToC(input.tapWaterTemp);

  const iceSplit = calculateIceWaterSplit(
    input.totalWaterWeightG,
    requiredWaterTempC,
    tapWaterTempC
  );

  return {
    factorCount,
    unit: input.unit,
    effectiveFriction,
    lowFillFrictionWarning,
    requiredWaterTemp,
    requiredWaterTempF,
    requiredWaterTempC,
    iceSplit,
  };
}