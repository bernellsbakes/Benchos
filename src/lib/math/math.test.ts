import { describe, expect, it } from 'vitest';
import { calculateDdt } from './ddt';

describe('FlourBench Math Engine', () => {
  it('computes 4-factor DDT and thermodynamic ice-water split accurately', () => {
    const res = calculateDdt({
      targetDdt: 78,
      ambientTemp: 79,
      flourTemp: 74,
      levainTemp: 76,
      mixerFriction: 22,
      tapWaterTemp: 68,
      totalWaterWeightG: 10000,
      unit: 'F',
    });

    expect(res.factorCount).toBe(4);
    expect(res.requiredWaterTemp).toBe(61);
    expect(res.iceSplit.iceNeeded).toBe(true);
    expect(res.iceSplit.iceGrams + res.iceSplit.tapWaterGrams).toBeCloseTo(10000, 0);
  });
});