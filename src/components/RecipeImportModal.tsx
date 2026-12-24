'use client';

import React, { useState } from 'react';
import { Camera, Link2, Loader2, Sparkles, Upload, X } from 'lucide-react';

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

export default function RecipeImportModal({
  isOpen,
  onClose,
  mode,
  onConfirmImport,
}: RecipeImportModalProps) {
  const [tab, setTab] = useState<'photo' | 'url'>('photo');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ImportedRecipePayload | null>(null);

  if (!isOpen) return null;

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
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-700 bg-stone-900 p-6 text-stone-100 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold">
              Import {mode === 'formula' ? 'Dough Formula' : 'Sub-Recipe'} (Photo or Link)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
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
            <div className="flex rounded-xl border border-stone-800 bg-stone-950 p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('photo');
                  setError(null);
                }}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                  tab === 'photo'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Camera className="h-4 w-4" />
                Snap / Upload Photo
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('url');
                  setError(null);
                }}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                  tab === 'url'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Link2 className="h-4 w-4" />
                Paste Website Link
              </button>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-stone-300">
                <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                <span>Reading recipe &amp; converting cups to grams...</span>
              </div>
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
                        className="text-stone-500 hover:text-red-400"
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
                className="rounded-lg border border-stone-700 bg-stone-800 px-4 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-700"
              >
                Start Over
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