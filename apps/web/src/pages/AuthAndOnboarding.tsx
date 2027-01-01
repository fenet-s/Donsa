import { useState } from "react";
import { getDictionary, type BusinessCategory, type Language } from "@donsa/shared";
import { apiRequest, setStoredBusinessId, setStoredToken } from "../lib/api";
import { DonsaLogo, Card } from "../components/UiPrimitives";
import { ArrowRight, CheckCircle2, ShieldCheck, Store } from "lucide-react";

interface AuthResult {
  token: string;
  activeBusinessId?: string | null;
}

export function AuthPage({
  lang,
  onLangChange,
  onAuthenticated,
  onOpenMarket,
}: {
  lang: Language;
  onLangChange: (l: Language) => void;
  onAuthenticated: () => void;
  onOpenMarket?: () => void;
}) {
  const dict = getDictionary(lang);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "register"
          ? await apiRequest<AuthResult>("/auth/register", {
              method: "POST",
              body: JSON.stringify({ fullName, identifier, password, language: lang }),
            })
          : await apiRequest<AuthResult>("/auth/login", {
              method: "POST",
              body: JSON.stringify({ identifier, password }),
            });
      setStoredToken(res.token);
      if (res.activeBusinessId) setStoredBusinessId(res.activeBusinessId);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-4xl grid gap-6 md:grid-cols-2 items-stretch">
        {/* Swatch-inspired Obsidian + Cream + Gold Brand Showcase */}
        <div className="overflow-hidden rounded-3xl bg-[#111614] text-[#F8F8F4] flex flex-col justify-between border border-[#D6A54B]/40 shadow-xl">
          <div className="tibeb-strip" />
          <div className="p-7 flex-1 flex flex-col justify-between">
            <div>
            <div className="flex items-center justify-between">
              <DonsaLogo dark />
              <div className="flex gap-1 rounded-xl bg-white/10 p-1">
                {(["en", "am", "om"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => onLangChange(l)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold uppercase ${
                      lang === l ? "bg-[#D6A54B] text-[#111614]" : "text-[#F8F8F4]/80 hover:text-white"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            <h1 className="mt-8 font-display text-3xl sm:text-4xl font-bold leading-tight text-[#F8F8F4]">
              {dict.auth.welcome}
            </h1>
            <p className="mt-3 text-sm text-[#F8F8F4]/80 leading-relaxed">
              {dict.auth.subtitle}
            </p>

            <div className="mt-6 space-y-3 text-sm">
              {[
                "Connect Telegram channels & groups without changing how you sell",
                "Human-in-the-loop review queue — never invents stock numbers",
                "Variant-level ledger inventory, orders & Ethiopian calendar reports",
              ].map((item) => (
                <div key={item} className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D6A54B] mt-0.5" />
                  <span className="text-[#F8F8F4]/90">{item}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-white/10 flex items-center justify-between text-xs text-[#F8F8F4]/70">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#D6A54B]" />
              {dict.app.tagline}
            </span>
            {onOpenMarket && (
              <button
                type="button"
                onClick={onOpenMarket}
                className="inline-flex items-center gap-1 text-[#D6A54B] font-semibold hover:underline"
              >
                <Store className="h-3.5 w-3.5" /> Donsa Market
              </button>
            )}
          </div>
          </div>
        </div>

        {/* Auth Form */}
        <div className="rounded-3xl border border-[#E4E2D8] bg-white p-7 shadow-sm flex flex-col justify-center">
          <div className="flex rounded-xl bg-[#F8F8F4] p-1 border border-[#E4E2D8]">
            <button
              type="button"
              onClick={() => setMode("login")}
              className={`flex-1 min-h-11 rounded-lg text-sm font-semibold transition ${
                mode === "login" ? "bg-[#123D32] text-[#F8F8F4]" : "text-[#222A26]/70"
              }`}
            >
              {dict.auth.signIn}
            </button>
            <button
              type="button"
              onClick={() => setMode("register")}
              className={`flex-1 min-h-11 rounded-lg text-sm font-semibold transition ${
                mode === "register" ? "bg-[#123D32] text-[#F8F8F4]" : "text-[#222A26]/70"
              }`}
            >
              {dict.auth.register}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-semibold text-[#123D32] mb-1.5">
                  {dict.auth.fullName}
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Abebe Bikila"
                  className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm focus:border-[#D6A54B] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#123D32] mb-1.5">
                {dict.auth.phoneOrEmail}
              </label>
              <input
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="0911223344 or owner@shop.et"
                className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm focus:border-[#D6A54B] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#123D32] mb-1.5">
                {dict.auth.password}
              </label>
              <input
                required
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm focus:border-[#D6A54B] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-800">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-12 rounded-xl bg-[#28785A] hover:bg-[#123D32] text-[#F8F8F4] font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? dict.common.loading : mode === "register" ? dict.auth.register : dict.auth.signIn}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function OnboardingWizard({
  lang,
  onComplete,
}: {
  lang: Language;
  onComplete: () => void;
}) {
  const dict = getDictionary(lang);
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<BusinessCategory>("retail_seller");
  const [calendarPref, setCalendarPref] = useState<"ethiopian" | "gregorian">("ethiopian");
  const [phone, setPhone] = useState("");
  const [telegramHandle, setTelegramHandle] = useState("");
  const [chatId, setChatId] = useState("");
  const [channelTitle, setChannelTitle] = useState("");
  const [createdBizId, setCreatedBizId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleCreateBusiness(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ business: { id: string } }>("/businesses", {
        method: "POST",
        body: JSON.stringify({
          name,
          category,
          language: lang,
          calendarPref,
          phone: phone || undefined,
          telegramHandle: telegramHandle || undefined,
        }),
      });
      setStoredBusinessId(res.business.id);
      setCreatedBizId(res.business.id);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create business");
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectTelegram(skip: boolean) {
    setError(null);
    setBusy(true);
    try {
      if (!skip && chatId.trim()) {
        await apiRequest("/telegram/bot-source", {
          method: "POST",
          body: JSON.stringify({
            chatId: chatId.trim(),
            title: channelTitle.trim() || name || "Shop Channel",
            sourceType: "channel",
          }),
        });
      }
      await apiRequest("/businesses/current", {
        method: "PATCH",
        body: JSON.stringify({ onboardingStep: 4, onboardingCompleted: true }),
      });
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save onboarding step");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8F8F4] px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <DonsaLogo />
          <span className="rounded-full bg-[#FAF2DF] border border-[#D6A54B]/50 px-3 py-1 text-xs font-semibold text-[#123D32]">
            Step {step} / 3
          </span>
        </div>

        <div className="h-2 w-full rounded-full bg-[#E4E2D8] overflow-hidden">
          <div
            className="h-full bg-[#D6A54B] transition-all"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>

        {step === 1 && (
          <Card title={dict.onboarding.title} subtitle={dict.onboarding.stepProfile}>
            <form onSubmit={handleCreateBusiness} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#123D32] mb-1">
                  {dict.onboarding.businessName}
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Bole Style Boutique"
                  className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#123D32] mb-1">
                    {dict.onboarding.stepCategory}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as BusinessCategory)}
                    className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
                  >
                    <option value="retail_seller">{dict.onboarding.categoryRetail}</option>
                    <option value="cafe_restaurant">{dict.onboarding.categoryCafe}</option>
                    <option value="salon_beauty">{dict.onboarding.categorySalon}</option>
                    <option value="tutor_training">Tutor & Training</option>
                    <option value="service_other">Other Service</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#123D32] mb-1">
                    {dict.common.calendar}
                  </label>
                  <select
                    value={calendarPref}
                    onChange={(e) => setCalendarPref(e.target.value as "ethiopian" | "gregorian")}
                    className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
                  >
                    <option value="ethiopian">{dict.common.ethiopian}</option>
                    <option value="gregorian">{dict.common.gregorian}</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone (e.g. 0911223344)"
                  className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm"
                />
                <input
                  value={telegramHandle}
                  onChange={(e) => setTelegramHandle(e.target.value)}
                  placeholder="Telegram @shop_handle"
                  className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm"
                />
              </div>

              {error && <div className="text-xs text-red-700 font-medium">{error}</div>}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-12 rounded-xl bg-[#123D32] text-[#F8F8F4] font-semibold text-sm hover:bg-[#28785A]"
              >
                {busy ? dict.common.loading : dict.common.next}
              </button>
            </form>
          </Card>
        )}

        {step === 2 && createdBizId && (
          <Card title={dict.onboarding.stepTelegram} subtitle={dict.onboarding.skipTelegramHint}>
            <div className="mb-4 rounded-xl bg-[#FAF2DF] border border-[#D6A54B]/50 p-3 text-xs text-[#222A26]">
              {dict.onboarding.botMethodNote}
            </div>
            <div className="space-y-3">
              <input
                value={channelTitle}
                onChange={(e) => setChannelTitle(e.target.value)}
                placeholder="Channel title (e.g. Bole Style Channel)"
                className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm"
              />
              <input
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="Telegram Channel/Group Chat ID (e.g. -1001234567890)"
                className="w-full min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3.5 text-sm"
              />
              {error && <div className="text-xs text-red-700 font-medium">{error}</div>}
              <div className="grid gap-3 sm:grid-cols-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleConnectTelegram(true)}
                  className="min-h-12 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] font-semibold text-sm text-[#222A26]"
                >
                  {dict.common.skip}
                </button>
                <button
                  type="button"
                  disabled={busy || !chatId.trim()}
                  onClick={() => handleConnectTelegram(false)}
                  className="min-h-12 rounded-xl bg-[#28785A] text-[#F8F8F4] font-semibold text-sm disabled:opacity-50"
                >
                  {dict.common.save} & {dict.common.next}
                </button>
              </div>
            </div>
          </Card>
        )}

        {step === 3 && (
          <Card title={dict.onboarding.stepFinish}>
            <p className="text-sm text-[#222A26]/80 mb-5">
              Your workspace is configured. You can add products manually, import Telegram history, or review extracted items anytime.
            </p>
            <button
              type="button"
              onClick={onComplete}
              className="w-full min-h-12 rounded-xl bg-[#123D32] text-[#D6A54B] font-bold text-sm hover:bg-[#111614]"
            >
              {dict.onboarding.completeOnboarding}
            </button>
          </Card>
        )}
      </div>
    </div>
  );
}
