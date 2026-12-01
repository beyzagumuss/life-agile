// Suggestions: category and SP for the new-task form, and new categories for Settings. See openwiki/suggest.md.
import { Hono } from "hono";
import type { AppEnv } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import { listCategories } from "../db/repo.ts";
import { embedTexts, nearestTasks, syncEmbeddings, taskText } from "../domain/embeddings.ts";
import { EMPTY, findCategory, fold, suggestLocal, words, type HistoryItem } from "../domain/suggest.ts";
import { geminiJson, suggestGemini, type Example } from "../domain/suggestGemini.ts";
import { body, HttpError, v } from "./common.ts";

/** Recent tasks with a category or points; one row per title so recurring copies do not dominate. */
function history(db: DB, excludeId: number | null = null): HistoryItem[] {
  const rows = db
    .prepare(
      `SELECT title, description, category_id, points FROM tasks
       WHERE cancelled_at IS NULL AND (category_id IS NOT NULL OR points IS NOT NULL) AND id != ?
       AND id IN (SELECT max(id) FROM tasks GROUP BY lower(title))
       ORDER BY id DESC LIMIT 600`,
    )
    .all(excludeId ?? 0) as { title: string; description: string; category_id: number | null; points: number | null }[];
  return rows.map((r) => ({ title: r.title, description: r.description ?? "", categoryId: r.category_id, sp: r.points }));
}

export interface CategoryIdea {
  name: string;
  reason: string;
  tasks: { id: number; title: string; categoryId: number | null }[];
}

export function suggestRoutes(db: DB, cfg: Config): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/suggest", async (c) => {
    const b = await body(c);
    const title = v.str(b.title ?? "", "title", 200);
    const description = v.str(b.description ?? "", "description", 2000);
    // An existing task (task view) must not be its own example.
    const taskId = v.int(b.taskId ?? null, "taskId", 1, 1e9);
    if (words(`${title} ${description}`).length === 0) return c.json(EMPTY);
    const categories = listCategories(db);
    const local = suggestLocal(title, description, history(db, taskId), categories);
    if (!cfg.geminiApiKey) return c.json(local);

    // Catch up on new or edited tasks in the background (no wait).
    void syncEmbeddings(db, cfg, 200).catch(() => {});
    // 1. The 5 most similar past tasks (vector search). 2. Gemini picks from the existing lists.
    const [query] = (await embedTexts(cfg, [taskText(title, description)])) ?? [];
    const examples: Example[] = query
      ? nearestTasks(db, query, cfg.embedModel, 5, taskId)
      : local.basedOn.length
        ? history(db, taskId).filter((h) => local.basedOn.includes(h.title))
        : [];
    const remote = await suggestGemini(cfg.geminiApiKey, cfg.geminiModel, title, description, categories, examples);
    return c.json(remote ?? local);
  });

  /** New categories that would group several existing tasks. Needs Gemini. */
  app.post("/categories/suggest", async (c) => {
    if (!cfg.geminiApiKey) throw new HttpError(409, "category suggestions need GEMINI_API_KEY");
    const categories = listCategories(db);
    const names = new Map(categories.map((x) => [x.id, x.name]));
    const tasks = db
      .prepare(
        `SELECT id, title, category_id FROM tasks WHERE cancelled_at IS NULL
         AND id IN (SELECT max(id) FROM tasks GROUP BY lower(title)) ORDER BY id DESC LIMIT 200`,
      )
      .all() as { id: number; title: string; category_id: number | null }[];
    if (tasks.length < 5) return c.json([]);
    const live = categories.filter((x) => !x.archived).map((x) => x.name);
    const request = {
      systemInstruction: {
        parts: [
          {
            text: [
              "You help a couple organize the categories of their personal and household tasks.",
              `Existing categories: ${live.join(", ")}.`,
              "Suggest 0 to 5 NEW categories (not in the list) that would each group at least 3 of the tasks better than now.",
              "Use short Turkish names (1-2 words). Give a one-sentence Turkish reason. List the exact titles of the matching tasks.",
              "Return an empty list when the current categories are good enough.",
            ].join("\n"),
          },
        ],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: tasks.map((t) => `- ${t.title} [${t.category_id != null ? (names.get(t.category_id) ?? "-") : "-"}]`).join("\n") }],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              name: { type: "STRING" },
              reason: { type: "STRING" },
              taskTitles: { type: "ARRAY", items: { type: "STRING" } },
            },
            required: ["name", "reason", "taskTitles"],
          },
        },
      },
    };
    const answer = await geminiJson<{ name: string; reason: string; taskTitles: string[] }[]>(cfg.geminiApiKey, cfg.geminiModel, request, 20_000);
    if (!answer) throw new HttpError(409, "category suggestion failed");
    const byTitle = new Map(tasks.map((t) => [fold(t.title.trim()), t]));
    const ideas: CategoryIdea[] = [];
    for (const a of answer.slice(0, 5)) {
      const name = (a.name ?? "").trim().slice(0, 40);
      if (!name || findCategory(name, categories) || ideas.some((i) => fold(i.name) === fold(name))) continue;
      const matched = [...new Set((a.taskTitles ?? []).map((t) => byTitle.get(fold(t.trim()))).filter((t) => !!t))];
      if (matched.length < 2) continue; // a category needs real tasks behind it
      ideas.push({
        name,
        reason: (a.reason ?? "").trim().slice(0, 200),
        tasks: matched.map((t) => ({ id: t!.id, title: t!.title, categoryId: t!.category_id })),
      });
    }
    return c.json(ideas);
  });

  return app;
}
