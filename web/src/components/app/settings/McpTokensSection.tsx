// Settings section for personal MCP API tokens. See openwiki/mcp.md.
import type { ApiToken } from "@shared/types.ts";
import { ChevronDown, ChevronRight, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/dates";
import { useConfirm } from "../ConfirmDialog";

export function McpTokensSection({ embedded = false }: { embedded?: boolean }) {
  const confirm = useConfirm();
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [showConfig, setShowConfig] = useState(false);

  const mcpUrl = `${window.location.origin}/mcp`;
  const load = () => void api.get<ApiToken[]>("/api/me/tokens").then(setTokens);

  useEffect(() => {
    load();
  }, []);

  const copy = (text: string, label = "Kopyalandı.") =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success(label),
      () => toast.error("Kopyalanamadı. Metni elle seç."),
    );

  const create = async (e: { preventDefault(): void; currentTarget: HTMLFormElement }) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const name = String(f.get("name") ?? "").trim();
    if (!name) return;
    try {
      const r = await api.post<{ item: ApiToken; token: string }>("/api/me/tokens", { name });
      setCreated({ name: r.item.name, token: r.token });
      form.reset();
      load();
      toast.success("MCP tokenı oluşturuldu.");
    } catch {}
  };

  const revoke = async (item: ApiToken) => {
    const ok = await confirm({
      title: `"${item.name}" tokenı iptal edilsin mi?`,
      description: "Bu tokenı kullanan MCP istemcileri artık bağlanamaz.",
      confirmText: "İptal et",
      cancelText: "Vazgeç",
    });
    if (!ok) return;
    await api.del(`/api/me/tokens/${item.id}`);
    if (created?.name === item.name) setCreated(null);
    load();
    toast.success("Token iptal edildi.");
  };

  const sampleConfig = JSON.stringify(
    {
      mcpServers: {
        "life-agile": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${created?.token ?? "<TOKEN>"}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <section className={embedded ? "space-y-4" : "space-y-3 rounded-lg border p-4"}>
      <div>
        {!embedded && (
          <h3 className="flex items-center gap-1.5 font-medium">
            <KeyRound className="size-4" /> MCP Erişimi
          </h3>
        )}
        <p className="text-xs text-muted-foreground">
          Claude, Cursor veya Antigravity gibi istemciler bu uç üzerinden görev, takvim, alışkanlık ve hafta verilerine erişir. Kalıcı silme ve hafta kapatma kapalıdır.
        </p>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">MCP adresi</p>
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
          <code className="min-w-0 flex-1 truncate text-xs">{mcpUrl}</code>
          <Button type="button" size="sm" variant="secondary" onClick={() => copy(mcpUrl, "MCP adresi kopyalandı.")}>
            <Copy className="size-3.5" /> Kopyala
          </Button>
        </div>
      </div>

      <form onSubmit={create} className="flex gap-2">
        <Input name="name" placeholder="Örn. Claude Desktop, Cursor" required maxLength={60} />
        <Button type="submit" size="sm" className="h-9 shrink-0">
          <Plus className="size-4" /> Token oluştur
        </Button>
      </form>

      {created && (
        <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
          <p className="text-xs font-medium">
            “{created.name}” oluşturuldu. Bu token bir daha gösterilmez.
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-background/80 px-2 py-1 text-xs">{created.token}</code>
            <Button type="button" size="sm" variant="secondary" onClick={() => copy(created.token, "Token kopyalandı.")}>
              <Copy className="size-3.5" /> Kopyala
            </Button>
          </div>
        </div>
      )}

      {tokens.length > 0 ? (
        <div className="space-y-1.5 border-t pt-2">
          <p className="text-xs text-muted-foreground">Aktif tokenlar</p>
          {tokens.map((t) => (
            <div key={t.id} className="flex items-center gap-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {t.name}{" "}
                  <code className="ml-1 rounded bg-muted px-1 py-0.5 text-xs font-normal text-muted-foreground">
                    {t.prefix}…
                  </code>
                </p>
                <p className="text-xs text-muted-foreground">
                  Oluşturma: {shortDate(t.createdAt.slice(0, 10))} · Son kullanım:{" "}
                  {t.lastUsedAt ? shortDate(t.lastUsedAt.slice(0, 10)) : "Henüz kullanılmadı"}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                aria-label="Tokenı iptal et"
                onClick={() => void revoke(t)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Henüz aktif token yok.</p>
      )}

      <div className="border-t pt-2">
        <button
          type="button"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setShowConfig(!showConfig)}
        >
          {showConfig ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          Örnek istemci ayarı (JSON)
        </button>
        {showConfig && (
          <div className="mt-2 space-y-1.5">
            <pre className="overflow-x-auto rounded-md border bg-muted/40 p-2.5 text-xs">{sampleConfig}</pre>
            <Button type="button" size="sm" variant="outline" onClick={() => copy(sampleConfig, "JSON kopyalandı.")}>
              <Copy className="size-3.5" /> JSON kopyala
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
