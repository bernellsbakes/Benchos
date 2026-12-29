import type { SupabaseClient } from '@supabase/supabase-js';

export async function ensureDefaultSkuForDough(
  supabase: SupabaseClient,
  params: {
    bakeryId: string;
    motherDoughId: string;
    nameEn: string;
    unitRawWeightG: number;
  }
): Promise<string> {
  const { bakeryId, motherDoughId, nameEn, unitRawWeightG } = params;

  const { data: existing, error: fetchErr } = await supabase
    .from('skus')
    .select('id')
    .eq('bakery_id', bakeryId)
    .eq('mother_dough_id', motherDoughId)
    .eq('active', true)
    .limit(1)
    .maybeSingle();

  if (fetchErr) throw new Error(fetchErr.message);
  if (existing?.id) return existing.id;

  const { data: created, error: insertErr } = await supabase
    .from('skus')
    .insert({
      bakery_id: bakeryId,
      mother_dough_id: motherDoughId,
      name_en: nameEn.trim() || 'Untitled Formula',
      unit_raw_weight_g: Math.max(1, Math.round(unitRawWeightG || 900)),
      bake_loss_pct: 0,
      is_scrap_sink: false,
      oven_units_per_load: 1,
      rack_units_per_pan: 1,
      active: true,
      updated_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (insertErr || !created?.id) {
    throw new Error(insertErr?.message || 'Failed to create default SKU.');
  }

  return created.id;
}