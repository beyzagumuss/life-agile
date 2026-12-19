// Group invite join page (/katil?token=...): shows group name, members, and type-level sync checkboxes.
import type { GroupInviteInfo, GroupSyncFlags } from "@shared/types.ts";
import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, ApiError, setStoredGroupId } from "@/lib/api";
import { SYNC_LABELS } from "./settings/GroupSection";

export default function JoinGroupPage() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [info, setInfo] = useState<GroupInviteInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState<GroupSyncFlags>({
    tasks: false,
    habits: false,
    recurring: false,
    ordinary: false,
    birthdays: false,
  });

  useEffect(() => {
    if (!token) {
      setError("Davet linki eksik.");
      return;
    }
    api
      .get<GroupInviteInfo>(`/api/groups/invite/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Davet geçersiz ya da süresi dolmuş."));
  }, [token]);

  const join = async () => {
    if (!info || busy) return;
    setBusy(true);
    try {
      const res = await api.post<{ group: { id: number } }>("/api/groups/join", { token, sync });
      setStoredGroupId(res.group.id);
      toast.success(`"${info.groupName}" grubuna katıldın.`);
      window.location.href = "/";
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Katılım başarısız.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-5 rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Users className="size-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold">{info ? `${info.groupName} grubuna katıl` : "Grup daveti"}</h1>
            {info && <p className="text-xs text-muted-foreground">Üyeler: {info.members.join(", ")}</p>}
          </div>
        </div>

        {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

        {info && (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium">Kişisel verilerinden hangileri bu gruba aktarılsın?</p>
              <p className="text-xs text-muted-foreground">
                Hiçbirini seçmezsen bu grup tamamen izole bir proje alanı olarak açılır. Sonradan Ayarlar'dan değiştirebilirsin.
              </p>
              <div className="divide-y rounded-lg border">
                {SYNC_LABELS.map((item) => (
                  <label key={item.key} className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{item.label}</span>
                      <span className="block text-xs text-muted-foreground">{item.hint}</span>
                    </span>
                    <Switch checked={sync[item.key]} onCheckedChange={(v) => setSync((s) => ({ ...s, [item.key]: v }))} />
                  </label>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" asChild>
                <a href="/">Vazgeç</a>
              </Button>
              <Button className="flex-1" disabled={busy} onClick={() => void join()}>
                Gruba katıl
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
