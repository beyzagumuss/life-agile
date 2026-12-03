// One place for the sprint views: Bugün, Takvim, Board as tabs, and a Planlama button. See openwiki/architecture.md (UI layout).
// The main navigation has one "Sprint" item; it opens the view used last on this device.
import { Users } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const WORK_VIEWS = [
  { page: "today", href: "/bugun", label: "Bugün" },
  { page: "calendar", href: "/takvim", label: "Takvim" },
  { page: "board", href: "/board", label: "Board" },
] as const;

/** Pages of the "Sprint" group in the main navigation. */
export const WORK_PAGES = ["today", "calendar", "board", "planning"];

const LAST_KEY = "la.workPage";

/** Link of the "Sprint" item: the view used last on this device, else the calendar. */
export function workHref(): string {
  try {
    const last = localStorage.getItem(LAST_KEY);
    const v = WORK_VIEWS.find((x) => x.page === last);
    if (v) return v.href;
  } catch {}
  return "/";
}

/** Remembers the current view, so the "Sprint" item opens it next time. */
export function rememberWorkPage(page: string): void {
  if (!WORK_VIEWS.some((v) => v.page === page)) return;
  try {
    localStorage.setItem(LAST_KEY, page);
  } catch {}
}

export function WorkTabs({ page }: { page: string }) {
  const { state } = useStore();
  const planning = !!state.plannedSprint?.planningStep;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <nav className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" aria-label="Sprint görünümleri">
        {WORK_VIEWS.map((v) => (
          <a
            key={v.page}
            href={v.href}
            aria-current={v.page === page ? "page" : undefined}
            className={cn(
              "flex h-7 items-center rounded-md px-2.5 text-sm transition-colors sm:px-3",
              v.page === page ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {v.label}
          </a>
        ))}
      </nav>
      <a
        href="/planlama"
        aria-current={page === "planning" ? "page" : undefined}
        title="Sprint planlama"
        className={cn(
          "relative flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm transition-colors sm:px-2.5",
          page === "planning" ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Users className="size-4" />
        <span className="hidden sm:inline">Planlama</span>
        {planning && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-emerald-500" />}
      </a>
    </div>
  );
}
