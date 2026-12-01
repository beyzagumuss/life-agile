// Category and SP suggestion for the new-task form. See openwiki/suggest.md.
import { Hono } from "hono";
import type { AppEnv } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import { listCategories } from "../db/repo.ts";
import { EMPTY, neighbours, suggestLocal, words, type HistoryItem } from "../domain/suggest.ts";
import { suggestGemini } from "../domain/suggestGemini.ts";
import { body, v } from "./common.ts";

/** Recent tasks with a category or points; one row per title so recurring copies do not dominate. */
function history(db: DB): HistoryItem[] {
  const rows = db
    .prepare(
      `SELECT title, description, category_id, points FROM tasks
       WHERE cancelled_at IS NULL AND (category_id IS NOT NULL OR points IS NOT NULL)
       AND id IN (SELECT max(id) FROM tasks GROUP BY lower(title))
       ORDER BY id DESC LIMIT 600`,
    )
    .all() as { title: string; description: string; category_id: number | null; points: number | null }[];
  return rows.map((r) => ({ title: r.title, description: r.description ?? "", categoryId: r.category_id, sp: r.points }));
}

export function suggestRoutes(db: DB, cfg: Config): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.post("/suggest", async (c) => {
    const b = await body(c);
    const title = v.str(b.title ?? "", "title", 200);
    const description = v.str(b.description ?? "", "description", 2000);
    if (words(`${title} ${description}`).length === 0) return c.json(EMPTY);
    const past = history(db);
    const categories = listCategories(db);
    const local = suggestLocal(title, description, past, categories);
    if (!cfg.geminiApiKey) return c.json(local);
    const remote = await suggestGemini(cfg.geminiApiKey, cfg.geminiModel, title, description, categories, neighbours(`${title} ${description}`, past));
    if (!remote) return c.json(local);
    // The model may skip SP; the couple's own history can still fill it.
    return c.json({ ...remote, sp: remote.sp ?? local.sp });
  });
  return app;
}
