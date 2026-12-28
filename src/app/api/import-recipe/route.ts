import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';

export interface ImportedIngredient {
  name: string;
  originalText: string;
  weightG: number;
  role: 'flour' | 'water' | 'levain' | 'inclusion';
}

export interface ImportedRecipeResponse {
  name: string;
  notes: string;
  ingredients: ImportedIngredient[];
}

const SYSTEM_PROMPT = `You are a professional artisan bakery assistant. Extract the recipe name and every ingredient from the provided image or webpage text.
Convert ALL volume and imperial measurements (cups, tbsp, tsp, oz, lb, ml, L, sticks, etc.) into precise GRAMS using standard professional baking densities:
- Bread / AP / Whole Wheat / Rye flour: 1 cup = 120g
- Water / Milk / Liquid: 1 cup = 236g, 1 tbsp = 15g, 1 tsp = 5g
- Granulated sugar: 1 cup = 200g; Brown sugar (packed): 1 cup = 213g; Powdered sugar: 1 cup = 120g
- Butter: 1 cup = 227g, 1 stick = 113g, 1 tbsp = 14g
- Oil / Honey / Maple syrup: 1 cup oil = 218g, 1 cup honey/syrup = 340g
- Fine sea salt: 1 tsp = 6g; Kosher salt: 1 tsp = 3g
- Instant yeast: 1 tsp = 3g
- Large egg: 50g (yolk = 18g, white = 32g)
- Liquid levain / sourdough starter: 1 cup = 227g

Tag each ingredient's role as one of:
- "flour": any grain flour that forms the 100% baker's math base (bread flour, AP, whole wheat, rye, spelt, semolina)
- "water": water, milk, buttermilk, or primary dough liquid
- "levain": sourdough starter, levain, poolish, or biga
- "inclusion": salt, yeast, butter, sugar, eggs, nuts, fruit, cheese, spices, fillings, etc.

Return ONLY valid JSON matching this exact shape:
{
  "name": "Recipe Title",
  "notes": "Brief 1-sentence note on any conversions or assumptions made",
  "ingredients": [
    {
      "name": "Clean Ingredient Name",
      "originalText": "e.g., 3 cups bread flour",
      "weightG": 360,
      "role": "flour"
    }
  ]
}`;

function extractRecipeTextFromHtml(html: string): string {
  // 1. Try JSON-LD structured Recipe data first (used by almost all recipe blogs)
  const ldMatches = html.match(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  if (ldMatches) {
    for (const block of ldMatches) {
      const inner = block
        .replace(/<script[^>]*>/i, '')
        .replace(/<\/script>/i, '')
        .trim();
      if (inner.includes('recipeIngredient') || inner.includes('"Recipe"')) {
        return inner.slice(0, 15000);
      }
    }
  }

  // 2. Fallback: strip scripts/styles/tags and return clean text
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 15000);
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const contentType = req.headers.get('content-type') || '';

    let contents: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('image') as File | null;
      if (!file) {
        return NextResponse.json(
          { error: 'No image file provided.' },
          { status: 400 }
        );
      }

      const bytes = await file.arrayBuffer();
      const base64 = Buffer.from(bytes).toString('base64');
      contents = [
        { text: SYSTEM_PROMPT },
        {
          inlineData: {
            mimeType: file.type || 'image/jpeg',
            data: base64,
          },
        },
      ];
    } else {
      const body = (await req.json()) as { url?: string };
      const rawUrl = body.url?.trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return NextResponse.json(
          { error: 'Enter a valid http:// or https:// recipe URL.' },
          { status: 400 }
        );
      }

      const pageRes = await fetch(rawUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; FlourBenchRecipeImporter/1.0)',
        },
      });

      if (!pageRes.ok) {
        return NextResponse.json(
          { error: `Could not fetch that website (HTTP ${pageRes.status}).` },
          { status: 400 }
        );
      }

      const html = await pageRes.text();
      const extracted = extractRecipeTextFromHtml(html);

      contents = [
        { text: SYSTEM_PROMPT },
        { text: `Recipe webpage content:\n\n${extracted}` },
      ];
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Model returned an empty response.');
    }

    const parsed = JSON.parse(text) as ImportedRecipeResponse;
    if (!Array.isArray(parsed.ingredients) || parsed.ingredients.length === 0) {
      return NextResponse.json(
        { error: 'No ingredients could be extracted. Try a clearer photo or different link.' },
        { status: 422 }
      );
    }

    const sanitized: ImportedRecipeResponse = {
      name: (parsed.name || 'Imported Recipe').trim(),
      notes: (parsed.notes || '').trim(),
      ingredients: parsed.ingredients
        .map((ing) => ({
          name: String(ing.name || '').trim(),
          originalText: String(ing.originalText || '').trim(),
          weightG: Math.max(0, Math.round(Number(ing.weightG || 0) * 10) / 10),
          role: (['flour', 'water', 'levain', 'inclusion'].includes(ing.role)
            ? ing.role
            : 'inclusion') as ImportedIngredient['role'],
        }))
        .filter((ing) => ing.name.length > 0 && ing.weightG > 0),
    };

    return NextResponse.json(sanitized);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to import recipe.',
      },
      { status: 500 }
    );
  }
}