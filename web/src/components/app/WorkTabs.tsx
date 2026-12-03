// Header tab groups: one main navigation item opens a group, its pages are tabs in the header, with a Planlama button.
// Groups: "work" (Bugün, Takvim, Board; Planlama belongs here) and "backlog" (Backlog, Epikler).
// Each main item opens the view of its group used last on this device. See openwiki/architecture.md (Navigation).
import { Users } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const TAB_GROUPS = {
  work: [
    { page: "today", href: "/bugun", label: "Bugün" },
    { page: "calendar", href: "/takvim", label: "Takvim" },
    { page: "board", href: "/board", label: "Board" },
  ],
  backlog: [
    { page: "backlog", href: "/backlog", label: "Backlog" },
    { page: "epics", href: "/epikler", label: "Epikler" },
  ],
} as const;

export type TabGroup = keyof typeof TAB_GROUPS;

/** The group a page belongs to (the planning page belongs to "work"), or null. */
export function groupOf(page: string): TabGroup | null {
  if (page === "planning") return "work";
  for (const g of Object.keys(TAB_GROUPS) as TabGroup[]) if (TAB_GROUPS[g].some((v) => v.page === page)) return g;
  return null;
}

const lastKey = (g: TabGroup) => (g === "work" ? "la.workPage" : `la.${g}Page`);

/** Link of a main navigation item: the view of the group used last on this device, else its first view. */
export function groupHref(g: TabGroup): string {
  const views = TAB_GROUPS[g];
  try {
    const last = localStorage.getItem(lastKey(g));
    const v = views.find((x) => x.page === last);
    if (v) return v.href;
  } catch {}
  return g === "work" ? "/" : views[0].href;
}

/** Remembers the current view, so the main item of its group opens it next time. */
export function rememberGroupPage(page: string): void {
  const g = groupOf(page);
  if (!g || page === "planning") return;
  try {
    localStorage.setItem(lastKey(g), page);
  } catch {}
}

export function GroupTabs({ group, page }: { group: TabGroup; page: string }) {
  const { state } = useStore();
  const planning = !!state.plannedSprint?.planningStep;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <nav className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" aria-label="Görünümler">
        {TAB_GROUPS[group].map((v) => (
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
