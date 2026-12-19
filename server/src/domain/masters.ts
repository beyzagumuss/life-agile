// Global master template catalog for habits and recurring rules.
// Encourages users to link to shared standard names while allowing custom creations (which also join the catalog).
import type { DB } from "../db/db.ts";

export type MasterKind = "habit_good" | "habit_bad" | "recurring" | "category" | "ordinary";

export interface MasterTemplate {
  id: number;
  kind: MasterKind;
  name: string;
  usageCount: number;
}

const TR_MAP: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  İ: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

/** Fold Turkish diacritics, lowercase, and collapse whitespace for deduplication and search. */
export function normalizeMasterName(raw: string): string {
  return raw
    .trim()
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => TR_MAP[ch.toLowerCase()] ?? ch)
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** Prefix-first Turkish-folded search ordered by usage_count DESC. */
export function searchMasters(db: DB, kind: MasterKind, query: string, limit = 8): MasterTemplate[] {
  const norm = normalizeMasterName(query);
  const rows = db
    .prepare("SELECT id, kind, name, normalized_name, usage_count FROM master_templates WHERE kind = ? ORDER BY usage_count DESC, id ASC")
    .all(kind) as { id: number; kind: MasterKind; name: string; normalized_name: string; usage_count: number }[];
  if (!norm) return rows.slice(0, limit).map((r) => ({ id: r.id, kind: r.kind, name: r.name, usageCount: r.usage_count }));
  const prefix = rows.filter((r) => r.normalized_name.startsWith(norm));
  const contains = rows.filter((r) => !r.normalized_name.startsWith(norm) && r.normalized_name.includes(norm));
  return [...prefix, ...contains].slice(0, limit).map((r) => ({ id: r.id, kind: r.kind, name: r.name, usageCount: r.usage_count }));
}

/** Links to an existing master (incrementing usage_count) or creates a new one, returning master_id. */
export function linkOrCreateMaster(db: DB, kind: MasterKind, name: string): number {
  const clean = name.trim();
  const norm = normalizeMasterName(clean);
  const existing = db.prepare("SELECT id FROM master_templates WHERE kind = ? AND normalized_name = ?").get(kind, norm) as { id: number } | undefined;
  if (existing) {
    db.prepare("UPDATE master_templates SET usage_count = usage_count + 1 WHERE id = ?").run(existing.id);
    return existing.id;
  }
  const res = db
    .prepare("INSERT INTO master_templates (kind, name, normalized_name, usage_count) VALUES (?, ?, ?, 1)")
    .run(kind, clean, norm);
  return Number(res.lastInsertRowid);
}
