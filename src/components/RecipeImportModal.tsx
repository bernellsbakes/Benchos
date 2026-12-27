'use client';

import React, { useMemo, useState } from 'react';
import {
  Camera,
  Link2,
  Loader2,
  Sparkles,
  Table,
  Upload,
  X,
} from 'lucide-react';

export type ImportedRole = 'flour' | 'water' | 'levain' | 'inclusion';

export interface ImportedIngredientDraft {
  name: string;
  originalText: string;
  weightG: number;
  role: ImportedRole;
}

export interface ImportedRecipePayload {
  name: string;
  notes: string;
  ingredients: ImportedIngredientDraft[];
}

interface RecipeImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'formula' | 'sub_recipe';
  onConfirmImport: (payload: ImportedRecipePayload) => void;
}

type ImportTab = 'spreadsheet' | 'photo' | 'url';
type PasteUnit = 'g' | 'kg' | 'oz' | 'lb' | '%';

const UNIT_ALIASES: Record<string, PasteUnit> = {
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
  '%': '%',
  pct: '%',
  percent: '%',
};

const HEADER_OR_SUMMARY_PATTERN =
  /^(ingredient|ingredients|item|items|name|component|material|weight|weights|amount|qty|quantity|unit|units|baker'?s?\s*%|total|subtotal|total\s+dough|total\s+flour|total\s+weight|batch\s+weight|yield|final\s+yield|hydration|true\s+hydration|sum)\b/i;

function roundToOne(val: number): number {
  return Math.round(val * 10) / 10;
}

function normalizeUnitToken(token: string | undefined): PasteUnit | null {
  if (!token) return null;
  const clean = token.trim().toLowerCase().replace(/\.$/, '');
  return UNIT_ALIASES[clean] ?? null;
}

function convertToGrams(
  amount: number,
  unit: PasteUnit,
  baseFlourG: number
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  switch (unit) {
    case 'kg':
      return roundToOne(amount * 1000);
    case 'oz':
      return roundToOne(amount * 28.3495);
    case 'lb':
      return roundToOne(amount * 453.592);
    case '%':
      return roundToOne((amount / 100) * Math.max(1, baseFlourG));
    case 'g':
    default:
      return roundToOne(amount);
  }
}

function inferIngredientRole(name: string): ImportedRole {
  const lower = name.toLowerCase();
  if (
    /\b(levain|starter|poolish|biga|preferment|pre-ferment|sourdough\s+culture|pate\s+fermentee|sponge)\b/i.test(
      lower
    )
  ) {
    return 'levain';
  }
  if (
    /\b(flour|wheat|rye|spelt|semolina|einkorn|kamut|khorasan|durum|buckwheat|sir\s+galahad|sir\s+lancelot|special\s+patent|t55|t65|t85|tipo\s+00)\b/i.test(
      lower
    ) &&
    !/\b(almond|coconut|hazelnut|pistachio|walnut|pecan|cashew)\b/i.test(lower)
  ) {
    return 'flour';
  }
  if (/\b(water|ice|h2o)\b/i.test(lower)) {
    return 'water';
  }
  return 'inclusion';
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
          /(?:^|\s)[1-9]\d{0,2}$/.test(current) &&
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

interface ParsedAmountCell {
  value: number;
  unit: PasteUnit | null;
}

function parseAmountCell(cell: string): ParsedAmountCell | null {
  const trimmed = cell.trim();
  if (!trimmed) return null;
  // Ignore currency columns (e.g. "$1.45" from costing spreadsheets)
  if (/^[$€£¥]/.test(trimmed)) return null;

  const match = trimmed.match(
    /^([\d,]+(?:\.\d+)?|\.\d+)\s*([a-zA-Z%]+)?\.?$/
  );
  if (!match) return null;

  const num = parseFloat(match[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;

  const unit = match[2] ? normalizeUnitToken(match[2]) : null;
  if (match[2] && !unit) return null;

  return { value: num, unit };
}

function parseSpreadsheetPaste(
  rawText: string,
  defaultUnit: PasteUnit,
  baseFlourG: number,
  mode: 'formula' | 'sub_recipe'
): {
  ingredients: ImportedIngredientDraft[];
  skippedCount: number;
  usedPercentageConversion: boolean;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const ingredients: ImportedIngredientDraft[] = [];
  let skippedCount = 0;
  let usedPercentageConversion = false;

  for (const rawLine of lines) {
    const cells = splitRowCells(rawLine).filter((c) => c.length > 0);
    if (cells.length === 0) continue;

    let name = '';
    let chosenAmount: number | null = null;
    let chosenUnit: PasteUnit | null = null;

    if (cells.length >= 2) {
      // Combine adjacent [number, unit] cells such as ["1.5", "kg"]
      const mergedCells: string[] = [];
      for (let i = 0; i < cells.length; i++) {
        const cur = cells[i];
        const next = cells[i + 1];
        if (
          next &&
          /^[\d,]+(?:\.\d+)?$/.test(cur) &&
          normalizeUnitToken(next) !== null
        ) {
          mergedCells.push(`${cur} ${next}`);
          i++;
        } else {
          mergedCells.push(cur);
        }
      }

      const textCandidates: string[] = [];
      const amountCandidates: ParsedAmountCell[] = [];

      for (const cell of mergedCells) {
        if (/^[$€£¥]/.test(cell)) continue;
        const amt = parseAmountCell(cell);
        if (amt) {
          amountCandidates.push(amt);
        } else if (!normalizeUnitToken(cell)) {
          textCandidates.push(cell);
        }
      }

      name = textCandidates[0] ?? '';

      if (amountCandidates.length > 0) {
        // Prefer an explicit weight unit over %, then match default unit, then fall back
        const explicitWeight = amountCandidates.find(
          (a) => a.unit !== null && a.unit !== '%'
        );
        const explicitPct = amountCandidates.find((a) => a.unit === '%');
        const bareNumbers = amountCandidates.filter((a) => a.unit === null);

        const picked =
          explicitWeight ??
          (defaultUnit !== '%' && bareNumbers.length > 0
            ? bareNumbers[bareNumbers.length - 1]
            : undefined) ??
          explicitPct ??
          amountCandidates[amountCandidates.length - 1];

        chosenAmount = picked.value;
        chosenUnit = picked.unit ?? defaultUnit;
      }
    } else {
      // Single-column text line: "Bread Flour 1,000g" or "1000g Bread Flour"
      const single = cells[0];
      const trailingMatch = single.match(
        /^(.+?)[\s:\-–—]+([\d,]+(?:\.\d+)?|\.\d+)\s*([a-zA-Z%]+)?\.?$/
      );
      const leadingMatch = single.match(
        /^([\d,]+(?:\.\d+)?|\.\d+)\s*([a-zA-Z%]+)\.?\s+(?:of\s+)?(.+)$/i
      );

      if (leadingMatch && normalizeUnitToken(leadingMatch[2])) {
        const num = parseFloat(leadingMatch[1].replace(/,/g, ''));
        if (Number.isFinite(num) && num > 0) {
          chosenAmount = num;
          chosenUnit = normalizeUnitToken(leadingMatch[2]) ?? defaultUnit;
          name = leadingMatch[3].trim();
        }
      } else if (trailingMatch) {
        const num = parseFloat(trailingMatch[2].replace(/,/g, ''));
        const maybeUnit = trailingMatch[3]
          ? normalizeUnitToken(trailingMatch[3])
          : null;
        if (Number.isFinite(num) && num > 0 && (!trailingMatch[3] || maybeUnit)) {
          name = trailingMatch[1].trim();
          chosenAmount = num;
          chosenUnit = maybeUnit ?? defaultUnit;
        }
      }
    }

    const cleanName = name.replace(/^[-•*·\d.)\s]+/, '').trim();
    if (
      !cleanName ||
      chosenAmount === null ||
      chosenUnit === null ||
      HEADER_OR_SUMMARY_PATTERN.test(cleanName)
    ) {
      skippedCount++;
      continue;
    }

    if (chosenUnit === '%') {
      usedPercentageConversion = true;
    }

    const weightG = convertToGrams(chosenAmount, chosenUnit, baseFlourG);
    if (weightG <= 0) {
      skippedCount++;
      continue;
    }

    ingredients.push({
      name: cleanName,
      originalText: `${chosenAmount}${chosenUnit === '%' ? '%' : ` ${chosenUnit}`}`,
      weightG,
      role: mode === 'formula' ? inferIngredientRole(cleanName) : 'inclusion',
    });
  }

  return { ingredients, skippedCount, usedPercentageConversion };
}

export default function RecipeImportModal({
  isOpen,
  onClose,
  mode,
  onConfirmImport,
}: RecipeImportModalProps) {
  const [tab, setTab] = useState<ImportTab>('spreadsheet');
  const [url, setUrl] = useState('');

  // Spreadsheet bulk paste state
  const [pasteName, setPasteName] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [defaultUnit, setDefaultUnit] = useState<PasteUnit>('g');
  const [baseFlourG, setBaseFlourG] = useState<number>(1000);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ImportedRecipePayload | null>(null);

  const livePreview = useMemo(() => {
    if (!pasteText.trim()) {
      return {
        ingredients: [] as ImportedIngredientDraft[],
        skippedCount: 0,
        usedPercentageConversion: false,
      };
    }
    return parseSpreadsheetPaste(pasteText, defaultUnit, baseFlourG, mode);
  }, [pasteText, defaultUnit, baseFlourG, mode]);

  if (!isOpen) return null;

  const handleSpreadsheetParse = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (livePreview.ingredients.length === 0) {
      setError(
        'Could not find any ingredient rows with weights. Paste two columns like "Bread Flour [Tab] 1000g" or lines like "Water 750g".'
      );
      return;
    }

    const noteParts: string[] = [
      `Parsed ${livePreview.ingredients.length} ingredient${
        livePreview.ingredients.length === 1 ? '' : 's'
      } directly from pasted rows.`,
    ];
    if (livePreview.usedPercentageConversion) {
      noteParts.push(
        `Baker’s % values were converted using ${baseFlourG.toLocaleString()}g total flour.`
      );
    }
    if (livePreview.skippedCount > 0) {
      noteParts.push(
        `Skipped ${livePreview.skippedCount} header/total or blank-value row${
          livePreview.skippedCount === 1 ? '' : 's'
        }.`
      );
    }

    setDraft({
      name:
        pasteName.trim() ||
        (mode === 'formula' ? 'Imported Formula' : 'Imported Sub-Recipe'),
      notes: noteParts.join(' '),
      ingredients: livePreview.ingredients,
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('image', file);

      const res = await fetch('/api/import-recipe', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to read photo.');
      setDraft(data as ImportedRecipePayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo import failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/import-recipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to import URL.');
      setDraft(data as ImportedRecipePayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'URL import failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!draft || draft.ingredients.length === 0) return;
    onConfirmImport(draft);
    setDraft(null);
    setUrl('');
    setPasteName('');
    setPasteText('');
    setError(null);
    onClose();
  };

  const showBaseFlourInput =
    defaultUnit === '%' || pasteText.includes('%');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-700 bg-stone-900 p-6 text-stone-100 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold">
              Import {mode === 'formula' ? 'Dough Formula' : 'Sub-Recipe'}
            </h2>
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

        {!draft ? (
          <>
            {/* Source Tabs */}
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-800 bg-stone-950 p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('spreadsheet');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  tab === 'spreadsheet'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Table className="h-4 w-4 shrink-0" />
                Spreadsheet Paste
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('photo');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  tab === 'photo'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Camera className="h-4 w-4 shrink-0" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('url');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  tab === 'url'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Link2 className="h-4 w-4 shrink-0" />
                Website Link
              </button>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-stone-300">
                <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                <span>Reading recipe &amp; converting cups to grams...</span>
              </div>
            ) : tab === 'spreadsheet' ? (
              <form onSubmit={handleSpreadsheetParse} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className={showBaseFlourInput ? 'sm:col-span-5' : 'sm:col-span-8'}>
                    <label className="block text-xs text-stone-400 mb-1">
                      {mode === 'formula' ? 'Formula Name' : 'Sub-Recipe Name'}
                    </label>
                    <input
                      type="text"
                      placeholder={
                        mode === 'formula'
                          ? 'e.g., Country Sourdough'
                          : 'e.g., Almond Frangipane'
                      }
                      value={pasteName}
                      onChange={(e) => setPasteName(e.target.value)}
                      className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-stone-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div className={showBaseFlourInput ? 'sm:col-span-4' : 'sm:col-span-4'}>
                    <label className="block text-xs text-stone-400 mb-1">
                      Default Unit (if unlabeled)
                    </label>
                    <select
                      value={defaultUnit}
                      onChange={(e) =>
                        setDefaultUnit(e.target.value as PasteUnit)
                      }
                      className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-sm text-stone-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="g">Grams (g)</option>
                      <option value="kg">Kilograms (kg)</option>
                      <option value="oz">Ounces (oz)</option>
                      <option value="lb">Pounds (lb)</option>
                      <option value="%">Baker&apos;s %</option>
                    </select>
                  </div>

                  {showBaseFlourInput && (
                    <div className="sm:col-span-3">
                      <label className="block text-xs text-stone-400 mb-1">
                        Base Flour (g)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="50"
                        value={baseFlourG}
                        onChange={(e) =>
                          setBaseFlourG(
                            Math.max(1, Number(e.target.value) || 1000)
                          )
                        }
                        className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-sm font-mono text-stone-100 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs text-stone-400">
                      Paste rows from Excel, Google Sheets, or CSV
                    </label>
                    {pasteText.trim() && (
                      <span className="text-[11px] font-semibold text-amber-300">
                        {livePreview.ingredients.length} ingredient
                        {livePreview.ingredients.length === 1 ? '' : 's'} detected
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`Copy & paste columns directly from Sheets or Excel:\n\nBread Flour\t850\tg\nWhole Wheat Flour\t150\tg\nWater\t760\tg\nLiquid Levain\t200\tg\nFine Sea Salt\t22\tg`}
                    className="w-full rounded-xl border border-stone-700 bg-stone-950 p-3 font-mono text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
                  />
                  <p className="mt-1.5 text-[11px] text-stone-500">
                    Supports tabs, commas, g / kg / oz / lb / %, and automatically skips header rows, totals, and dollar columns.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!pasteText.trim()}
                  className="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50 transition cursor-pointer"
                >
                  {livePreview.ingredients.length > 0
                    ? `Preview ${livePreview.ingredients.length} Ingredients`
                    : 'Parse Pasted Rows'}
                </button>
              </form>
            ) : tab === 'photo' ? (
              <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-stone-700 bg-stone-950/60 p-10 text-center hover:border-amber-500/60 transition">
                <Upload className="h-8 w-8 text-amber-400" />
                <div>
                  <div className="text-sm font-semibold text-stone-100">
                    Take a photo or choose an image
                  </div>
                  <div className="text-xs text-stone-400 mt-1">
                    Works with handwritten notebooks, cookbook pages, or screenshots. Cups &amp; spoons auto-convert to grams.
                  </div>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            ) : (
              <form onSubmit={handleUrlImport} className="space-y-3">
                <div>
                  <label className="block text-xs text-stone-400 mb-1">
                    Recipe Webpage URL
                  </label>
                  <input
                    type="url"
                    required
                    placeholder="https://example.com/country-sourdough-recipe"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2.5 text-sm text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-400 transition cursor-pointer"
                >
                  Extract &amp; Convert to Grams
                </button>
              </form>
            )}
          </>
        ) : (
          /* Review & Edit Converted Ingredients */
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-stone-400 mb-1">
                Recipe Name
              </label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm font-semibold text-stone-100"
              />
            </div>

            {draft.notes && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {draft.notes}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Verify Converted Weights ({draft.ingredients.length} ingredients)
              </div>
              <div className="divide-y divide-stone-800 rounded-xl border border-stone-800 bg-stone-950">
                {draft.ingredients.map((ing, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 items-center gap-2 p-2.5 text-xs"
                  >
                    <div className="col-span-5">
                      <input
                        type="text"
                        value={ing.name}
                        onChange={(e) => {
                          const next = [...draft.ingredients];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setDraft({ ...draft, ingredients: next });
                        }}
                        className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-stone-100 font-medium"
                      />
                      {ing.originalText && (
                        <div className="text-[11px] text-stone-500 mt-0.5 truncate">
                          From: {ing.originalText}
                        </div>
                      )}
                    </div>

                    {mode === 'formula' && (
                      <div className="col-span-3">
                        <select
                          value={ing.role}
                          onChange={(e) => {
                            const next = [...draft.ingredients];
                            next[idx] = {
                              ...next[idx],
                              role: e.target.value as ImportedRole,
                            };
                            setDraft({ ...draft, ingredients: next });
                          }}
                          className="w-full rounded bg-stone-900 border border-stone-700 px-1.5 py-1 text-stone-200"
                        >
                          <option value="flour">Flour</option>
                          <option value="water">Water</option>
                          <option value="levain">Levain</option>
                          <option value="inclusion">Inclusion</option>
                        </select>
                      </div>
                    )}

                    <div
                      className={
                        mode === 'formula'
                          ? 'col-span-3 flex items-center gap-1'
                          : 'col-span-6 flex items-center gap-1'
                      }
                    >
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={ing.weightG}
                        onChange={(e) => {
                          const next = [...draft.ingredients];
                          next[idx] = {
                            ...next[idx],
                            weightG: Math.max(0, Number(e.target.value) || 0),
                          };
                          setDraft({ ...draft, ingredients: next });
                        }}
                        className="w-full rounded bg-stone-900 border border-stone-700 px-2 py-1 text-right font-mono font-bold text-amber-300"
                      />
                      <span className="text-stone-400">g</span>
                    </div>

                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            ingredients: draft.ingredients.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        className="text-stone-500 hover:text-red-400 cursor-pointer"
                        title="Remove"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="rounded-lg border border-stone-700 bg-stone-800 px-4 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-700 cursor-pointer"
              >
                Back to Edit Paste
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400 cursor-pointer"
              >
                Load into {mode === 'formula' ? 'Formula Bench' : 'Sub-Recipe'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}