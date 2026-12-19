// Detail panel: tasks, forms and epics open here instead of a popup. See openwiki/architecture.md (UI layout).
// ≥1280 px: fixed column right of the page (the page stays usable). 768–1279 px: slides over the page from the right.
// <768 px: full screen. Closing (also the browser back button) returns to the same place.
import { ArrowLeft, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PanelContent =
  | { kind: "task"; id: number; blockId?: number }
  | { kind: "newTask"; draft: Record<string, unknown> }
  | { kind: "event"; draft: Record<string, unknown> & { date: string } }
  | { kind: "ordinary"; draft: Record<string, unknown> & { date: string } }
  | { kind: "habit"; draft: Record<string, unknown> & { date: string } }
  | { kind: "epic"; id: number };

const LABEL: Record<PanelContent["kind"], string> = {
  task: "Görev",
  newTask: "Yeni görev",
  event: "Etkinlik",
  ordinary: "Günlük iş",
  habit: "Alışkanlık",
  epic: "Epik",
};

interface PanelApi {
  /** Top of the stack, or null when closed. */
  current: PanelContent | null;
  depth: number;
  /** Shows the content (replaces what is open). */
  open: (c: PanelContent) => void;
  /** Shows the content on top; the back arrow returns to the one below. */
  push: (c: PanelContent) => void;
  back: () => void;
  close: () => void;
}

const Ctx = createContext<PanelApi | null>(null);

export function usePanel(): PanelApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePanel outside PanelProvider");
  return v;
}

export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const q = window.matchMedia(query);
    const on = () => setM(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [query]);
  return m;
}

/** URL of the page with ?task= or ?epic= for the shown content (deep link), other panel params removed. */
function urlFor(c: PanelContent | null): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("task");
  url.searchParams.delete("epic");
  if (c?.kind === "task") url.searchParams.set("task", String(c.id));
  if (c?.kind === "epic") url.searchParams.set("epic", String(c.id));
  return url.pathname + url.search + url.hash;
}

function fromUrl(): PanelContent | null {
  const p = new URLSearchParams(window.location.search);
  const task = Number(p.get("task"));
  if (task > 0) return { kind: "task", id: task };
  const epic = Number(p.get("epic"));
  if (epic > 0) return { kind: "epic", id: epic };
  return null;
}

export function PanelProvider({ children, onChange }: { children: ReactNode; onChange?: (c: PanelContent | null) => void }) {
  const [stack, setStack] = useState<PanelContent[]>(() => {
    const c = fromUrl();
    return c ? [c] : [];
  });
  // True when opening the panel added a history entry, so closing goes back (the phone back button closes too).
  const pushed = useRef(false);
  const current = stack.at(-1) ?? null;

  useEffect(() => {
    const onPop = () => {
      if (pushed.current) {
        pushed.current = false;
        setStack([]);
        // The entry below may still carry ?task= (a deep link): drop it so a reload does not reopen the panel.
        window.history.replaceState(window.history.state, "", urlFor(null));
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Keep the URL in step with the shown content.
  const sync = (next: PanelContent[]) => {
    const top = next.at(-1) ?? null;
    if (top && !pushed.current) {
      window.history.pushState({ laPanel: true }, "", urlFor(top));
      pushed.current = true;
    } else {
      window.history.replaceState(window.history.state, "", urlFor(top));
    }
  };

  const open = useCallback((c: PanelContent) => {
    setStack([c]);
    sync([c]);
  }, []);
  const push = useCallback((c: PanelContent) => {
    setStack((s) => {
      const next = [...s, c];
      sync(next);
      return next;
    });
  }, []);
  const back = useCallback(() => {
    setStack((s) => {
      const next = s.slice(0, -1);
      if (next.length) window.history.replaceState(window.history.state, "", urlFor(next.at(-1)!));
      return next.length ? next : s;
    });
  }, []);
  const close = useCallback(() => {
    if (pushed.current) {
      window.history.back(); // popstate clears the stack
    } else {
      window.history.replaceState(window.history.state, "", urlFor(null));
      setStack([]);
    }
  }, []);

  useEffect(() => onChange?.(current), [current]);

  const value = useMemo(() => ({ current, depth: stack.length, open, push, back, close }), [current, stack.length, open, push, back, close]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The panel frame. `render` draws the content of the top item. */
export function DetailPanel({ render }: { render: (c: PanelContent, close: () => void) => ReactNode }) {
  const { current, depth, back, close } = usePanel();
  const wide = useMedia("(min-width: 1280px)");
  const mid = useMedia("(min-width: 768px)");

  // Escape closes, unless a menu, picker or dialog above the panel is open (it closes first).
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[data-radix-popper-content-wrapper], [role=dialog][data-state=open], [role=alertdialog]")) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [current, close]);

  // Overlay sizes: the page under the panel does not scroll.
  useEffect(() => {
    if (!current || wide) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [current, wide]);

  if (!current) return null;
  const key = `${current.kind}:${"id" in current ? current.id : JSON.stringify(current.draft)}:${depth}`;
  const frame = (
    <div
      className={cn(
        "flex flex-col bg-background",
        // Wide: a column that grows with the screen (28rem at 1280 px, 30% of the width, max 48rem). It opens by
        // growing from zero width (the page slides aside); the content keeps its final width meanwhile.
        wide && "detail-column sticky top-0 h-dvh shrink-0 overflow-hidden border-l",
        !wide && mid && "fixed inset-y-0 right-0 z-40 w-[min(28rem,92vw)] border-l shadow-2xl animate-in slide-in-from-right duration-200 ease-out",
        !mid && "fixed inset-0 z-40 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-right duration-200 ease-out",
      )}
      role="complementary"
      aria-label={LABEL[current.kind]}
    >
      <div className={cn("flex min-h-0 flex-1 flex-col", wide && "w-[var(--detail-w)]")}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        {depth > 1 ? (
          <Button variant="ghost" size="icon" className="size-8" onClick={back} aria-label="Geri">
            <ArrowLeft className="size-4" />
          </Button>
        ) : (
          !mid && (
            <Button variant="ghost" size="icon" className="size-8" onClick={close} aria-label="Kapat">
              <ArrowLeft className="size-4" />
            </Button>
          )
        )}
        <span className="px-1 text-xs font-medium text-muted-foreground">{LABEL[current.kind]}</span>
        <Button variant="ghost" size="icon" className="ml-auto size-8" onClick={close} aria-label="Kapat">
          <X className="size-4" />
        </Button>
      </div>
      <div key={key} className="thin-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {render(current, close)}
      </div>
      </div>
    </div>
  );
  if (wide) return frame;
  return (
    <>
      {mid && <div className="fixed inset-0 z-40 bg-black/30 animate-in fade-in duration-200" onClick={close} aria-hidden />}
      {frame}
    </>
  );
}

/** Header parts for panel content (Radix dialog titles need a dialog root). */
export function PanelHeader({ className, ...p }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-2 text-left", className)} {...p} />;
}
export function PanelTitle({ className, ...p }: React.ComponentProps<"h2">) {
  return <h2 className={cn("text-lg leading-none font-semibold", className)} {...p} />;
}
export function PanelDescription({ className, ...p }: React.ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...p} />;
}
export function PanelFooter({ className, ...p }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...p} />;
}
