'use client';

import React, { useMemo, useState } from 'react';
import { Sparkles, Table, X } from 'lucide-react';
import { normalizeCostPerKg } from '@/lib/math/costing';
import {
  CostInputMode,
  KG_PER_50LB_BAG,
  roundTo,
} from '@/lib/math/types';

const KG_PER_LB = 0.45359237;
const KG_PER_OZ = 0.028349523125;

type DefaultBasis = 'per_kg' | 'per_lb' | 'per_50lb_bag' | 'per_25lb_bag';
type WeightUnit = 'g' | 'kg' | 'oz' | 'lb';

export interface ExistingIngredientOption {
  id: string;
  nameEn: string;
}

export interface PastedIngredientCostRow {
  tempId: string;
  pastedName: string;
  targetIngredientId: string; // existing ingredient id or '__create__'
  newIngredientName: string;
  supplierName: string;
  costInputMode: CostInputMode;
  priceInput: number;
  originalPackText: string;
}

interface IngredientCostPasteModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingIngredients: ExistingIngredientOption[];
  applying?: boolean;
  onApplyCosts: (rows: PastedIngredientCostRow[]) => Promise<void> | void;
}

const WEIGHT_UNIT_ALIASES: Record<string, WeightUnit> = {
  g: 'g',
  gr: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  ml: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  l: 'kg',
  liter: 'kg',
  liters: 'kg',
  litre: 'kg',
  litres: 'kg',
  oz: 'oz',
  ozs: 'oz',
  ounce: 'oz',
  ounces: 'oz',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  '#': 'lb',
};

const HEADER_OR_SUMMARY_PATTERN =
  /^(ingredient|ingredients|item|items|product|description|name|material|sku|supplier|vendor|pack|size|unit|price|cost|total|subtotal|tax|shipping|delivery|freight|grand\s+total)\b/i;

function makeTempId(idx: number): string {
  return `cost_row_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeWeightUnit(raw: string | undefined): WeightUnit | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase().replace(/\.$/, '');
  return WEIGHT_UNIT_ALIASES[clean] ?? null;
}

function weightToKg(amount: number, unit: WeightUnit): number {
  switch (unit) {
    case 'g':
      return amount / 1000;
    case 'oz':
      return amount * KG_PER_OZ;
    case 'lb':
      return amount * KG_PER_LB;
    case 'kg':
    default:
      return amount;
  }
}

function splitRowCells(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  }
  if (line.includes('|')) {
    return line.split('|').map((c) => c.trim());
  }
  if (line.includes(';')) {
    return line.split(';').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  }
  if (line.includes(',')) {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }

      if (ch === ',' && !inQuotes) {
        const nextThree = line.slice(i + 1, i + 4);
        const charAfterThree = line[i + 4] ?? '';
        const isThousandsComma =
          /(?:^|\s)[$€£¥]?[1-9]\d{0,2}$/.test(current) &&
          /^\d{3}$/.test(nextThree) &&
          !/\d/.test(charAfterThree);

        if (!isThousandsComma) {
          cells.push(current.trim());
          current = '';
          continue;
        }
      }

      current += ch;
    }

    cells.push(current.trim());
    if (cells.length >= 2) {
      return cells;
    }
  }

  return [line.trim()];
}

interface ParsedPackWeight {
  weightKg: number;
  isFiftyLbBag: boolean;
  label: string;
}

function parsePackWeightCell(cell: string): ParsedPackWeight | null {
  const clean = cell.trim().replace(/\b(bag|case|cs|box|tub|pail|sack|pack|pk)\b/gi, '').trim();
  if (!clean || /^[$€£¥]/.test(clean)) return null;

  // Multi-pack format: "4 x 5 lb", "6x1kg", "2/10 lb"
  const multiMatch = clean.match(
    /^(\d+(?:\.\d+)?)\s*(?:x|×|\/)\s*([\d,]+(?:\.\d+)?)\s*([a-zA-Z#]+)\.?$/i
  );
  if (multiMatch) {
    const count = parseFloat(multiMatch[1]);
    const each = parseFloat(multiMatch[2].replace(/,/g, ''));
    const unit = normalizeWeightUnit(multiMatch[3]);
    if (Number.isFinite(count) && Number.isFinite(each) && count > 0 && each > 0 && unit) {
      const total = count * each;
      const weightKg = weightToKg(total, unit);
      return {
        weightKg,
        isFiftyLbBag: unit === 'lb' && Math.abs(total - 50) < 0.01,
        label: `${count}×${each} ${unit}`,
      };
    }
  }

  // Single weight format: "50 lb", "25lb", "10 kg", "500g", "50#"
  const singleMatch = clean.match(/^([\d,]+(?:\.\d+)?|\.\d+)\s*([a-zA-Z#]+)\.?$/);
  if (singleMatch) {
    const amount = parseFloat(singleMatch[1].replace(/,/g, ''));
    const unit = normalizeWeightUnit(singleMatch[2]);
    if (Number.isFinite(amount) && amount > 0 && unit) {
      return {
        weightKg: weightToKg(amount, unit),
        isFiftyLbBag: unit === 'lb' && Math.abs(amount - 50) < 0.01,
        label: `${amount} ${unit}`,
      };
    }
  }

  return null;
}

interface ParsedPriceCell {
  price: number;
  explicitCurrency: boolean;
  inlinePack: ParsedPackWeight | null;
}

function parsePriceCell(cell: string): ParsedPriceCell | null {
  const trimmed = cell.trim();
  if (!trimmed) return null;

  // Unit-rate format: "$1.85/lb", "$28.50 / 50 lb", "3.20/kg"
  const rateMatch = trimmed.match(
    /^([$€£¥])?\s*([\d,]+(?:\.\d+)?|\.\d+)\s*(?:\/|per\s+)\s*(\d+(?:\.\d+)?)?\s*([a-zA-Z#]+)\.?(?:\s*(?:bag|case|cs))?$/i
  );
  if (rateMatch) {
    const price = parseFloat(rateMatch[2].replace(/,/g, ''));
    const qty = rateMatch[3] ? parseFloat(rateMatch[3]) : 1;
    const unit = normalizeWeightUnit(rateMatch[4]);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(qty) && qty > 0 && unit) {
      return {
        price,
        explicitCurrency: Boolean(rateMatch[1]),
        inlinePack: {
          weightKg: weightToKg(qty, unit),
          isFiftyLbBag: unit === 'lb' && Math.abs(qty - 50) < 0.01,
          label: `${qty === 1 ? '' : `${qty} `}${unit}`,
        },
      };
    }
  }

  // Plain currency or number: "$26.50", "26.50", "1,200.00"
  const plainMatch = trimmed.match(/^([$€£¥])?\s*([\d,]+(?:\.\d+)?|\.\d+)$/);
  if (plainMatch) {
    const price = parseFloat(plainMatch[2].replace(/,/g, ''));
    if (Number.isFinite(price) && price > 0) {
      return {
        price,
        explicitCurrency: Boolean(plainMatch[1]),
        inlinePack: null,
      };
    }
  }

  return null;
}

function convertToDraftPrice(
  price: number,
  pack: ParsedPackWeight | null,
  defaultBasis: DefaultBasis
): { costInputMode: CostInputMode; priceInput: number; packLabel: string } {
  if (pack) {
    if (pack.isFiftyLbBag) {
      return {
        costInputMode: 'per_50lb_bag',
        priceInput: roundTo(price, 2),
        packLabel: `$${price.toFixed(2)} / ${pack.label}`,
      };
    }
    return {
      costInputMode: 'per_kg',
      priceInput: roundTo(price / Math.max(0.0001, pack.weightKg), 4),
      packLabel: `$${price.toFixed(2)} / ${pack.label}`,
    };
  }

  switch (defaultBasis) {
    case 'per_50lb_bag':
      return {
        costInputMode: 'per_50lb_bag',
        priceInput: roundTo(price, 2),
        packLabel: `$${price.toFixed(2)} / 50 lb bag`,
      };
    case 'per_25lb_bag':
      return {
        costInputMode: 'per_kg',
        priceInput: roundTo(price / (25 * KG_PER_LB), 4),
        packLabel: `$${price.toFixed(2)} / 25 lb bag`,
      };
    case 'per_lb':
      return {
        costInputMode: 'per_kg',
        priceInput: roundTo(price / KG_PER_LB, 4),
        packLabel: `$${price.toFixed(2)} / lb`,
      };
    case 'per_kg':
    default:
      return {
        costInputMode: 'per_kg',
        priceInput: roundTo(price, 4),
        packLabel: `$${price.toFixed(2)} / kg`,
      };
  }
}

function parseCostSheetPaste(
  rawText: string,
  defaultBasis: DefaultBasis,
  existingIngredients: ExistingIngredientOption[]
): { rows: PastedIngredientCostRow[]; skippedCount: number } {
  const exactMap = new Map<string, string>();
  const normalizedMap = new Map<string, string>();
  for (const ing of existingIngredients) {
    exactMap.set(ing.nameEn.trim().toLowerCase(), ing.id);
    normalizedMap.set(normalizeNameKey(ing.nameEn), ing.id);
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: PastedIngredientCostRow[] = [];
  let skippedCount = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const cells = splitRowCells(rawLine).filter((c) => c.length > 0);
    if (cells.length === 0) continue;

    let name = '';
    let supplierName = '';
    let chosenPrice: number | null = null;
    let chosenPack: ParsedPackWeight | null = null;

    if (cells.length >= 2) {
      // Combine adjacent [number, unit] cells such as ["50", "lb"]
      const merged: string[] = [];
      for (let i = 0; i < cells.length; i++) {
        const cur = cells[i];
        const next = cells[i + 1];
        if (
          next &&
          /^[\d,]+(?:\.\d+)?$/.test(cur) &&
          normalizeWeightUnit(next) !== null
        ) {
          merged.push(`${cur} ${next}`);
          i++;
        } else {
          merged.push(cur);
        }
      }

      const textCells: string[] = [];
      const packCandidates: ParsedPackWeight[] = [];
      const priceCandidates: ParsedPriceCell[] = [];

      for (const cell of merged) {
        const asPack = parsePackWeightCell(cell);
        if (asPack) {
          packCandidates.push(asPack);
          continue;
        }
        const asPrice = parsePriceCell(cell);
        if (asPrice) {
          priceCandidates.push(asPrice);
          continue;
        }
        textCells.push(cell);
      }

      name = textCells[0] ?? '';
      if (textCells.length >= 2) {
        supplierName = textCells[textCells.length - 1];
      }

      if (priceCandidates.length > 0) {
        const explicitPrice =
          priceCandidates.find((p) => p.explicitCurrency) ??
          priceCandidates[priceCandidates.length - 1];
        chosenPrice = explicitPrice.price;
        chosenPack = explicitPrice.inlinePack ?? packCandidates[0] ?? null;
      }
    } else {
      // Single-column text line: "Bread Flour 50 lb $26.50" or "Butter $4.20/lb"
      const single = cells[0];
      const rateTrail = single.match(
        /^(.+?)\s+([$€£¥]?\s*[\d,]+(?:\.\d+)?\s*(?:\/|per\s+)\s*(?:\d+(?:\.\d+)?\s*)?[a-zA-Z#]+\.?)$/i
      );
      const packAndPriceTrail = single.match(
        /^(.+?)\s+(\d+(?:\.\d+)?\s*(?:x|×|\/)\s*[\d,]+(?:\.\d+)?\s*[a-zA-Z#]+|[\d,]+(?:\.\d+)?\s*[a-zA-Z#]+)\.?\s+([$€£¥]?\s*[\d,]+(?:\.\d+)?)$/i
      );
      const simplePriceTrail = single.match(
        /^(.+?)[\s:\-–—]+([$€£¥]?\s*[\d,]+(?:\.\d+)?)$/
      );

      if (rateTrail) {
        const parsedRate = parsePriceCell(rateTrail[2]);
        if (parsedRate) {
          name = rateTrail[1].trim();
          chosenPrice = parsedRate.price;
          chosenPack = parsedRate.inlinePack;
        }
      } else if (packAndPriceTrail) {
        const parsedPack = parsePackWeightCell(packAndPriceTrail[2]);
        const parsedPrice = parsePriceCell(packAndPriceTrail[3]);
        if (parsedPack && parsedPrice) {
          name = packAndPriceTrail[1].trim();
          chosenPack = parsedPack;
          chosenPrice = parsedPrice.price;
        }
      } else if (simplePriceTrail) {
        const parsedPrice = parsePriceCell(simplePriceTrail[2]);
        if (parsedPrice) {
          name = simplePriceTrail[1].trim();
          chosenPrice = parsedPrice.price;
        }
      }
    }

    const cleanName = name.replace(/^[-•*·\d.)\s]+/, '').trim();
    if (
      !cleanName ||
      chosenPrice === null ||
      chosenPrice <= 0 ||
      HEADER_OR_SUMMARY_PATTERN.test(cleanName)
    ) {
      skippedCount++;
      continue;
    }

    const matchedId =
      exactMap.get(cleanName.toLowerCase()) ??
      normalizedMap.get(normalizeNameKey(cleanName)) ??
      '__create__';

    const converted = convertToDraftPrice(chosenPrice, chosenPack, defaultBasis);

    rows.push({
      tempId: makeTempId(lineIdx),
      pastedName: cleanName,
      targetIngredientId: matchedId,
      newIngredientName: cleanName,
      supplierName: supplierName.trim(),
      costInputMode: converted.costInputMode,
      priceInput: converted.priceInput,
      originalPackText: converted.packLabel,
    });
  }

  return { rows, skippedCount };
}

function formatMoney(val: number, decimals = 3): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(val) ? val : 0);
}

export default function IngredientCostPasteModal({
  isOpen,
  onClose,
  existingIngredients,
  applying = false,
  onApplyCosts,
}: IngredientCostPasteModalProps) {
  const [pasteText, setPasteText] = useState('');
  const [defaultBasis, setDefaultBasis] =
    useState<DefaultBasis>('per_50lb_bag');
  const [reviewRows, setReviewRows] = useState<PastedIngredientCostRow[] | null>(
    null
  );
  const [skippedNote, setSkippedNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const livePreview = useMemo(() => {
    if (!pasteText.trim()) {
      return { rows: [] as PastedIngredientCostRow[], skippedCount: 0 };
    }
    return parseCostSheetPaste(pasteText, defaultBasis, existingIngredients);
  }, [pasteText, defaultBasis, existingIngredients]);

  if (!isOpen) return null;

  const handleParse = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (livePreview.rows.length === 0) {
      setError(
        'No ingredient prices found. Paste columns like "Bread Flour [Tab] 50 lb [Tab] $26.50" or "Butter [Tab] $4.50/lb".'
      );
      return;
    }

    setReviewRows(livePreview.rows);
    setSkippedNote(
      livePreview.skippedCount > 0
        ? `Skipped ${livePreview.skippedCount} header, blank, or non-price row${
            livePreview.skippedCount === 1 ? '' : 's'
          }.`
        : null
    );
  };

  const handleConfirm = async () => {
    if (!reviewRows || reviewRows.length === 0) return;
    setError(null);
    try {
      await onApplyCosts(reviewRows);
      setReviewRows(null);
      setPasteText('');
      setSkippedNote(null);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply pasted prices.'
      );
    }
  };

  const matchedCount = reviewRows
    ? reviewRows.filter((r) => r.targetIngredientId !== '__create__').length
    : 0;
  const createCount = reviewRows ? reviewRows.length - matchedCount : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-700 bg-stone-900 p-6 text-stone-100 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <Table className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-lg font-bold">
                Bulk Paste Ingredient Prices
              </h2>
              <p className="text-xs text-stone-400">
                Copy rows straight from Excel, Google Sheets, or distributor price lists.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {!reviewRows ? (
          <form onSubmit={handleParse} className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-full sm:w-72">
                <label className="block text-xs text-stone-400 mb-1">
                  Default Basis (when pack size isn&apos;t in the row)
                </label>
                <select
                  value={defaultBasis}
                  onChange={(e) =>
                    setDefaultBasis(e.target.value as DefaultBasis)
                  }
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="per_50lb_bag">
                    Per 50 lb bag ({KG_PER_50LB_BAG.toFixed(2)} kg)
                  </option>
                  <option value="per_25lb_bag">Per 25 lb bag (11.34 kg)</option>
                  <option value="per_lb">Per lb (converts to /kg)</option>
                  <option value="per_kg">Per kg</option>
                </select>
              </div>

              {pasteText.trim() && (
                <span className="text-xs font-semibold text-amber-300">
                  {livePreview.rows.length} price row
                  {livePreview.rows.length === 1 ? '' : 's'} detected
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs text-stone-400 mb-1">
                Paste Columns (Ingredient, Pack Size, Price, Optional Supplier)
              </label>
              <textarea
                rows={9}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`Example (copy directly from Sheets or Excel):\n\nHigh-Extraction Bread Flour\t50 lb\t$28.50\tKing Arthur\nWhole Wheat Flour\t50 lb\t$31.00\tKing Arthur\nUnsalted European Butter\t4 x 5 lb\t$96.00\tChef's Warehouse\nFine Sea Salt\t25 lb\t$19.50\tSysco\nAlmond Flour\t$6.20/lb`}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 p-3 font-mono text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-stone-500">
                Auto-converts g, kg, oz, lb, multi-packs (like &ldquo;4 x 5 lb&rdquo;), and unit rates (&ldquo;$4.50/lb&rdquo;). Matches your existing ingredients or creates new ones on the next step.
              </p>
            </div>

            <button
              type="submit"
              disabled={!pasteText.trim()}
              className="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50 transition cursor-pointer"
            >
              {livePreview.rows.length > 0
                ? `Review ${livePreview.rows.length} Parsed Prices`
                : 'Parse Price Sheet'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Ready to update <strong>{matchedCount}</strong> existing
                  ingredient{matchedCount === 1 ? '' : 's'}
                  {createCount > 0 && (
                    <>
                      {' '}
                      and create <strong>{createCount}</strong> new ingredient
                      {createCount === 1 ? '' : 's'}
                    </>
                  )}
                  .
                </span>
              </div>
              {skippedNote && (
                <span className="text-stone-300">{skippedNote}</span>
              )}
            </div>

            <div className="overflow-x-auto border border-stone-800 rounded-xl bg-stone-950">
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-900/90 uppercase text-stone-400 border-b border-stone-800">
                  <tr>
                    <th className="py-2 px-2.5">Match / Create Ingredient</th>
                    <th className="py-2 px-2">Supplier</th>
                    <th className="py-2 px-2">Basis</th>
                    <th className="py-2 px-2 w-28">Price ($)</th>
                    <th className="py-2 px-2 text-right">Norm. / kg</th>
                    <th className="py-2 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-800">
                  {reviewRows.map((row, idx) => {
                    const normalized = normalizeCostPerKg(
                      row.priceInput,
                      row.costInputMode
                    );
                    const isCreating = row.targetIngredientId === '__create__';

                    return (
                      <tr key={row.tempId}>
                        <td className="py-2 px-2.5 space-y-1 min-w-[210px]">
                          <select
                            value={row.targetIngredientId}
                            onChange={(e) => {
                              const next = [...reviewRows];
                              next[idx] = {
                                ...next[idx],
                                targetIngredientId: e.target.value,
                              };
                              setReviewRows(next);
                            }}
                            className={`w-full rounded border px-2 py-1 text-xs font-medium ${
                              isCreating
                                ? 'bg-amber-950/40 border-amber-600/60 text-amber-200'
                                : 'bg-stone-900 border-stone-700 text-stone-100'
                            }`}
                          >
                            <option value="__create__">
                              + Create new: {row.newIngredientName}
                            </option>
                            {existingIngredients.map((ing) => (
                              <option key={ing.id} value={ing.id}>
                                Match: {ing.nameEn}
                              </option>
                            ))}
                          </select>

                          {isCreating ? (
                            <input
                              type="text"
                              value={row.newIngredientName}
                              onChange={(e) => {
                                const next = [...reviewRows];
                                next[idx] = {
                                  ...next[idx],
                                  newIngredientName: e.target.value,
                                };
                                setReviewRows(next);
                              }}
                              placeholder="New ingredient name"
                              className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-[11px] text-stone-200"
                            />
                          ) : (
                            <div className="text-[11px] text-stone-500 truncate">
                              From: {row.pastedName} ({row.originalPackText})
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2">
                          <input
                            type="text"
                            placeholder="Optional"
                            value={row.supplierName}
                            onChange={(e) => {
                              const next = [...reviewRows];
                              next[idx] = {
                                ...next[idx],
                                supplierName: e.target.value,
                              };
                              setReviewRows(next);
                            }}
                            className="w-28 rounded bg-stone-900 border border-stone-700 px-2 py-1 text-xs text-stone-200"
                          />
                        </td>

                        <td className="py-2 px-2">
                          <select
                            value={row.costInputMode}
                            onChange={(e) => {
                              const mode: CostInputMode =
                                e.target.value === 'per_50lb_bag'
                                  ? 'per_50lb_bag'
                                  : 'per_kg';
                              const next = [...reviewRows];
                              next[idx] = {
                                ...next[idx],
                                costInputMode: mode,
                              };
                              setReviewRows(next);
                            }}
                            className="rounded bg-stone-900 border border-stone-700 px-2 py-1 text-xs text-stone-200"
                          >
                            <option value="per_kg">Per kg</option>
                            <option value="per_50lb_bag">Per 50 lb bag</option>
                          </select>
                        </td>

                        <td className="py-2 px-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.priceInput}
                            onChange={(e) => {
                              const next = [...reviewRows];
                              next[idx] = {
                                ...next[idx],
                                priceInput: Math.max(
                                  0,
                                  Number(e.target.value) || 0
                                ),
                              };
                              setReviewRows(next);
                            }}
                            className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-right font-mono font-bold text-amber-300"
                          />
                        </td>

                        <td className="py-2 px-2 text-right font-mono text-stone-200">
                          {formatMoney(normalized, 3)}
                        </td>

                        <td className="py-2 px-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewRows(
                                reviewRows.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-stone-500 hover:text-red-400 cursor-pointer"
                            title="Remove row"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setReviewRows(null)}
                disabled={applying}
                className="rounded-lg border border-stone-700 bg-stone-800 px-4 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-700 cursor-pointer"
              >
                Back to Paste
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={applying || reviewRows.length === 0}
                className="rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {applying
                  ? 'Applying...'
                  : `Apply ${reviewRows.length} Ingredient Price${
                      reviewRows.length === 1 ? '' : 's'
                    }`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}