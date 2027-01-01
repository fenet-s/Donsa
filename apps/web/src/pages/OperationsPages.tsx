import { useEffect, useState } from "react";
import { getDictionary, type Language } from "@donsa/shared";
import { apiRequest } from "../lib/api";
import { Card, DonsaLogo, MetricCard, StatusBadge } from "../components/UiPrimitives";
import type { AnalyticsPayload } from "./DashboardOverview";
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Package,
  Phone,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  UserPlus,
} from "lucide-react";

export function ReportsPage({ analytics, lang }: { analytics: AnalyticsPayload | null; lang: Language }) {
  const dict = getDictionary(lang);
  if (!analytics) return <div className="p-4 text-sm">{dict.common.loading}</div>;
  const { financials, rates, bestSellingProducts } = analytics;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#D6A54B]/50 bg-[#FAF2DF] p-3.5 text-xs font-medium text-[#222A26]">
        {dict.orders.expectedVsActualNote}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={dict.orders.orderValue} value={`${financials.orderValueEtb.toLocaleString()} ${dict.common.etb}`} />
        <MetricCard label={dict.orders.confirmedValue} value={`${financials.confirmedSalesEtb.toLocaleString()} ${dict.common.etb}`} />
        <MetricCard label={dict.orders.completedValue} value={`${financials.completedSalesEtb.toLocaleString()} ${dict.common.etb}`} tone="forest" />
        <MetricCard label={dict.orders.paidValue} value={`${financials.paymentsReceivedEtb.toLocaleString()} ${dict.common.etb}`} tone="gold" />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <MetricCard label="Retail Stock Valuation" value={`${financials.stockValuationRetailEtb.toLocaleString()} ${dict.common.etb}`} />
        <MetricCard label="Cost Stock Valuation" value={`${financials.stockValuationCostEtb.toLocaleString()} ${dict.common.etb}`} />
        <MetricCard label="Order Completion / Cancel" value={`${rates.completionRatePct}% / ${rates.cancellationRatePct}%`} />
      </div>

      <Card title="Best-Selling Products (Completed Sales)">
        {bestSellingProducts.length === 0 ? (
          <p className="text-xs text-[#222A26]/65">{dict.common.noData}</p>
        ) : (
          <div className="divide-y divide-[#ECEAE0]">
            {bestSellingProducts.map((p) => (
              <div key={p.productId} className="py-2.5 flex items-center justify-between text-sm">
                <span className="font-semibold text-[#123D32]">{p.name}</span>
                <span>
                  {p.units} sold · <strong>{p.revenueEtb.toLocaleString()} {dict.common.etb}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function StaffPage({ lang }: { lang: Language }) {
  const dict = getDictionary(lang);
  const [staff, setStaff] = useState<Array<{
    membershipId: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    roleName: string;
    status: string;
  }>>([]);
  const [roleName, setRoleName] = useState<"manager" | "inventory_staff" | "sales_staff" | "viewer">("sales_staff");
  const [inviteOut, setInviteOut] = useState<string | null>(null);
  const [acceptToken, setAcceptToken] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    setStaff(await apiRequest("/staff"));
  }

  useEffect(() => {
    void load();
  }, []);

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiRequest<{ inviteToken: string }>("/staff/invites", {
        method: "POST",
        body: JSON.stringify({ roleName }),
      });
      setInviteOut(res.inviteToken);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not create invite");
    }
  }

  async function acceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiRequest("/staff/invites/accept", {
        method: "POST",
        body: JSON.stringify({ inviteToken: acceptToken }),
      });
      setAcceptToken("");
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Invalid invite");
    }
  }

  return (
    <div className="space-y-4">
      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{err}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Invite Staff Member">
          <form onSubmit={createInvite} className="flex flex-wrap gap-2">
            <select
              value={roleName}
              onChange={(e) => setRoleName(e.target.value as typeof roleName)}
              className="flex-1 min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            >
              <option value="manager">Manager</option>
              <option value="inventory_staff">Inventory Staff</option>
              <option value="sales_staff">Sales Staff</option>
              <option value="viewer">Viewer</option>
            </select>
            <button type="submit" className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4] inline-flex items-center gap-1.5">
              <UserPlus className="h-4 w-4" /> Generate Token
            </button>
          </form>
          {inviteOut && (
            <div className="mt-3 rounded-xl bg-[#FAF2DF] border border-[#D6A54B] p-3 text-xs flex items-center justify-between gap-2">
              <span className="font-mono break-all">{inviteOut}</span>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(inviteOut)}
                className="shrink-0 font-semibold text-[#123D32] inline-flex items-center gap-1"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
          )}
        </Card>

        <Card title="Join Another Business with Invite Token">
          <form onSubmit={acceptInvite} className="flex gap-2">
            <input
              required
              value={acceptToken}
              onChange={(e) => setAcceptToken(e.target.value)}
              placeholder="Paste invite token"
              className="flex-1 min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] px-4 text-xs font-semibold text-white">
              Join
            </button>
          </form>
        </Card>
      </div>

      <Card title={dict.nav.staff}>
        <div className="divide-y divide-[#ECEAE0]">
          {staff.map((m) => (
            <div key={m.membershipId} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <div className="font-semibold text-[#123D32]">{m.fullName}</div>
                <div className="text-xs text-[#222A26]/65">{m.email || m.phone || "Telegram User"}</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-[#E6F2EA] px-2.5 py-1 text-xs font-semibold text-[#123D32] capitalize">
                  {m.roleName.replace(/_/g, " ")}
                </span>
                <StatusBadge status={m.status} />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function SettingsPage({
  lang,
  onChanged,
  onOpenStorefront,
  onOpenMarket,
}: {
  lang: Language;
  onChanged: () => void;
  onOpenStorefront: (slug: string) => void;
  onOpenMarket: () => void;
}) {
  const dict = getDictionary(lang);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [botUsername, setBotUsername] = useState("DonsaMarketBot");
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [telegramHandle, setTelegramHandle] = useState("");
  const [storefrontPublished, setStorefrontPublished] = useState(false);
  const [listInDirectory, setListInDirectory] = useState(false);
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.85);
  const [lowStockDefault, setLowStockDefault] = useState(3);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void apiRequest<{
      botUsername?: string;
      business: {
        name: string;
        slug: string;
        description: string | null;
        phone: string | null;
        telegramHandle: string | null;
        storefrontPublished: boolean;
        listInDirectory?: boolean;
      };
      settings: { confidenceThreshold: number; lowStockDefaultThreshold: number };
    }>("/businesses/current").then((res) => {
      if (res.botUsername) setBotUsername(res.botUsername);
      setName(res.business.name);
      setSlug(res.business.slug);
      setDescription(res.business.description ?? "");
      setPhone(res.business.phone ?? "");
      setTelegramHandle(res.business.telegramHandle ?? "");
      setStorefrontPublished(res.business.storefrontPublished);
      setListInDirectory(Boolean(res.business.listInDirectory));
      setConfidenceThreshold(res.settings.confidenceThreshold);
      setLowStockDefault(res.settings.lowStockDefaultThreshold);
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    await apiRequest("/businesses/current", {
      method: "PATCH",
      body: JSON.stringify({
        name,
        description,
        phone,
        telegramHandle,
        storefrontPublished,
        listInDirectory,
        settings: {
          confidenceThreshold: Number(confidenceThreshold),
          lowStockDefaultThreshold: Number(lowStockDefault),
        },
      }),
    });
    setSaved(true);
    onChanged();
  }

  const tgDeepLink = `https://t.me/${botUsername}?start=${slug}`;

  return (
    <Card title={dict.nav.settings}>
      <form onSubmit={save} className="space-y-4 max-w-2xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#123D32] mb-1">Business Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#123D32] mb-1">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#123D32] mb-1">Public Storefront Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] p-3 text-sm"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-[#123D32] mb-1">Telegram @handle</label>
            <input
              value={telegramHandle}
              onChange={(e) => setTelegramHandle(e.target.value)}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#123D32] mb-1">Confidence Threshold</label>
            <input
              type="number"
              step="0.05"
              min="0.5"
              max="0.99"
              value={confidenceThreshold}
              onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#123D32] mb-1">Default Low-Stock Alert</label>
            <input
              type="number"
              min="0"
              value={lowStockDefault}
              onChange={(e) => setLowStockDefault(Number(e.target.value))}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
          </div>
        </div>

        <div className="rounded-xl bg-[#FAF2DF] border border-[#D6A54B]/50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#123D32]">
              <input
                type="checkbox"
                checked={storefrontPublished}
                onChange={(e) => setStorefrontPublished(e.target.checked)}
              />
              Publish Public Storefront ({slug})
            </label>
            {slug && storefrontPublished && (
              <button
                type="button"
                onClick={() => onOpenStorefront(slug)}
                className="text-xs font-bold text-[#28785A] inline-flex items-center gap-1 hover:underline"
              >
                Preview Storefront <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#123D32]">
              <input
                type="checkbox"
                checked={listInDirectory}
                onChange={(e) => setListInDirectory(e.target.checked)}
              />
              List my shop in Donsa Market directory
            </label>
            <button
              type="button"
              onClick={onOpenMarket}
              className="text-xs font-bold text-[#123D32] inline-flex items-center gap-1 hover:underline"
            >
              Browse Donsa Market <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>

          {slug && (
            <div className="rounded-lg bg-white border border-[#E4E2D8] px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="truncate">
                <span className="text-[#222A26]/65">Buyer Telegram Link: </span>
                <span className="font-mono font-semibold text-[#123D32]">{tgDeepLink}</span>
              </div>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(tgDeepLink)}
                className="shrink-0 font-semibold text-[#28785A] inline-flex items-center gap-1"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" className="min-h-11 rounded-xl bg-[#123D32] px-5 text-xs font-semibold text-[#F8F8F4]">
            {dict.common.save}
          </button>
          {saved && <span className="text-xs font-semibold text-[#28785A]">Settings saved.</span>}
        </div>
      </form>
    </Card>
  );
}

export function BillingPage({ lang, onChanged }: { lang: Language; onChanged: () => void }) {
  const dict = getDictionary(lang);
  const [info, setInfo] = useState<{
    subscription: { planCode: string; status: string };
    entitlements: Record<string, { limit: number | null; enabled: boolean }>;
    availablePlans: Array<{ code: string; name: string; monthlyPriceEtb: number }>;
  } | null>(null);

  async function load() {
    setInfo(await apiRequest("/entitlements"));
  }

  useEffect(() => {
    void load();
  }, []);

  async function switchPlan(planCode: string) {
    await apiRequest("/entitlements/plan", {
      method: "POST",
      body: JSON.stringify({ planCode }),
    });
    await load();
    onChanged();
  }

  if (!info) return <div className="p-4 text-sm">{dict.common.loading}</div>;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        {info.availablePlans.map((plan) => {
          const active = info.subscription.planCode === plan.code;
          return (
            <div
              key={plan.code}
              className={`rounded-2xl border p-5 flex flex-col justify-between ${
                active ? "bg-[#111614] text-[#F8F8F4] border-[#D6A54B]" : "bg-white border-[#E4E2D8]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-lg font-bold">{plan.name}</span>
                  {active && <Crown className="h-5 w-5 text-[#D6A54B]" />}
                </div>
                <div className={`mt-2 text-2xl font-bold ${active ? "text-[#D6A54B]" : "text-[#123D32]"}`}>
                  {plan.monthlyPriceEtb === 0 ? "Free" : `${plan.monthlyPriceEtb.toLocaleString()} ETB / mo`}
                </div>
                <p className={`mt-2 text-xs ${active ? "text-[#F8F8F4]/75" : "text-[#222A26]/70"}`}>
                  Zero order commissions. Configurable entitlements.
                </p>
              </div>
              <button
                type="button"
                disabled={active}
                onClick={() => void switchPlan(plan.code)}
                className={`mt-5 min-h-11 rounded-xl text-xs font-bold ${
                  active
                    ? "bg-[#D6A54B]/20 text-[#D6A54B] cursor-default"
                    : "bg-[#28785A] text-white hover:bg-[#123D32]"
                }`}
              >
                {active ? "Current Plan" : `Switch to ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>

      <Card title="Active Entitlements">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {Object.entries(info.entitlements).map(([key, val]) => (
            <div key={key} className="rounded-xl bg-[#F8F8F4] border border-[#E4E2D8] p-3 flex items-center justify-between">
              <span className="font-semibold capitalize">{key.replace(/_/g, " ")}</span>
              <span className="font-bold text-[#123D32]">
                {!val.enabled ? "Disabled" : val.limit === null ? "Unlimited" : val.limit}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function PublicStorefrontPage({
  slug,
  onBackToApp,
  onOpenMarket,
}: {
  slug: string;
  onBackToApp: () => void;
  onOpenMarket: () => void;
}) {
  const [store, setStore] = useState<{
    business: { name: string; description: string | null; phone: string | null; telegramHandle: string | null; currency: string };
    products: Array<{
      id: string;
      name: string;
      description: string;
      sellingPriceEtb: number;
      images: string[];
      variants: Array<{ id: string; label: string; sellingPriceEtb: number; available: number }>;
    }>;
  } | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string>("");
  const [qty, setQty] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [orderDone, setOrderDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void apiRequest<NonNullable<typeof store>>(`/public/storefront/${encodeURIComponent(slug)}`)
      .then((res) => {
        setStore(res);
        const firstVar = res.products[0]?.variants[0]?.id;
        if (firstVar) setSelectedVariant(firstVar);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Storefront unavailable"));
  }, [slug]);

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiRequest<{ orderNumber: string }>(`/public/storefront/${encodeURIComponent(slug)}/orders`, {
        method: "POST",
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          items: [{ variantId: selectedVariant, quantity: qty }],
        }),
      });
      setOrderDone(res.orderNumber);
      setName("");
      setPhone("");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not place order");
    }
  }

  const activeVariantObj = store?.products
    .flatMap((p) => p.variants)
    .find((v) => v.id === selectedVariant);
  const estimatedTotal = activeVariantObj ? activeVariantObj.sellingPriceEtb * qty : 0;

  return (
    <div className="min-h-screen px-4 py-5 pb-14">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <DonsaLogo />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMarket}
              className="min-h-10 rounded-full border border-[#DFDCD0] bg-white px-4 text-xs font-semibold text-[#123D32] hover:border-[#D6A54B] transition"
            >
              ← Donsa Market
            </button>
            <button
              type="button"
              onClick={onBackToApp}
              className="min-h-10 rounded-full bg-[#111614] px-4 text-xs font-bold text-[#D6A54B] border border-[#D6A54B]/40 hover:bg-[#123D32] transition"
            >
              Seller Portal
            </button>
          </div>
        </div>

        {/* Boutique Hero Header */}
        <div className="overflow-hidden rounded-3xl bg-[#111614] text-[#F8F8F4] border border-[#D6A54B]/40 shadow-lg">
          <div className="tibeb-strip" />
          <div className="p-6 sm:p-8 flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#123D32] border border-[#D6A54B]/60 font-display text-2xl font-bold text-[#D6A54B]">
                {(store?.business.name ?? slug).slice(0, 1).toUpperCase()}
              </div>
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#D6A54B]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#D6A54B]">
                  <Sparkles className="h-3 w-3" /> Verified Donsa Storefront
                </span>
                <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1.5 text-[#F8F8F4]">
                  {store?.business.name ?? slug}
                </h1>
                {store?.business.description && (
                  <p className="text-sm text-[#F8F8F4]/75 mt-1 max-w-xl leading-relaxed">
                    {store.business.description}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  {store?.business.phone && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[#F8F8F4]/90">
                      <Phone className="h-3 w-3 text-[#D6A54B]" /> {store.business.phone}
                    </span>
                  )}
                  {store?.business.telegramHandle && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[#F8F8F4]/90">
                      <Send className="h-3 w-3 text-[#D6A54B]" /> {store.business.telegramHandle}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {err && <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-xs font-medium text-red-800">{err}</div>}
        {orderDone && (
          <div className="animate-rise rounded-2xl bg-[#123D32] border border-[#D6A54B] p-5 text-[#F8F8F4] flex items-center gap-3 shadow-md">
            <CheckCircle2 className="h-6 w-6 shrink-0 text-[#D6A54B]" />
            <div className="text-sm">
              Order <strong className="font-display text-[#D6A54B] text-base">{orderDone}</strong> received! The seller will review and confirm shortly.
            </div>
          </div>
        )}

        {/* Product Lookbook Grid */}
        {store && store.products.length === 0 ? (
          <Card>
            <p className="py-8 text-center text-sm text-[#222A26]/70">
              No active products listed in this storefront yet.
            </p>
          </Card>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {store?.products.map((p) => (
              <div
                key={p.id}
                className="animate-rise overflow-hidden rounded-3xl border border-[#DFDCD0] bg-white shadow-xs hover:shadow-md transition"
              >
                {p.images[0] ? (
                  <img src={p.images[0]} alt={p.name} className="h-52 w-full object-cover border-b border-[#F1EFE6]" />
                ) : (
                  <div className="h-32 w-full bg-gradient-to-br from-[#123D32]/10 via-[#FAF2DF]/70 to-[#E6F2EA] flex items-center justify-center border-b border-[#F1EFE6]">
                    <Package className="h-8 w-8 text-[#123D32]/40" />
                  </div>
                )}

                <div className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-[#123D32]">{p.name}</h3>
                    <span className="shrink-0 rounded-full bg-[#FAF2DF] border border-[#D6A54B]/50 px-2.5 py-0.5 text-xs font-bold text-[#123D32] tabular-nums">
                      {p.sellingPriceEtb.toLocaleString()} ETB
                    </span>
                  </div>
                  {p.description && (
                    <p className="text-xs text-[#222A26]/75 mt-1.5 leading-relaxed">{p.description}</p>
                  )}

                  <div className="mt-4 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#28785A]">
                      Select Option
                    </div>
                    {p.variants.map((v) => {
                      const active = selectedVariant === v.id;
                      const out = v.available <= 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          disabled={out}
                          onClick={() => setSelectedVariant(v.id)}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between transition ${
                            active
                              ? "border-[#D6A54B] bg-[#FAF2DF] font-bold text-[#111614] ring-2 ring-[#D6A54B]/30"
                              : out
                              ? "border-stone-200 bg-stone-50 text-stone-400 cursor-not-allowed"
                              : "border-[#DFDCD0] bg-[#F8F8F4] hover:border-[#28785A]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                out ? "bg-red-400" : active ? "bg-[#D6A54B]" : "bg-[#28785A]"
                              }`}
                            />
                            {v.label} · {out ? "Out of stock" : `${v.available} left`}
                          </span>
                          <span className="tabular-nums font-semibold">
                            {v.sellingPriceEtb.toLocaleString()} ETB
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Order Checkout Card */}
        {store && store.products.length > 0 && (
          <div className="overflow-hidden rounded-3xl border border-[#D6A54B]/60 bg-white shadow-md">
            <div className="bg-[#123D32] px-5 py-3.5 text-[#F8F8F4] flex flex-wrap items-center justify-between gap-2">
              <div className="font-display text-base font-bold flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-[#D6A54B]" /> Checkout Summary
              </div>
              {activeVariantObj && (
                <div className="text-xs font-semibold text-[#FAF2DF] tabular-nums">
                  {qty} × {activeVariantObj.label} ={" "}
                  <strong className="text-[#D6A54B] text-sm">{estimatedTotal.toLocaleString()} ETB</strong>
                </div>
              )}
            </div>
            <form onSubmit={submitOrder} className="p-5 grid gap-3 sm:grid-cols-3">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm focus:border-[#D6A54B] focus:outline-none"
              />
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone (+251...)"
                className="min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm focus:border-[#D6A54B] focus:outline-none"
              />
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                className="min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm tabular-nums focus:border-[#D6A54B] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!selectedVariant}
                className="sm:col-span-3 min-h-12 rounded-xl bg-[#28785A] hover:bg-[#123D32] text-[#F8F8F4] text-sm font-bold inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <ShoppingBag className="h-4 w-4 text-[#D6A54B]" /> Confirm Order ({estimatedTotal.toLocaleString()} ETB)
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

export function DonsaMarketPage({
  onSelectStore,
  onBackToApp,
}: {
  onSelectStore: (slug: string) => void;
  onBackToApp: () => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [shops, setShops] = useState<
    Array<{
      id: string;
      slug: string;
      name: string;
      description: string | null;
      category: string;
      productCount: number;
      featuredProducts: Array<{
        id: string;
        name: string;
        sellingPriceEtb: number;
        imageUrl: string | null;
      }>;
    }>
  >([]);
  const [loading, setLoading] = useState(true);

  async function load(q = query, cat = category) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (cat !== "all") params.set("category", cat);
      const res = await apiRequest<{ shops: typeof shops }>(`/public/market?${params.toString()}`);
      setShops(res.shops);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [category]);

  const categories = [
    { id: "all", label: "All Shops" },
    { id: "retail_seller", label: "Fashion & Retail" },
    { id: "cafe_restaurant", label: "Cafés & Food" },
    { id: "salon_beauty", label: "Salons & Beauty" },
    { id: "tutor_training", label: "Tutors" },
  ];

  return (
    <div className="min-h-screen px-4 py-5 pb-14">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Top Utility Strip */}
        <div className="flex items-center justify-between gap-3">
          <DonsaLogo />
          <button
            type="button"
            onClick={onBackToApp}
            className="min-h-10 rounded-full bg-[#111614] px-4 text-xs font-bold text-[#D6A54B] border border-[#D6A54B]/50 hover:bg-[#123D32] transition inline-flex items-center gap-1.5"
          >
            <Store className="h-3.5 w-3.5" /> Seller Portal
          </button>
        </div>

        {/* Obsidian + Gold Editorial Showcase Hero */}
        <div className="overflow-hidden rounded-3xl bg-[#111614] text-[#F8F8F4] border border-[#D6A54B]/45 shadow-xl">
          <div className="tibeb-strip" />
          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D6A54B]/15 border border-[#D6A54B]/30 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#D6A54B]">
                <Sparkles className="h-3.5 w-3.5" /> Donsa Market · Ethiopia
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#E6F2EA]">
                {shops.length} {shops.length === 1 ? "Shop Live" : "Shops Live"}
              </span>
            </div>

            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold leading-tight text-[#F8F8F4]">
                Curated Ethiopian shops, <span className="text-[#D6A54B]">straight from Telegram.</span>
              </h1>
              <p className="mt-2 text-sm text-[#F8F8F4]/75 max-w-2xl leading-relaxed">
                Browse verified live stock across fashion, sneakers, electronics, and local makers — then order directly with pay-on-arrival or seller confirmation.
              </p>
            </div>

            {/* Integrated Cream Search Pill */}
            <div className="flex flex-col sm:flex-row gap-2 rounded-2xl bg-[#F8F8F4] p-1.5 shadow-inner">
              <div className="relative flex-1 flex items-center">
                <Search className="h-4 w-4 text-[#123D32]/60 absolute left-3.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void load()}
                  placeholder="Search sneakers, leather bags, coffee, or shop names..."
                  className="w-full min-h-11 bg-transparent pl-10 pr-3 text-sm text-[#222A26] placeholder:text-[#222A26]/50 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="min-h-11 rounded-xl bg-[#123D32] hover:bg-[#28785A] px-6 text-xs font-bold text-[#F8F8F4] transition"
              >
                Search Market
              </button>
            </div>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold border transition ${
                category === c.id
                  ? "bg-[#123D32] text-[#D6A54B] border-[#123D32] shadow-xs"
                  : "bg-white text-[#222A26] border-[#DFDCD0] hover:border-[#D6A54B]"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-56 rounded-3xl border border-[#DFDCD0] bg-white/70 animate-pulse" />
            ))}
          </div>
        ) : shops.length === 0 ? (
          <div className="animate-rise overflow-hidden rounded-3xl border border-[#D6A54B]/50 bg-white shadow-sm">
            <div className="p-8 sm:p-10 text-center max-w-xl mx-auto space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2DF] border border-[#D6A54B]/60 text-[#123D32]">
                <Store className="h-7 w-7" />
              </div>
              <h2 className="font-display text-2xl font-bold text-[#123D32]">
                {query ? "No matching shops found" : "Be among the first shops in Donsa Market"}
              </h2>
              <p className="text-sm text-[#222A26]/75 leading-relaxed">
                {query
                  ? "Try clearing your search or switching categories to explore all listed Ethiopian sellers."
                  : "Sellers can create their workspace, import products from their Telegram channel, and turn on Public Storefront + Donsa Market in Settings."}
              </p>
              <div className="pt-2 flex flex-wrap justify-center gap-3">
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      void load("", "all");
                      setCategory("all");
                    }}
                    className="min-h-11 rounded-xl border border-[#DFDCD0] bg-[#F8F8F4] px-5 text-xs font-bold text-[#123D32]"
                  >
                    Reset Filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={onBackToApp}
                  className="min-h-11 rounded-xl bg-[#123D32] hover:bg-[#28785A] px-5 text-xs font-bold text-[#D6A54B] inline-flex items-center gap-1.5 transition"
                >
                  Launch Your Shop in Seller Portal <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {shops.map((shop) => (
              <div
                key={shop.id}
                className="animate-rise group overflow-hidden rounded-3xl border border-[#DFDCD0] bg-white p-5 shadow-xs hover:border-[#D6A54B] hover:shadow-md transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#123D32] text-[#D6A54B] font-display text-xl font-bold">
                        {shop.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#123D32] group-hover:text-[#28785A] transition">
                          {shop.name}
                        </h2>
                        <div className="text-xs font-semibold text-[#28785A]">
                          {shop.productCount} active {shop.productCount === 1 ? "item" : "items"} ·{" "}
                          <span className="capitalize text-[#222A26]/60">{shop.category.replace(/_/g, " ")}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectStore(shop.slug)}
                      className="min-h-10 shrink-0 rounded-xl bg-[#28785A] hover:bg-[#123D32] px-3.5 text-xs font-bold text-[#F8F8F4] inline-flex items-center gap-1 transition"
                    >
                      Visit <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {shop.description && (
                    <p className="mt-3 text-xs text-[#222A26]/75 leading-relaxed line-clamp-2">
                      {shop.description}
                    </p>
                  )}

                  {shop.featuredProducts.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 gap-2.5">
                      {shop.featuredProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onSelectStore(shop.slug)}
                          className="text-left rounded-2xl bg-[#F8F8F4] border border-[#E7E4D8] p-2 hover:border-[#D6A54B] transition"
                        >
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="mb-2 h-24 w-full rounded-xl object-cover"
                            />
                          ) : (
                            <div className="mb-2 h-24 w-full rounded-xl bg-[#E6F2EA]/70 flex items-center justify-center">
                              <Package className="h-5 w-5 text-[#123D32]/35" />
                            </div>
                          )}
                          <div className="text-xs font-bold text-[#123D32] truncate">{p.name}</div>
                          <div className="text-xs font-bold text-[#D6A54B] tabular-nums">
                            {p.sellingPriceEtb.toLocaleString()} ETB
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
