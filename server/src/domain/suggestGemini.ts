// Optional Gemini suggestion (GEMINI_API_KEY). Falls back to the local result on any error. See openwiki/suggest.md.
import { findCategory, snapSp, SP_STEPS, type CategoryRef, type Neighbour, type Suggestion } from "./suggest.ts";

const TIMEOUT_MS = 4000;

interface GeminiAnswer {
  category?: string | null;
  newCategory?: string | null;
  sp?: number | null;
}

/** Builds the request body: category names, SP scale, a few of the couple's own similar tasks as examples. */
export function geminiRequest(title: string, description: string, categories: CategoryRef[], examples: Neighbour[], names: Map<number, string>) {
  const live = categories.filter((c) => !c.archived).map((c) => c.name);
  const system = [
    "You classify a personal or household task of a couple. Answer only with the JSON object.",
    `Existing categories: ${live.join(", ")}.`,
    "category: one existing category name exactly as written, or null when none fits well.",
    "newCategory: when category is null, a short Turkish category name (1-2 words, e.g. \"Evcil hayvan\"); else null.",
    `sp: story points, one of ${SP_STEPS.join(", ")}. About 1 SP = 1 hour of work; 0 or 0.5 for a few minutes; 5 for a full day.`,
    "Follow the scale of the example tasks when they are similar.",
  ].join("\n");
  const lines = examples.map((n) => `- "${n.item.title}" → ${n.item.categoryId != null ? (names.get(n.item.categoryId) ?? "?") : "-"}, ${n.item.sp ?? "?"} SP`);
  const user = `Task title: ${title}\nDescription: ${description || "-"}${lines.length ? `\n\nSimilar past tasks:\n${lines.join("\n")}` : ""}`;
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          category: { type: "STRING", nullable: true },
          newCategory: { type: "STRING", nullable: true },
          sp: { type: "NUMBER", nullable: true },
        },
        required: ["category", "newCategory", "sp"],
      },
    },
  };
}

/** Maps the model answer to a suggestion; unknown names and SP values are dropped. */
export function fromGemini(a: GeminiAnswer, categories: CategoryRef[]): Suggestion {
  const existing = a.category ? findCategory(a.category, categories) : undefined;
  let newCategory: string | null = null;
  if (!existing) {
    const name = (a.newCategory ?? a.category ?? "").trim().slice(0, 30);
    if (name) newCategory = findCategory(name, categories) ? null : name;
  }
  const sp = typeof a.sp === "number" && a.sp >= 0 && a.sp <= 5 ? snapSp(a.sp) : null;
  return {
    categoryId: existing?.id ?? (newCategory ? null : (findCategory(a.newCategory ?? "", categories)?.id ?? null)),
    newCategory,
    sp,
    source: "gemini",
  };
}

export async function suggestGemini(
  apiKey: string,
  model: string,
  title: string,
  description: string,
  categories: CategoryRef[],
  examples: Neighbour[],
): Promise<Suggestion | null> {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(geminiRequest(title, description, categories, examples, names)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[suggest] gemini HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return fromGemini(JSON.parse(text) as GeminiAnswer, categories);
  } catch (e) {
    console.warn(`[suggest] gemini failed: ${(e as Error).name}`);
    return null;
  }
}
