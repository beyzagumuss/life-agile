# Category and SP suggestion

The new-task form fills the category and story points from the title and description; the task view offers them for a task without a category or SP. Settings can suggest new categories. Code: `web/src/components/app/Suggest.tsx` (shared fetch, chips, category creation), `server/src/domain/embeddings.ts`, `server/src/domain/suggestGemini.ts`, `server/src/domain/suggest.ts` (local fallback), `server/src/routes/suggest.ts`, `useSuggestion` in `web/src/components/app/TaskDialog.tsx`, `CategoryIdeas` in `web/src/components/app/settings/SettingsPage.tsx`.

## Form flow

1. 600 ms after the last change of the title or description the form calls `POST /api/suggest`. Only the newest answer is used.
2. The answer fills `categoryId` and `sp` only when the field is empty or still holds an earlier suggestion. A value the user picked in this form is never replaced.
3. A line "✨ Öneri: Ev · 1 SP · benzer: “Market alışverişi”" shows what was filled and the past tasks behind it.
4. A suggested new category shows as a chip "+ Seyahat (yeni)" next to it. A click creates the category (`POST /api/categories`) and selects it. Nothing is created by itself.

## Task view

- A task without a category or without SP (not cancelled) asks for a suggestion when it opens (`taskId` is sent, so the task is not its own example).
- Chips only, for the empty fields: the existing category, the new category "(yeni)", the SP. A click applies the value (a normal task change with history). A saved task never changes by itself.

## With GEMINI_API_KEY (normal case)

1. **Vectors.** Each task's text (title, then the start of the description) has a 256-number vector from `GEMINI_EMBED_MODEL` (default `gemini-embedding-2`, task type `SEMANTIC_SIMILARITY`), stored normalized in `task_embeddings` with a hash of the text. A background job embeds missing or changed tasks shortly after start and every 2 minutes; each suggestion also starts a catch-up run.
2. **Similar tasks.** The text of the new task is embedded (one call) and compared by dot product with all stored vectors of tasks that have a category or SP (not cancelled). The 5 best, one per title, are the examples.
3. **Choice.** `GEMINI_MODEL` (default `gemini-flash-lite-latest`) gets the new task and the 5 examples ("title → category, SP"). The JSON schema has enums: the category is one existing (not archived) category name or `YOK`, SP is one of 0, 0.5, 1, 2, 3, 4, 5. The model cannot answer outside these lists.
   It may also give `newCategory`: a more specific new category name when the chosen category is only a broad or loose fit (for example "Uçak bileti al" → Finans, and "Seyahat" as a new option). A "new" name that already exists is treated as that category.
4. **Consistency.** There is no separate learning. A corrected task is saved with the corrected values, so it becomes an example for the next similar task.

Any error or timeout (5 s) → the local answer below.

## Without a key (local fallback)

Similar past tasks by shared word stems (Turkish folding, first 5 letters, IDF weights): weighted category vote (≥ 60 %) and weighted SP median. When history does not decide, a small keyword list maps words to an existing category. Nothing leaves the server.

## Category ideas (Settings → Kategoriler → "Kategori öner")

- `POST /api/categories/suggest` sends the existing categories and up to 200 recent task titles with their categories to Gemini and asks for 0–5 new categories that would each group at least 3 tasks.
- Ideas that already exist or match fewer than 2 real tasks are dropped. Each idea shows a reason and its tasks with "Ekle", "Ekle ve N görevi taşı" and "Yok say". Nothing is added by itself.
- Needs `GEMINI_API_KEY` (409 without it).

## Privacy and cost

- With a key, every task's title and description go to Google for the vectors, and the new task plus 5 similar titles go with each suggestion. Without a key nothing leaves the server.
- Per suggestion: one embedding call and one flash-lite call (about 300 tokens). Logs show only HTTP status or error name, never the key or task text.
