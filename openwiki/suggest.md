# Category and SP suggestion

The new-task form guesses the category and story points from the title and description. Code: `server/src/domain/suggest.ts` (local), `server/src/domain/suggestGemini.ts` (optional), `server/src/routes/suggest.ts`, `useSuggestion` in `web/src/components/app/TaskDialog.tsx`.

## Flow

1. The user types; 600 ms after the last change of the title or description the form calls `POST /api/suggest`. Only the newest answer is used.
2. The answer fills `categoryId` and `sp` only when the field is empty, or still holds an earlier suggestion. A value the user picked in this form is never replaced.
3. A line "✨ Öneri: Sağlık · 1 SP" shows what was filled. A suggested category that does not exist yet shows as "+ <ad> kategorisi oluştur"; a click creates it and selects it. Nothing is created by itself.

## Local suggester (default, no network)

- Text: Turkish lower case, Turkish letters folded to ASCII, stopwords removed, words of 3+ letters. Stem = the first 5 letters.
- History: up to 600 recent tasks that are not cancelled and have a category or SP; one per distinct title (recurring copies do not dominate).
- Neighbours: the 5 past tasks with the highest sum of IDF weights of shared stems.
- Category: weighted vote of the neighbours; used when the winner has at least 60 % of the weight. Archived categories are skipped.
- SP: weighted median of the neighbours' SP, snapped to 0, 0.5, 1, 2, 3, 4, 5. No neighbours with SP → no SP.
- Keyword fallback (only when history did not decide the category): built-in word lists per category name (Ev, İş, Sağlık, Finans, Sosyal, Kişisel, and Evcil hayvan, Araba, Seyahat). A 3-letter hint must match the whole word. An existing category with that name (folded compare) is used; else the name is a `newCategory` suggestion.

## Gemini (optional)

- On when `GEMINI_API_KEY` is set; model `GEMINI_MODEL` (default `gemini-flash-lite-latest`, about 120 tokens per call, ~1 s).
- The prompt has the category names, the SP scale (1 SP ≈ 1 hour), and the 5 local neighbours as examples, so the SP scale follows the couple's own habits. JSON schema output `{category, newCategory, sp}`.
- Unknown category names become `newCategory`; SP outside 0–5 is dropped. An empty SP falls back to the local SP. Any error or 4 s timeout → the local answer.
- Privacy: with a key, the title, the description and the titles of up to 5 similar past tasks go to Google. Without a key nothing leaves the server.
- Logs show only the HTTP status or error name, never the key or the text.
