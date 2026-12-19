// Shared slide-over sub-screen and hub menu row for the Settings ("Ayarlar") page.
// Mobile (< md): covers the entire viewport. Desktop (md+): slides in covering everything except the sidebar.
import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SettingsSlideOver({
  title,
  icon,
  badge,
  onClose,
  children,
}: {
  title: string;
  icon?: ReactNode;
  badge?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[data-radix-popper-content-wrapper], [role=dialog][data-state=open], [role=alertdialog]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-right duration-200 ease-out md:left-[var(--sidebar-w,14rem)]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <Button type="button" variant="ghost" size="icon" className="size-8" onClick={onClose} aria-label="Geri">
          <ArrowLeft className="size-4" />
        </Button>
        {icon}
        <h2 className="text-base font-semibold">{title}</h2>
        {badge && <span className="text-xs text-muted-foreground">{badge}</span>}
        <Button type="button" variant="ghost" size="icon" className="ml-auto size-8" onClick={onClose} aria-label="Kapat">
          <X className="size-4" />
        </Button>
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-2xl space-y-5">{children}</div>
      </div>
    </div>
  );
}

export function SettingsMenuRow({
  icon,
  title,
  subtitle,
  extra,
  onClick,
  className,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: ReactNode;
  extra?: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/50", className)}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        {extra}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
