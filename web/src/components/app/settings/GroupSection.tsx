// Settings slide-over for managing groups (workspaces), invite links, and type-level sync flags.
import type { GroupSyncFlags } from "@shared/types.ts";
import { Copy, LogOut, Plus, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, setStoredGroupId } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useConfirm } from "../ConfirmDialog";

export const SYNC_LABELS: { key: keyof GroupSyncFlags; label: string; hint: string }[] = [
  { key: "tasks", label: "Görevler ve backlog", hint: "Kişisel backlog görevlerin bu grubun haftalık planlamasında görünür." },
  { key: "habits", label: "Alışkanlıklar", hint: "Kişisel iyi ve kötü alışkanlıkların bu grubun takviminde görünür." },
  { key: "recurring", label: "Tekrarlayan sorumluluklar", hint: "Kişisel tekrarlayan görevlerin bu grupta da oluşur." },
  { key: "ordinary", label: "Günlük iş sabitleri", hint: "Kişisel günlük iş sabitlerin bu grupta da çıkar." },
  { key: "birthdays", label: "Doğum günleri", hint: "Kişisel doğum günleri bu grubun takviminde görünür." },
];

export function GroupSection() {
  const { state, reload, switchGroup } = useStore();
  const ask = useConfirm();
  const [newName, setNewName] = useState("");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shared = state.groups.find((g) => g.kind === "shared") ?? null;
  const priv = state.groups.find((g) => g.kind === "private") ?? null;
  const active = state.groups.find((g) => g.id === state.activeGroupId) ?? state.groups[0] ?? null;

  const removePrivate = async () => {
    if (!priv || !shared) return;
    const ok = await ask({
      title: "Kişisel alanı kapat ve sil?",
      description: "Yalnızca Kişisel alandaki özel görev, etkinlik ve alışkanlıklar silinir. Ortak gruptaki veriler korunur; istersen sonra yeniden açabilirsin.",
      confirmText: "Kapat ve sil",
      destructive: true,
    });
    if (!ok) return;
    const res = await api.del<{ activeGroupId: number }>("/api/groups/private");
    setStoredGroupId(res.activeGroupId);
    await reload();
    toast.success("Kişisel alan kapatıldı.");
  };

  const reopenPrivate = async () => {
    setBusy(true);
    try {
      await api.post("/api/groups/private");
      await reload();
      toast.success("Kişisel alan açıldı.");
    } finally {
      setBusy(false);
    }
  };

  const createShared = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!newName.trim() || busy) return;
    setBusy(true);
    try {
      await api.post("/api/groups", { name: newName.trim() });
      setNewName("");
      await reload();
      toast.success("Ortak grup oluşturuldu.");
    } finally {
      setBusy(false);
    }
  };

  const makeInvite = async () => {
    if (!shared) return;
    const r = await api.post<{ url: string }>(`/api/groups/${shared.id}/invites`);
    setInviteUrl(r.url);
  };

  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success("Davet linki kopyalandı."),
      () => toast.error("Kopyalanamadı."),
    );

  const toggleSync = async (key: keyof GroupSyncFlags, val: boolean) => {
    if (!shared) return;
    await api.patch(`/api/groups/${shared.id}/sync`, { sync: { [key]: val } });
    await reload();
  };

  const leave = async () => {
    if (!shared) return;
    const ok = await ask({
      title: `"${shared.name}" grubundan ayrıl?`,
      description: "Kişisel görevlerin ve alışkanlıkların Kişisel alanında kalır.",
      confirmText: "Ayrıl",
      destructive: true,
    });
    if (!ok) return;
    const res = await api.del<{ activeGroupId: number }>(`/api/groups/${shared.id}/leave`);
    setStoredGroupId(res.activeGroupId);
    await reload();
    toast.success("Gruptan ayrıldın.");
  };

  return (
    <div className="space-y-5">
      {/* Workspace switcher */}
      <div className="space-y-2 rounded-lg border bg-card p-4">
        <h3 className="text-sm font-medium">Çalışma alanların (en fazla 2)</h3>
        <p className="text-xs text-muted-foreground">Her kullanıcının 1 kişisel ve en fazla 1 ortak grubu olabilir.</p>
        <div className="space-y-1.5 pt-1">
          {state.groups.map((g) => (
            <div key={g.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{g.name}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {g.kind === "private" ? "Kişisel" : `Ortak · ${g.memberCount} kişi`}
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {active?.id === g.id ? (
                  <span className="text-xs font-medium text-emerald-600">Aktif</span>
                ) : (
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void switchGroup(g.id)}>
                    Geç
                  </Button>
                )}
                {g.kind === "private" && shared && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => void removePrivate()}
                    title="Kişisel alanı kapat ve sil"
                  >
                    <Trash2 className="size-3.5" /> Kapat
                  </Button>
                )}
              </div>
            </div>
          ))}
          {!priv && (
            <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => void reopenPrivate()}>
              <Plus className="size-4" /> Kişisel alan aç
            </Button>
          )}
        </div>
      </div>

      {/* Create shared group (if none) OR manage shared group */}
      {!shared ? (
        <form onSubmit={createShared} className="space-y-3 rounded-lg border bg-card p-4">
          <div>
            <h3 className="text-sm font-medium">Ortak grup oluştur</h3>
            <p className="text-xs text-muted-foreground">Partnerin veya ekibinle ortak hafta planlamak için bir grup aç.</p>
          </div>
          <div className="flex gap-2">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Örn. Bizim Ev, Proje Ekibi" className="h-9" />
            <Button type="submit" disabled={!newName.trim() || busy}>
              <Plus className="size-4" /> Oluştur
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">{shared.name} · Davet linki</h3>
                <p className="text-xs text-muted-foreground">Link 7 gün geçerlidir ve tek kullanımlıktır.</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void makeInvite()}>
                <UserPlus className="size-4" /> Davet linki oluştur
              </Button>
            </div>
            {inviteUrl && (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
                <code className="min-w-0 flex-1 truncate text-xs">{inviteUrl}</code>
                <Button size="sm" variant="secondary" onClick={() => copy(inviteUrl)}>
                  <Copy className="size-3.5" /> Kopyala
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border bg-card p-4">
            <div>
              <h3 className="text-sm font-medium">Kişisel veri paylaşımı ({shared.name})</h3>
              <p className="text-xs text-muted-foreground">
                Kapatılan türler bu gruba taşınmaz (izole proje/iş grubu gibi çalışır).
              </p>
            </div>
            <div className="divide-y pt-1">
              {SYNC_LABELS.map((item) => (
                <label key={item.key} className="flex cursor-pointer items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className="block text-xs text-muted-foreground">{item.hint}</span>
                  </span>
                  <Switch checked={shared.sync[item.key]} onCheckedChange={(v) => void toggleSync(item.key, v)} />
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void leave()}>
              <LogOut className="size-4" /> Gruptan ayrıl
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
