// Gemini step of the suggestion: the 5 most similar past tasks as examples, answer limited to existing
// categories and the allowed SP values (enum schema). See openwiki/suggest.md.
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
    `Pick the category only from the list; use ${NONE} when no category fits.`,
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
          sp: { type: "STRING", enum: SP_STEPS.map(String) },
        },
        required: ["category", "sp"],
      },
    },
  };
}

/** Maps the answer to a suggestion; anything outside the lists is dropped. */
export function fromAnswer(a: { category?: string; sp?: string }, categories: CategoryRef[], examples: Example[]): Suggestion {
  const cat = a.category && a.category !== NONE ? findCategory(a.category, categories) : undefined;
  const sp = Number(a.sp);
  return {
    categoryId: cat?.id ?? null,
    sp: a.sp != null && SP_STEPS.includes(sp) ? sp : null,
    source: "gemini",
    basedOn: examples.slice(0, 3).map((e) => e.title),
  };
}

export async function geminiJson<T>(apiKey: string, model: string, body: unknown, timeoutMs = TIMEOUT_MS): Promise<T | null> {
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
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
  const a = await geminiJson<{ category?: string; sp?: string }>(apiKey, model, suggestRequest(title, description, categories, examples));
  return a ? fromAnswer(a, categories, examples) : null;
}
