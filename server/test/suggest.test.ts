import assert from "node:assert/strict";
import { test } from "node:test";
import { fold, keywordCategory, neighbours, snapSp, stems, suggestLocal, type HistoryItem } from "../src/domain/suggest.ts";

const cats = [
  { id: 1, name: "Ev" },
  { id: 2, name: "İş" },
  { id: 3, name: "Sağlık" },
  { id: 4, name: "Finans" },
];

const h = (title: string, categoryId: number | null, sp: number | null, description = ""): HistoryItem => ({ title, description, categoryId, sp });

test("suggest: folding, stems and SP snapping", () => {
  assert.equal(fold("ÇAMAŞIR Işığı"), "camasir isigi");
  assert.deepEqual(stems("Kediyi veterinere götür ve aşı yaptır"), ["kediy", "veter", "gotur", "asi", "yaptir".slice(0, 5)]);
  assert.equal(snapSp(1.4), 1);
  assert.equal(snapSp(2.6), 3);
  assert.equal(snapSp(0.3), 0.5);
});

test("suggest: similar past tasks vote for the category and give the SP median", () => {
  const history = [
    h("Market alışverişi", 1, 1),
    h("Haftalık market", 1, 2),
    h("Marketten süt al", 1, 1),
    h("Sunum hazırla", 2, 3),
    h("Elektrik faturası", 4, 0.5),
  ];
  const near = neighbours("Market listesi çıkar", history);
  assert.equal(near.length, 3);
  const s = suggestLocal("Market listesi çıkar", "", history, cats);
  assert.deepEqual(s, { categoryId: 1, newCategory: null, sp: 1, source: "local" });
});

test("suggest: keyword fallback to an existing or a new category", () => {
  assert.equal(keywordCategory("Doktor randevusu al"), "Sağlık");
  assert.equal(keywordCategory("Dışarı çık"), null); // "dis" must match the whole word
  const s = suggestLocal("Kediye mama al", "", [], cats);
  assert.deepEqual(s, { categoryId: null, newCategory: "Evcil hayvan", sp: null, source: "local" });
  const t = suggestLocal("Diş hekimine git", "", [], cats);
  assert.equal(t.categoryId, 3);
});

test("suggest: empty or unknown text gives nothing; archived categories are skipped", () => {
  assert.equal(suggestLocal("", "", [], cats).source, "none");
  assert.equal(suggestLocal("xyzqw", "", [h("Market", 1, 1)], cats).source, "none");
  const s = suggestLocal("Market", "", [h("Market", 1, null)], [{ id: 1, name: "Ev", archived: true }]);
  assert.equal(s.categoryId, null);
});

test("suggest: Gemini answer mapping", async () => {
  const { fromGemini } = await import("../src/domain/suggestGemini.ts");
  assert.deepEqual(fromGemini({ category: "sağlık", newCategory: null, sp: 1.2 }, cats), { categoryId: 3, newCategory: null, sp: 1, source: "gemini" });
  assert.deepEqual(fromGemini({ category: null, newCategory: "Evcil hayvan", sp: 9 }, cats), { categoryId: null, newCategory: "Evcil hayvan", sp: null, source: "gemini" });
  assert.equal(fromGemini({ category: null, newCategory: "ev", sp: null }, cats).categoryId, 1); // "new" name that exists
});
