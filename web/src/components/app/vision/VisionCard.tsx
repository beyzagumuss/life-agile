// Draggable, resizable canvas cards for Vision Board: notes, photos, and Epic cards.
import type { Epic, EpicSummary, VisionItem } from "@shared/types.ts";
import { ArrowUpRight, Check, GripHorizontal, Link2, Palette, Plus, Trash2, Unlink, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { EpicMark, EpicTag } from "../common";
import { usePanel } from "../DetailPanel";
import { COLORS as EPIC_COLORS, ProgressBar } from "../epics/EpicDetail";

export const NOTE_TINTS: { key: string; label: string; bg: string; swatch: string }[] = [
  { key: "", label: "Varsayılan", bg: "bg-card", swatch: "bg-background border" },
  { key: "amber", label: "Sarı", bg: "bg-amber-50 dark:bg-amber-950/40", swatch: "bg-amber-300" },
  { key: "emerald", label: "Yeşil", bg: "bg-emerald-50 dark:bg-emerald-950/40", swatch: "bg-emerald-300" },
  { key: "sky", label: "Mavi", bg: "bg-sky-50 dark:bg-sky-950/40", swatch: "bg-sky-300" },
  { key: "rose", label: "Pembe", bg: "bg-rose-50 dark:bg-rose-950/40", swatch: "bg-rose-300" },
  { key: "violet", label: "Mor", bg: "bg-violet-50 dark:bg-violet-950/40", swatch: "bg-violet-300" },
];

function tintClass(color: string): string {
  return NOTE_TINTS.find((t) => t.key === color)?.bg ?? "bg-card";
}

interface VisionCardProps {
  item: VisionItem;
  epicSummary?: EpicSummary;
  selected: boolean;
  onSelect: () => void;
  onDragStart: (e: React.PointerEvent) => void;
  onResizeStart: (e: React.PointerEvent) => void;
  onPatch: (patch: Partial<VisionItem>) => void;
  onDelete: () => void;
  onCreateEpicFromItem: (title: string, color: string) => Promise<void>;
}

/** Popover on a note or photo card to link an existing Epic or create a new Epic directly from the vision item. */
function LinkEpicPopover({
  item,
  epics,
  onSelectEpic,
  onCreateEpic,
}: {
  item: VisionItem;
  epics: Epic[];
  onSelectEpic: (epicId: number | null) => void;
  onCreateEpic: (title: string, color: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState(EPIC_COLORS[0]);
  const [busy, setBusy] = useState(false);

  const openEpics = epics.filter((e) => e.status === "open" || e.id === item.epicId);

  const openCreate = () => {
    setTitle(item.title.trim() || item.body.trim().slice(0, 60));
    setCreating(true);
  };

  const submitCreate = async () => {
    const clean = title.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      await onCreateEpic(clean, color);
      setCreating(false);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setCreating(false);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          title="Epike bağla veya epik oluştur"
          className={cn(
            "flex size-6 items-center justify-center rounded hover:bg-accent",
            item.epicId ? "text-primary" : "text-muted-foreground",
          )}
        >
          <Link2 className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1.5" onPointerDown={(e) => e.stopPropagation()}>
        {creating ? (
          <div className="space-y-2 p-1">
            <p className="text-xs font-medium">Bu vizyondan epik oluştur</p>
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submitCreate()}
              placeholder="Epik adı"
              className="h-8 text-sm"
            />
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                {EPIC_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={cn("size-4 rounded-sm", color === c && "scale-110 ring-2 ring-foreground ring-offset-1")}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={!title.trim() || busy} onClick={() => void submitCreate()}>
                Oluştur
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-0.5">
            {item.epicId != null && (
              <button
                type="button"
                onClick={() => {
                  onSelectEpic(null);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent"
              >
                <Unlink className="size-3.5" /> Epik bağlantısını kaldır
              </button>
            )}
            {openEpics.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  onSelectEpic(e.id);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent"
              >
                <EpicMark epic={e} />
                <span className="min-w-0 flex-1 truncate">{e.title}</span>
                {item.epicId === e.id && <Check className="size-3.5 text-muted-foreground" />}
              </button>
            ))}
            <div className="my-1 border-t" />
            <button
              type="button"
              onClick={openCreate}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent"
            >
              <Plus className="size-3.5" /> Bu vizyondan epik oluştur
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function VisionCard({
  item,
  epicSummary,
  selected,
  onSelect,
  onDragStart,
  onResizeStart,
  onPatch,
  onDelete,
  onCreateEpicFromItem,
}: VisionCardProps) {
  const { state } = useStore();
  const panel = usePanel();
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);

  useEffect(() => setTitle(item.title), [item.title]);
  useEffect(() => setBody(item.body), [item.body]);

  const linkedEpic = item.epicId ? state.epics.find((e) => e.id === item.epicId) : undefined;
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  const saveText = () => {
    const patch: Partial<VisionItem> = {};
    if (title !== item.title) patch.title = title;
    if (body !== item.body) patch.body = body;
    if (Object.keys(patch).length > 0) onPatch(patch);
  };

  if (item.kind === "epic") {
    const epic = epicSummary ?? linkedEpic;
    return (
      <div
        onPointerDown={(e) => {
          onSelect();
          onDragStart(e);
        }}
        style={{
          left: item.x,
          top: item.y,
          width: item.w,
          height: item.h,
          zIndex: item.zIndex,
          borderLeft: epic ? `4px solid ${epic.color}` : undefined,
        }}
        className={cn(
          "group absolute flex cursor-grab flex-col rounded-xl border bg-card shadow-sm select-none active:cursor-grabbing",
          selected && "ring-2 ring-primary/60 shadow-md",
        )}
      >
        <div className="flex items-center gap-1 border-b px-2.5 py-1.5">
          <GripHorizontal className="size-3.5 shrink-0 text-muted-foreground/60" />
          <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Epik</span>
          <div className="ml-auto flex items-center gap-0.5">
            {epic && (
              <button
                type="button"
                onPointerDown={stop}
                onClick={() => panel.open({ kind: "epic", id: epic.id })}
                title="Epik detayını aç"
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ArrowUpRight className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              onPointerDown={stop}
              onClick={onDelete}
              title="Panodan kaldır (epik silinmez)"
              className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-accent hover:text-destructive"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-3">
          {epic ? (
            <>
              <button
                type="button"
                onPointerDown={stop}
                onClick={() => panel.open({ kind: "epic", id: epic.id })}
                className="text-left hover:underline"
              >
                <p className="line-clamp-2 text-sm font-semibold">{epic.title}</p>
                {epic.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{epic.description}</p>}
              </button>
              {epicSummary && <ProgressBar e={epicSummary} />}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Epik bulunamadı.</p>
          )}
        </div>
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            onResizeStart(e);
          }}
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
          aria-hidden
        />
      </div>
    );
  }

  if (item.kind === "image") {
    return (
      <div
        onPointerDown={(e) => {
          onSelect();
          onDragStart(e);
        }}
        style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.zIndex }}
        className={cn(
          "group absolute flex cursor-grab flex-col overflow-hidden rounded-xl border bg-card shadow-sm select-none active:cursor-grabbing",
          selected && "ring-2 ring-primary/60 shadow-md",
        )}
      >
        <div className="relative min-h-0 flex-1 bg-muted/40">
          {item.imageUrl && (
            <img src={item.imageUrl} alt={title || "Vision fotoğrafı"} draggable={false} className="size-full object-cover" />
          )}
          <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-md bg-background/85 p-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover:opacity-100">
            <LinkEpicPopover
              item={item}
              epics={state.epics}
              onSelectEpic={(epicId) => onPatch({ epicId })}
              onCreateEpic={onCreateEpicFromItem}
            />
            <button
              type="button"
              onPointerDown={stop}
              onClick={onDelete}
              title="Sil"
              className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
          {linkedEpic && (
            <div className="absolute bottom-1.5 left-1.5 rounded bg-background/85 p-0.5 backdrop-blur-xs">
              <EpicTag epic={linkedEpic} compact />
            </div>
          )}
        </div>
        <div className="border-t bg-card px-2 py-1" onPointerDown={stop}>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveText}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur(), saveText())}
            placeholder="Not / başlık ekle…"
            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/60"
          />
        </div>
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            onResizeStart(e);
          }}
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
          aria-hidden
        />
      </div>
    );
  }

  // Note card
  return (
    <div
      onPointerDown={(e) => {
        onSelect();
        onDragStart(e);
      }}
      style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.zIndex }}
      className={cn(
        "group absolute flex cursor-grab flex-col rounded-xl border shadow-sm select-none active:cursor-grabbing",
        tintClass(item.color),
        selected && "ring-2 ring-primary/60 shadow-md",
      )}
    >
      <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1">
        <GripHorizontal className="size-3.5 shrink-0 text-muted-foreground/60" />
        {linkedEpic && <EpicTag epic={linkedEpic} compact />}
        <div className="ml-auto flex items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                onPointerDown={stop}
                title="Renk"
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent"
              >
                <Palette className="size-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-auto gap-1.5 p-2" onPointerDown={stop}>
              {NOTE_TINTS.map((t) => (
                <button
                  key={t.key || "default"}
                  type="button"
                  onClick={() => onPatch({ color: t.key })}
                  title={t.label}
                  className={cn("size-5 rounded-full", t.swatch, item.color === t.key && "ring-2 ring-foreground ring-offset-1")}
                />
              ))}
            </PopoverContent>
          </Popover>
          <LinkEpicPopover
            item={item}
            epics={state.epics}
            onSelectEpic={(epicId) => onPatch({ epicId })}
            onCreateEpic={onCreateEpicFromItem}
          />
          <button
            type="button"
            onPointerDown={stop}
            onClick={onDelete}
            title="Sil"
            className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 p-2.5" onPointerDown={stop}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveText}
          placeholder="Başlık…"
          className="w-full bg-transparent text-sm font-semibold outline-none placeholder:text-muted-foreground/50"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onBlur={saveText}
          placeholder="Hedefini, fikrini ya da notunu yaz…"
          className="min-h-0 w-full flex-1 resize-none bg-transparent text-xs leading-relaxed outline-none placeholder:text-muted-foreground/50"
        />
      </div>
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onResizeStart(e);
        }}
        className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
        aria-hidden
      />
    </div>
  );
}
