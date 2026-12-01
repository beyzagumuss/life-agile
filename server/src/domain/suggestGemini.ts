// Gemini step of the suggestion: the 5 most similar past tasks as examples, answer limited to existing
// categories and the allowed SP values (enum schema), plus an optional more specific new category name. See openwiki/suggest.md.
import { rateLimited, take } from "./quota.ts";
import { findCategory, SP_STEPS, type CategoryRef, type Suggestion } from "./suggest.ts";

const TIMEOUT_MS = 5000;
const NONE = "YOK";
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export interface Example {
  title: string;
  categoryId: number | null;
  sp: number | null;
}

/** Request body. The schema enums make the model pick only an existing category (or YOK) and an allowed SP. */
export function suggestRequest(title: string, description: string, categories: CategoryRef[], examples: Example[]) {
  const live = categories.filter((c) => !c.archived);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const system = [
    "You pick the category and story points (SP) of a personal or household task of a couple.",
    "Copy the choices of the similar past tasks when they fit: they show this couple's own categories and SP scale.",
    `category: the best category from the list (${NONE} only when nothing fits at all).`,
    "newCategory: when the chosen category is only a broad or loose fit, a short Turkish name (1-2 words) for a more specific NEW category that would group this kind of task (e.g. Seyahat, Bahçe, Evcil hayvan). Not a name from the list. null when the chosen category fits well.",
    "SP: about 1 SP = 1 hour of work, 0 or 0.5 = a few minutes, 5 = a full day.",
  ].join("\n");
  const lines = examples.map(
    (e) => `- "${e.title}" → ${e.categoryId != null ? (names.get(e.categoryId) ?? NONE) : NONE}, ${e.sp ?? "?"} SP`,
  );
  const user = `New task: ${title}\nDescription: ${description || "-"}\n\nMost similar past tasks:\n${lines.join("\n") || "(none)"}`;
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          category: { type: "STRING", enum: [...live.map((c) => c.name), NONE] },
          newCategory: { type: "STRING", nullable: true },
          sp: { type: "STRING", enum: SP_STEPS.map(String) },
        },
        required: ["category", "sp"],
      },
    },
  };
}

/** Maps the answer to a suggestion; anything outside the lists is dropped. */
export function fromAnswer(a: { category?: string; newCategory?: string | null; sp?: string }, categories: CategoryRef[], examples: Example[]): Suggestion {
  let cat = a.category && a.category !== NONE ? findCategory(a.category, categories) : undefined;
  let newCategory: string | null = null;
  const name = a.newCategory?.trim().slice(0, 40);
  if (name) {
    // A "new" name that already exists (any case or Turkish letters) is that category; use it when nothing was picked.
    const existing = findCategory(name, categories);
    if (!existing) newCategory = name.charAt(0).toLocaleUpperCase("tr") + name.slice(1);
    else if (!cat) cat = existing;
  }
  const sp = Number(a.sp);
  return {
    categoryId: cat?.id ?? null,
    newCategory,
    sp: a.sp != null && SP_STEPS.includes(sp) ? sp : null,
    source: "gemini",
    basedOn: examples.slice(0, 3).map((e) => e.title),
  };
}

export async function geminiJson<T>(apiKey: string, model: string, body: unknown, timeoutMs = TIMEOUT_MS): Promise<T | null> {
  if (!take("text")) return null; // over our minute or day limit: the caller falls back
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      if (res.status === 429) rateLimited("text");
      console.warn(`[gemini] HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? (JSON.parse(text) as T) : null;
  } catch (e) {
    console.warn(`[gemini] failed: ${(e as Error).name}`);
    return null;
  }
}

export async function suggestGemini(
  apiKey: string,
  model: string,
  title: string,
  description: string,
  categories: CategoryRef[],
  examples: Example[],
): Promise<Suggestion | null> {
  const a = await geminiJson<{ category?: string; newCategory?: string | null; sp?: string }>(apiKey, model, suggestRequest(title, description, categories, examples));
  return a ? fromAnswer(a, categories, examples) : null;
}
