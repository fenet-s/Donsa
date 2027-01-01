import { useEffect, useState } from "react";
import { getDictionary, type CalendarPreference, type Language } from "@donsa/shared";
import {
  apiRequest,
  getStoredBusinessId,
  getStoredToken,
  setStoredBusinessId,
  setStoredToken,
} from "./lib/api";
import { getTelegramWebApp, initTelegramMiniAppTheme } from "./lib/telegram";
import { DonsaLogo } from "./components/UiPrimitives";
import { AuthPage, OnboardingWizard } from "./pages/AuthAndOnboarding";
import { DashboardOverview, type AnalyticsPayload } from "./pages/DashboardOverview";
import { ReviewQueuePage, TelegramConnectionsPage } from "./pages/TelegramAndReviewPages";
import { CatalogPage, InventoryPage } from "./pages/CatalogAndInventoryPages";
import { CustomersPage, OrdersPage } from "./pages/OrdersAndCustomersPages";
import {
  BillingPage,
  DonsaMarketPage,
  PublicStorefrontPage,
  ReportsPage,
  SettingsPage,
  StaffPage,
} from "./pages/OperationsPages";
import {
  BarChart3,
  Bell,
  Boxes,
  Calendar,
  ClipboardCheck,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Package,
  Send,
  Settings,
  ShoppingBag,
  Users,
  UserCog,
} from "lucide-react";

interface MeResponse {
  auth: {
    userId: string;
    fullName: string;
    preferredLang: Language;
    calendarPref: CalendarPreference;
    businessId: string | null;
    roleName: string | null;
  };
  businesses: Array<{
    membership: { roleName: string };
    business: { id: string; name: string; slug: string; onboardingCompleted: boolean };
  }>;
}

export function App() {
  const [storefrontSlug, setStorefrontSlug] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("store");
  });
  const [sellerMode, setSellerMode] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("seller") === "1" && !params.get("store") && params.get("market") !== "1";
  });
  const [lang, setLang] = useState<Language>("en");
  const [calendar, setCalendar] = useState<CalendarPreference>("ethiopian");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [booting, setBooting] = useState(false);
  const [tab, setTab] = useState("dashboard");
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  async function refreshSession() {
    setBooting(true);
    try {
      let token = getStoredToken();
      const tg = getTelegramWebApp();

      // Seamless Telegram Mini App authentication when inside Telegram
      if (!token && tg?.initData) {
        try {
          const authRes = await apiRequest<{ token: string; activeBusinessId?: string | null }>(
            "/auth/telegram-miniapp",
            { method: "POST", body: JSON.stringify({ initData: tg.initData }) }
          );
          token = authRes.token;
          setStoredToken(token);
          if (authRes.activeBusinessId) setStoredBusinessId(authRes.activeBusinessId);
        } catch {
          // fall back to standard auth UI
        }
      }

      if (!token) {
        setMe(null);
        return;
      }

      const data = await apiRequest<MeResponse>("/auth/me");
      setMe(data);
      setLang(data.auth.preferredLang ?? "en");
      setCalendar(data.auth.calendarPref ?? "ethiopian");

      if (!getStoredBusinessId() && data.businesses[0]?.business?.id) {
        setStoredBusinessId(data.businesses[0].business.id);
      }
      if (data.auth.businessId || data.businesses[0]?.business?.id) {
        await refreshDashboard();
      }
    } catch {
      setStoredToken(null);
      setMe(null);
    } finally {
      setBooting(false);
    }
  }

  async function refreshDashboard() {
    try {
      const [an, notifs] = await Promise.all([
        apiRequest<AnalyticsPayload>("/analytics"),
        apiRequest<Array<{ id: string }>>("/notifications?unread=true"),
      ]);
      setAnalytics(an);
      setUnreadCount(notifs.length);
    } catch {
      // user role might restrict analytics; fail softly
    }
  }

  useEffect(() => {
    initTelegramMiniAppTheme();
  }, []);

  useEffect(() => {
    if (sellerMode && !storefrontSlug) {
      void refreshSession();
    }
  }, [sellerMode, storefrontSlug]);

  async function handleLogout() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setStoredBusinessId(null);
    setMe(null);
  }

  async function handlePrefChange(nextLang: Language, nextCal: CalendarPreference) {
    setLang(nextLang);
    setCalendar(nextCal);
    if (me) {
      await apiRequest("/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({ preferredLang: nextLang, calendarPref: nextCal }),
      }).catch(() => {});
    }
  }

  function openMarketHome() {
    setStorefrontSlug(null);
    setSellerMode(false);
    window.history.replaceState({}, "", window.location.pathname);
  }

  function openSellerPortal() {
    setStorefrontSlug(null);
    setSellerMode(true);
    window.history.replaceState({}, "", `${window.location.pathname}?seller=1`);
  }

  function openStorefront(slug: string) {
    setSellerMode(false);
    setStorefrontSlug(slug);
    window.history.replaceState({}, "", `${window.location.pathname}?store=${encodeURIComponent(slug)}`);
  }

  if (storefrontSlug) {
    return (
      <PublicStorefrontPage
        slug={storefrontSlug}
        onBackToApp={openSellerPortal}
        onOpenMarket={openMarketHome}
      />
    );
  }

  if (!sellerMode) {
    return (
      <DonsaMarketPage
        onSelectStore={openStorefront}
        onBackToApp={openSellerPortal}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8F8F4] flex items-center justify-center text-sm font-semibold text-[#123D32]">
        Loading Donsa...
      </div>
    );
  }

  if (!me) {
    return (
      <AuthPage
        lang={lang}
        onLangChange={(l) => setLang(l)}
        onAuthenticated={() => void refreshSession()}
        onOpenMarket={openMarketHome}
      />
    );
  }

  if (me.businesses.length === 0) {
    return <OnboardingWizard lang={lang} onComplete={() => void refreshSession()} />;
  }

  const dict = getDictionary(lang);
  const activeBizId = me.auth.businessId ?? getStoredBusinessId() ?? me.businesses[0].business.id;
  const activeBiz = me.businesses.find((b) => b.business.id === activeBizId)?.business ?? me.businesses[0].business;

  const navItems = [
    { id: "dashboard", label: dict.nav.dashboard, icon: LayoutDashboard },
    { id: "review", label: dict.nav.reviewQueue, icon: ClipboardCheck, badge: analytics?.kpis.pendingReviewCount },
    { id: "telegram", label: dict.nav.telegram, icon: Send },
    { id: "products", label: dict.nav.products, icon: Package },
    { id: "inventory", label: dict.nav.inventory, icon: Boxes },
    { id: "orders", label: dict.nav.orders, icon: ShoppingBag },
    { id: "customers", label: dict.nav.customers, icon: Users },
    { id: "reports", label: dict.nav.reports, icon: BarChart3 },
    { id: "staff", label: dict.nav.staff, icon: UserCog },
    { id: "settings", label: dict.nav.settings, icon: Settings },
    { id: "billing", label: dict.nav.billing, icon: CreditCard },
  ];

  return (
    <div className="min-h-screen text-[#222A26] flex flex-col lg:flex-row">
      {/* Desktop Deep Forest Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#123D32] text-[#F8F8F4] border-r border-[#D6A54B]/25">
        <div className="tibeb-strip shrink-0" />
        <div className="p-4 flex flex-col flex-1 min-h-0">
        <div className="px-2 py-2">
          <DonsaLogo dark />
        </div>

        <div className="mt-4 rounded-xl bg-white/10 px-3 py-2.5">
          <div className="text-xs text-[#D6A54B] font-semibold uppercase">Active Business</div>
          <select
            value={activeBiz.id}
            onChange={async (e) => {
              const id = e.target.value;
              setStoredBusinessId(id);
              await apiRequest("/auth/switch-business", { method: "POST", body: JSON.stringify({ businessId: id }) });
              await refreshSession();
            }}
            className="mt-1 w-full bg-transparent text-sm font-bold text-[#F8F8F4] focus:outline-none"
          >
            {me.businesses.map((b) => (
              <option key={b.business.id} value={b.business.id} className="text-[#222A26]">
                {b.business.name}
              </option>
            ))}
          </select>
        </div>

        <nav className="mt-4 flex-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full min-h-11 rounded-xl px-3 flex items-center justify-between text-sm font-medium transition ${
                  active
                    ? "bg-[#D6A54B] text-[#111614] font-bold"
                    : "text-[#F8F8F4]/85 hover:bg-white/10"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {typeof item.badge === "number" && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active ? "bg-[#111614] text-[#D6A54B]" : "bg-[#D6A54B] text-[#111614]"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={openMarketHome}
          className="mt-3 min-h-10 rounded-xl bg-white/10 px-3 text-xs font-semibold text-[#D6A54B] hover:bg-white/20 flex items-center justify-center gap-2"
        >
          Donsa Market (Buyer View)
        </button>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-2 min-h-11 rounded-xl border border-white/15 px-3 text-xs font-semibold text-[#F8F8F4]/85 hover:bg-white/10 flex items-center justify-center gap-2"
        >
          <LogOut className="h-4 w-4" /> {dict.auth.logout}
        </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 pb-20 lg:pb-8">
        <header className="sticky top-0 z-20 border-b border-[#E4E2D8] bg-[#F8F8F4]/95 backdrop-blur px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="lg:hidden">
              <DonsaLogo />
            </div>
            <div className="hidden sm:block">
              <div className="text-sm font-bold text-[#123D32]">{activeBiz.name}</div>
              <div className="text-[11px] text-[#222A26]/65">
                {me.auth.fullName} · {me.auth.roleName?.replace(/_/g, " ")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => void handlePrefChange(e.target.value as Language, calendar)}
              className="min-h-10 rounded-xl border border-[#D8D5C8] bg-white px-2.5 text-xs font-semibold"
            >
              <option value="en">EN</option>
              <option value="am">አማርኛ</option>
              <option value="om">Afaan Oromo</option>
            </select>

            <button
              type="button"
              onClick={() =>
                void handlePrefChange(lang, calendar === "ethiopian" ? "gregorian" : "ethiopian")
              }
              className="min-h-10 rounded-xl border border-[#D8D5C8] bg-white px-2.5 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Calendar className="h-3.5 w-3.5 text-[#D6A54B]" />
              {calendar === "ethiopian" ? dict.common.ethiopian : dict.common.gregorian}
            </button>

            <button
              type="button"
              onClick={() => setTab("review")}
              className="relative min-h-10 min-w-10 rounded-xl border border-[#D8D5C8] bg-white flex items-center justify-center"
              title="Alerts"
            >
              <Bell className="h-4 w-4 text-[#123D32]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full bg-[#D6A54B] px-1 text-[10px] font-bold text-[#111614] flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="lg:hidden min-h-10 min-w-10 rounded-xl border border-[#D8D5C8] bg-white flex items-center justify-center"
              title={dict.auth.logout}
            >
              <LogOut className="h-4 w-4 text-[#123D32]" />
            </button>
          </div>
        </header>

        {/* Mobile quick-scroll tab strip for remaining sections */}
        <div className="lg:hidden flex gap-1.5 overflow-x-auto px-4 py-2 border-b border-[#E4E2D8] bg-white">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                tab === item.id ? "bg-[#123D32] text-[#D6A54B]" : "bg-[#F8F8F4] text-[#222A26]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="p-4 sm:p-6 max-w-7xl mx-auto">
          {tab === "dashboard" && (
            <DashboardOverview
              analytics={analytics}
              lang={lang}
              calendar={calendar}
              onNavigate={setTab}
            />
          )}
          {tab === "telegram" && (
            <TelegramConnectionsPage lang={lang} calendar={calendar} onChanged={() => void refreshDashboard()} />
          )}
          {tab === "review" && (
            <ReviewQueuePage lang={lang} calendar={calendar} onChanged={() => void refreshDashboard()} />
          )}
          {tab === "products" && (
            <CatalogPage lang={lang} onChanged={() => void refreshDashboard()} />
          )}
          {tab === "inventory" && (
            <InventoryPage lang={lang} calendar={calendar} onChanged={() => void refreshDashboard()} />
          )}
          {tab === "orders" && (
            <OrdersPage lang={lang} calendar={calendar} onChanged={() => void refreshDashboard()} />
          )}
          {tab === "customers" && <CustomersPage lang={lang} />}
          {tab === "reports" && <ReportsPage analytics={analytics} lang={lang} />}
          {tab === "staff" && <StaffPage lang={lang} />}
          {tab === "settings" && (
            <SettingsPage
              lang={lang}
              onChanged={() => void refreshSession()}
              onOpenStorefront={openStorefront}
              onOpenMarket={openMarketHome}
            />
          )}
          {tab === "billing" && <BillingPage lang={lang} onChanged={() => void refreshSession()} />}
        </main>
      </div>

      {/* Bottom Mobile / Telegram Mini App Primary Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#123D32] text-[#F8F8F4] border-t border-[#D6A54B]/30 grid grid-cols-5">
        {[
          { id: "dashboard", label: dict.nav.dashboard, icon: LayoutDashboard },
          { id: "review", label: "Review", icon: ClipboardCheck },
          { id: "products", label: dict.nav.products, icon: Package },
          { id: "inventory", label: "Stock", icon: Boxes },
          { id: "orders", label: dict.nav.orders, icon: ShoppingBag },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-14 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? "text-[#D6A54B]" : "text-[#F8F8F4]/80"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate max-w-[68px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
export default App;
