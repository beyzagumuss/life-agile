// Settings ("Ayarlar"): compact hub with slide-over sub-screens (full-screen on mobile, content-area on desktop).
import type { NotificationPrefs, UiFeatures } from "@shared/types.ts";
import { Archive, ArchiveRestore, Bell, BellOff, Cake, Download, KeyRound, LogOut, Plus, ShieldCheck, SlidersHorizontal, Sparkles, Tag, UserCog, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api";
import { usePwaInstall } from "@/lib/pwa";
import { useStore } from "@/lib/store";
import { UserAvatar } from "../common";
import { FeatureTogglesList } from "../OnboardingModal";
import { PeopleSection, SourceLink } from "./AccountSections";
import { AvatarEditor } from "./AvatarEditor";
import { BirthdaysContent, birthdayDaysLabel, daysUntilBirthday } from "./BirthdaysSection";
import { GroupSection } from "./GroupSection";
import { McpTokensSection } from "./McpTokensSection";
import { SettingsMenuRow, SettingsSlideOver } from "./SettingsSlideOver";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = window.matchMedia("(display-mode: standalone)").matches;

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1">
        <p className="text-sm">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

const BEDTIMES = ["21:00", "21:30", "22:00", "22:30", "23:00", "23:30"];

function NotificationsContent() {
  const { state } = useStore();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const supported = "serviceWorker" in navigator && "PushManager" in window;

  useEffect(() => {
    void api.get<NotificationPrefs>("/api/notification-prefs").then(setPrefs);
    if (supported) void navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then(setSub);
  }, [supported]);

  const update = async (patch: Partial<NotificationPrefs>) => {
    setPrefs((p) => (p ? { ...p, ...patch } : p));
    setPrefs(await api.put<NotificationPrefs>("/api/notification-prefs", patch));
  };

  const enable = async () => {
    if (!state.vapidPublicKey) return toast.error("Sunucuda push anahtarı yok.");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return toast.error("Bildirim izni verilmedi.");
    const reg = await navigator.serviceWorker.ready;
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(state.vapidPublicKey) });
    await api.post("/api/push/subscribe", s.toJSON());
    setSub(s);
    toast.success("Bildirimler bu cihazda açıldı.");
  };
  const disable = async () => {
    if (!sub) return;
    await api.post("/api/push/unsubscribe", { endpoint: sub.endpoint });
    await sub.unsubscribe();
    setSub(null);
  };
  const test = async () => {
    const r = await api.post<{ sent: number }>("/api/push/test");
    if (r.sent === 0) toast.error("Gönderilecek cihaz bulunamadı.");
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Push bildirimleri cihaz bazlıdır. Her telefonda ayrıca açın.</p>
      {!supported ? (
        <p className="text-sm text-muted-foreground">
          {isIos && !isStandalone
            ? "iPhone'da bildirim için önce Paylaş → Ana Ekrana Ekle ile uygulamayı yükleyin, sonra buradan açın."
            : "Bu tarayıcı push bildirimlerini desteklemiyor."}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {sub ? (
            <>
              <Button variant="outline" size="sm" onClick={disable}>
                <BellOff className="size-4" /> Bu cihazda kapat
              </Button>
              <Button variant="ghost" size="sm" onClick={test}>
                Test bildirimi gönder
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={enable}>
              <Bell className="size-4" /> Bu cihazda bildirimleri aç
            </Button>
          )}
        </div>
      )}
      {prefs && (
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <Row label="Planlama hatırlatması" hint="Pazar 20:00, planlama başlamadıysa.">
            <Switch checked={prefs.planningReminder} onCheckedChange={(v) => update({ planningReminder: v })} />
          </Row>
          <Row label="Günlük özet" hint="İlk saatli işten 15 dk önce; saatli iş yoksa 08:30. Gün boşsa da haber verir.">
            <Switch checked={prefs.dailySummary} onCheckedChange={(v) => update({ dailySummary: v })} />
          </Row>
          <Row label="Saatli görev hatırlatması">
            <Select value={String(prefs.taskReminderMin)} onValueChange={(v) => update({ taskReminderMin: Number(v) })}>
              <SelectTrigger size="sm" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Kapalı</SelectItem>
                {[5, 10, 15, 30, 60].map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m} dk önce
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row label="Partner görev atadığında">
            <Switch checked={prefs.partnerChanges} onCheckedChange={(v) => update({ partnerChanges: v })} />
          </Row>
          <Row label="Gün içi hatırlatmalar" hint="Uygulamayı 3 saattir açmadıysan; en çok 3 saatte bir (10:00–21:00).">
            <Switch checked={prefs.nudges} onCheckedChange={(v) => update({ nudges: v })} />
          </Row>
          <Row label="Akşam: günü kapat" hint="Yatma saatinden 30 dk önce. Bugünü işaretle ya da boş günü doldur.">
            <Select value={prefs.bedtime ?? "off"} onValueChange={(v) => update({ bedtime: v === "off" ? null : v })}>
              <SelectTrigger size="sm" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="off">Kapalı</SelectItem>
                {BEDTIMES.map((t) => (
                  <SelectItem key={t} value={t}>
                    Yatış {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
        </div>
      )}
    </div>
  );
}

interface CategoryIdea {
  name: string;
  reason: string;
  tasks: { id: number; title: string; categoryId: number | null }[];
}

const IDEA_COLORS = ["#0ea5e9", "#f97316", "#a855f7", "#14b8a6", "#eab308", "#ec4899"];

function CategoryIdeas() {
  const { state } = useStore();
  const [ideas, setIdeas] = useState<CategoryIdea[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setIdeas(await api.quietPost<CategoryIdea[]>("/api/categories/suggest", {}));
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? "Yapay zeka kategori önerisi yalnızca Premium hesaplarda açıktır."
          : e instanceof ApiError && e.message.includes("API_KEY")
            ? "Bu özellik için sunucuda OpenRouter veya Gemini anahtarı gerekli."
            : "Öneri alınamadı. Biraz sonra tekrar deneyin.",
      );
    } finally {
      setBusy(false);
    }
  };
  const drop = (name: string) => setIdeas((list) => list?.filter((i) => i.name !== name) ?? null);
  const [use, setUse] = useState<{ enabled: boolean; provider?: string | null; text: { used: number; limit: number }; embed: { used: number; limit: number } } | null>(null);
  useEffect(() => {
    void api.get<typeof use>("/api/suggest/usage").then(setUse).catch(() => {});
  }, [ideas]);
  const add = async (idea: CategoryIdea, move: boolean) => {
    const color = IDEA_COLORS[idea.name.length % IDEA_COLORS.length];
    const list = await api.post<{ id: number; name: string }[]>("/api/categories", { name: idea.name, color });
    const made = list.find((c) => c.name === idea.name);
    if (made && move) for (const t of idea.tasks) await api.patch(`/api/tasks/${t.id}`, { categoryId: made.id });
    toast.success(move ? `"${idea.name}" eklendi, ${idea.tasks.length} görev taşındı.` : `"${idea.name}" eklendi.`);
    drop(idea.name);
  };
  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || !state.isPremium} onClick={() => void load()}>
          <Sparkles className="size-4 text-amber-500" /> {busy ? "Görevlere bakılıyor…" : "Kategori öner"}
          {!state.isPremium && <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">Premium</span>}
        </Button>
        <span className="text-xs text-muted-foreground">Görevlerinize bakar, eksik olabilecek kategorileri önerir.</span>
      </div>
      {use?.enabled && (
        <p className="text-xs text-muted-foreground" title="Ücretsiz katman günlük sınırının altında kalır; sınıra gelince öneriler yerel yöntemle devam eder.">
          {use.provider === "openrouter" ? "OpenRouter" : "Gemini"} bugün: öneri {use.text.used}/{use.text.limit} · benzerlik {use.embed.used}/{use.embed.limit}
        </p>
      )}
      {error && <p className="text-xs text-muted-foreground">{error}</p>}
      {ideas?.length === 0 && <p className="text-xs text-muted-foreground">Şu anki kategoriler yeterli görünüyor.</p>}
      {ideas?.map((idea) => (
        <div key={idea.name} className="space-y-1.5 rounded-lg border p-2.5">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{idea.name}</p>
              <p className="text-xs text-muted-foreground">{idea.reason}</p>
            </div>
            <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => drop(idea.name)} aria-label="Yok say">
              <X className="size-4" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {idea.tasks.slice(0, 4).map((t) => `“${t.title}”`).join(", ")}
            {idea.tasks.length > 4 && ` ve ${idea.tasks.length - 4} görev daha`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="secondary" onClick={() => void add(idea, false)}>
              <Plus className="size-4" /> Ekle
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void add(idea, true)}>
              Ekle ve {idea.tasks.length} görevi taşı
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function CategoriesContent() {
  const { state } = useStore();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#64748b");
  const add = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api.post("/api/categories", { name, color });
    setName("");
  };
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Arşivlenen kategori yeni görevlerde görünmez, geçmiş veride kalır.</p>
      <div className="space-y-1.5">
        {state.categories.map((c) => (
          <div key={c.id} className="flex items-center gap-2">
            <input
              type="color"
              defaultValue={c.color}
              onBlur={(e) => e.target.value !== c.color && void api.patch(`/api/categories/${c.id}`, { color: e.target.value })}
              className="size-7 shrink-0 cursor-pointer rounded border bg-transparent"
              aria-label="Renk"
            />
            <Input
              defaultValue={c.name}
              className={c.archived ? "h-8 opacity-50" : "h-8"}
              onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && void api.patch(`/api/categories/${c.id}`, { name: e.target.value })}
            />
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              onClick={() => void api.patch(`/api/categories/${c.id}`, { archived: !c.archived })}
              aria-label={c.archived ? "Arşivden çıkar" : "Arşivle"}
            >
              {c.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
            </Button>
          </div>
        ))}
      </div>
      <form onSubmit={add} className="flex items-center gap-2 border-t pt-3">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="size-7 shrink-0 rounded border bg-transparent" aria-label="Renk" />
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yeni kategori" className="h-8" />
        <Button type="submit" size="sm" variant="secondary">
          <Plus className="size-4" /> Ekle
        </Button>
      </form>
      <CategoryIdeas />
    </div>
  );
}

type SubScreen = null | "account" | "features" | "categories" | "birthdays" | "notifications" | "groups" | "people" | "mcp" | "envAccess";

export default function SettingsPage() {
  const { state, dispatch } = useStore();
  const pwa = usePwaInstall();
  const [sub, setSub] = useState<SubScreen>(null);

  const updateFeatures = async (patch: Partial<UiFeatures>) => {
    const next = { ...state.uiFeatures, ...patch };
    dispatch({ type: "uiPrefs", uiFeatures: next, onboarded: state.onboarded });
    const res = await api.put<{ uiFeatures: UiFeatures; onboarded: boolean }>("/api/me/ui-prefs", { features: next });
    dispatch({ type: "uiPrefs", uiFeatures: res.uiFeatures, onboarded: res.onboarded });
  };
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("la.theme") ?? "system";
    } catch {
      return "system";
    }
  });
  const applyTheme = (t: string) => {
    setTheme(t);
    try {
      if (t === "system") localStorage.removeItem("la.theme");
      else localStorage.setItem("la.theme", t);
    } catch {}
    const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  };
  const logout = async () => {
    await api.post("/auth/logout").catch(() => {});
    window.location.href = "/giris";
  };

  const today = state.today || new Date().toISOString().slice(0, 10);
  const upcomingBirthdays = useMemo(
    () =>
      state.birthdays
        .map((b) => ({ b, until: daysUntilBirthday(b.month, b.day, today) }))
        .sort((a, b) => a.until - b.until)
        .slice(0, 3),
    [state.birthdays, today],
  );
  const activeCatCount = state.categories.filter((c) => !c.archived).length;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Top profile + quick toggles */}
      <section className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex items-center gap-3">
          <UserAvatar user={state.me ?? undefined} className="size-11" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{state.me?.name}</p>
            <p className="truncate text-xs text-muted-foreground">{state.me?.email}</p>
          </div>
          <Button variant="outline" size="sm" onClick={logout}>
            <LogOut className="size-4" /> Çıkış
          </Button>
        </div>
        <div className="space-y-3 border-t pt-3">
          <Row label="Tema">
            <Select value={theme} onValueChange={applyTheme}>
              <SelectTrigger size="sm" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">Sistem</SelectItem>
                <SelectItem value="light">Açık</SelectItem>
                <SelectItem value="dark">Koyu</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </div>
      </section>

      {/* Group 1: General & Calendar */}
      <div className="space-y-1.5">
        <p className="px-1 text-xs font-medium text-muted-foreground">Genel ve takvim</p>
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          <SettingsMenuRow
            icon={<UserCog className="size-4" />}
            title="Profil"
            subtitle="Profil fotoğrafı"
            onClick={() => setSub("account")}
          />
          <SettingsMenuRow
            icon={<SlidersHorizontal className="size-4" />}
            title="Özellikler"
            subtitle="Hangi modüllerin arayüzde görüneceğini seç"
            onClick={() => setSub("features")}
          />
          <SettingsMenuRow
            icon={<Tag className="size-4" />}
            title="Kategoriler"
            subtitle={`${activeCatCount} aktif kategori`}
            onClick={() => setSub("categories")}
          />
          {state.uiFeatures.birthdays && (
            <SettingsMenuRow
              icon={<Cake className="size-4 text-pink-500" />}
              title="Doğum günleri"
              subtitle={state.birthdays.length === 0 ? "Henüz eklenmedi" : `${state.birthdays.length} kişi`}
              extra={
                upcomingBirthdays.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {upcomingBirthdays.map(({ b, until }) => (
                      <span key={b.id} className="inline-flex items-center gap-1 rounded-full bg-pink-500/10 px-2 py-0.5 text-[11px] text-pink-700 dark:text-pink-300">
                        🎂 {b.name} · {birthdayDaysLabel(until)}
                      </span>
                    ))}
                  </div>
                )
              }
              onClick={() => setSub("birthdays")}
            />
          )}
          <SettingsMenuRow
            icon={<Bell className="size-4" />}
            title="Bildirimler"
            subtitle="Push bildirimleri ve gün içi hatırlatmalar"
            onClick={() => setSub("notifications")}
          />
        </div>
      </div>

      {/* Group 2: Team & Integrations */}
      <div className="space-y-1.5">
        <p className="px-1 text-xs font-medium text-muted-foreground">Ekip ve bağlantılar</p>
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          <SettingsMenuRow
            icon={<Users className="size-4" />}
            title="Gruplar ve senkronizasyon"
            subtitle={state.groups.map((g) => g.name).join(" · ") || "Kişisel ve ortak çalışma alanları"}
            onClick={() => setSub("groups")}
          />
          <SettingsMenuRow
            icon={<Users className="size-4" />}
            title="Kişiler ve davetler"
            subtitle={state.users.map((u) => u.name).join(", ")}
            onClick={() => setSub("people")}
          />
          {state.me?.isAdmin && state.envAccess && (
            <SettingsMenuRow
              icon={<ShieldCheck className="size-4" />}
              title="Erişim listesi (.env)"
              subtitle={`${state.envAccess.allowedEmails.length} izinli · ${state.envAccess.premiumEmails.length} Premium`}
              onClick={() => setSub("envAccess")}
            />
          )}
          <SettingsMenuRow
            icon={<KeyRound className="size-4" />}
            title="MCP erişimi"
            subtitle="Claude, Cursor ve Antigravity bağlantıları"
            onClick={() => setSub("mcp")}
          />
          <SettingsMenuRow
            icon={<Download className="size-4" />}
            title="Uygulamayı yükle (PWA)"
            subtitle={
              pwa.installed
                ? "Bu cihaza yüklü ✓"
                : pwa.canPrompt
                  ? "Ana ekrana veya masaüstüne uygulama olarak kur"
                  : pwa.isIos
                    ? "Safari'de Paylaş → Ana Ekrana Ekle"
                    : "Tarayıcı adres çubuğundan uygulama olarak kurabilirsin"
            }
            onClick={() => {
              if (pwa.installed) {
                toast.success("Lagile bu cihazda zaten yüklü.");
              } else if (pwa.canPrompt) {
                void pwa.promptInstall();
              } else if (pwa.isIos) {
                toast.info("iPhone/iPad'de Safari alt menüsündeki Paylaş simgesine dokunup 'Ana Ekrana Ekle'yi seç.");
              } else {
                toast.info("Tarayıcının adres çubuğundaki 'Yükle' simgesinden Lagile'i kurabilirsin.");
              }
            }}
          />
        </div>
      </div>

      <SourceLink />

      {/* Slide-over sub-screens */}
      {sub === "account" && (
        <SettingsSlideOver title="Profil" icon={<UserCog className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <div className="rounded-lg border bg-card p-4">
            <AvatarEditor />
          </div>
        </SettingsSlideOver>
      )}
      {sub === "features" && (
        <SettingsSlideOver title="Özellikler" icon={<SlidersHorizontal className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <p className="text-xs text-muted-foreground">
            Kapattığın özellikler yalnızca senin arayüzünden gizlenir; diğer kişilerin takvime eklediği kayıtları etkilemez.
          </p>
          <FeatureTogglesList value={state.uiFeatures} onChange={(p) => void updateFeatures(p)} />
        </SettingsSlideOver>
      )}
      {sub === "categories" && (
        <SettingsSlideOver title="Kategoriler" icon={<Tag className="size-4 text-muted-foreground" />} badge={`(${activeCatCount})`} onClose={() => setSub(null)}>
          <CategoriesContent />
        </SettingsSlideOver>
      )}
      {sub === "birthdays" && (
        <SettingsSlideOver
          title="Doğum günleri"
          icon={<Cake className="size-4 text-pink-500" />}
          badge={`(${state.birthdays.length})`}
          onClose={() => setSub(null)}
        >
          <BirthdaysContent />
        </SettingsSlideOver>
      )}
      {sub === "notifications" && (
        <SettingsSlideOver title="Bildirimler" icon={<Bell className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <NotificationsContent />
        </SettingsSlideOver>
      )}
      {sub === "groups" && (
        <SettingsSlideOver title="Gruplar ve senkronizasyon" icon={<Users className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <GroupSection />
        </SettingsSlideOver>
      )}
      {sub === "people" && (
        <SettingsSlideOver title="Kişiler ve davetler" icon={<Users className="size-4 text-muted-foreground" />} badge={`(${state.users.length})`} onClose={() => setSub(null)}>
          <PeopleSection embedded />
        </SettingsSlideOver>
      )}
      {sub === "mcp" && (
        <SettingsSlideOver title="MCP erişimi" icon={<KeyRound className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <McpTokensSection embedded />
        </SettingsSlideOver>
      )}
      {sub === "envAccess" && state.envAccess && (
        <SettingsSlideOver title="Erişim listesi (.env)" icon={<ShieldCheck className="size-4 text-muted-foreground" />} onClose={() => setSub(null)}>
          <p className="text-xs text-muted-foreground">
            Kaynak dosya sunucudaki <code>.env</code> dosyasıdır (<code>ALLOWED_EMAILS</code> ve <code>PREMIUM_EMAILS</code>). Vektör arama herkese açıktır; yapay zeka metin önerileri yalnızca Premium e-postalarda çalışır.
          </p>
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <h3 className="text-sm font-medium">İzinli e-postalar (ALLOWED_EMAILS)</h3>
            {state.envAccess.allowedEmails.length === 0 ? (
              <p className="text-xs text-muted-foreground">Tanımlı e-posta yok.</p>
            ) : (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {state.envAccess.allowedEmails.map((email) => (
                  <li key={email} className="font-mono">
                    {email}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <h3 className="text-sm font-medium">Premium AI e-postaları (PREMIUM_EMAILS)</h3>
            {state.envAccess.premiumEmails.length === 0 ? (
              <p className="text-xs text-muted-foreground">Henüz Premium e-posta tanımlanmadı.</p>
            ) : (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {state.envAccess.premiumEmails.map((email) => (
                  <li key={email} className="font-mono">
                    {email}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SettingsSlideOver>
      )}
    </div>
  );
}
