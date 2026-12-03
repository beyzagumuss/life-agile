// Motivation line on the Bugün and Takvim pages: good news from the user's habits. See openwiki/habits.md.
// One line, closable. A closed line stays hidden until the message changes (a new streak day, a new count).
import type { MotivationMessage } from "@shared/types.ts";
import { Flame, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const HIDDEN_KEY = "la.motivationHidden";

function hiddenIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function MotivationBanner({ className }: { className?: string }) {
  const { state } = useStore();
  const v = state.versions;
  const [list, setList] = useState<MotivationMessage[]>([]);
  const [hidden, setHidden] = useState<string[]>(hiddenIds);

  useEffect(() => {
    void api.get<MotivationMessage[]>("/api/motivation").then(setList, () => setList([]));
  }, [v["habitLog.upsert"], v["habitLog.delete"], v["habit.changed"]]);

  const msg = list.find((m) => !hidden.includes(m.id));
  if (!msg) return null;

  const close = () => {
    // Keep only the ids that can still show, so the list stays small.
    const next = [...hidden.filter((id) => list.some((m) => m.id === id)), msg.id];
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {}
    setHidden(next);
  };

  const good = msg.kind === "good";
  const Icon = good ? Flame : Sparkles;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm",
        good
          ? "border-orange-200 bg-orange-50 text-orange-950 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-100"
          : "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100",
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", good ? "text-orange-500" : "text-emerald-600")} />
      <p className="flex-1">{msg.text}</p>
      <button
        type="button"
        onClick={close}
        className="-mr-1 flex size-6 shrink-0 items-center justify-center rounded-md opacity-60 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        aria-label="Kapat"
        title="Kapat"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
