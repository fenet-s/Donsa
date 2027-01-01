import type { ReactNode } from "react";

export function DonsaLogo({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`relative flex h-11 w-11 items-center justify-center rounded-2xl shadow-sm border ${
          dark
            ? "bg-[#111614] border-[#D6A54B]/70"
            : "bg-[#123D32] border-[#D6A54B]/80"
        }`}
      >
        <svg viewBox="0 0 36 36" className="h-7 w-7" aria-hidden="true">
          {/* Outer Tibeb diamond */}
          <polygon
            points="18,3 33,18 18,33 3,18"
            fill="none"
            stroke="#D6A54B"
            strokeWidth="1.6"
            strokeOpacity="0.65"
          />
          {/* Inner architectural D-arch */}
          <path
            d="M12 10.5h6.5a7.5 7.5 0 0 1 0 15H12V10.5Z"
            fill="none"
            stroke="#F8F8F4"
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <circle cx="17.5" cy="18" r="2.2" fill="#D6A54B" />
        </svg>
      </div>
      <div>
        <div
          className={`font-display text-xl font-bold tracking-tight leading-none ${
            dark ? "text-[#F8F8F4]" : "text-[#123D32]"
          }`}
        >
          Donsa
        </div>
        <div
          className={`mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${
            dark ? "text-[#D6A54B]" : "text-[#28785A]"
          }`}
        >
          Addis Commerce
        </div>
      </div>
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  active: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  connected: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  healthy: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  completed: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  approved: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  paid: "bg-[#E6F2EA] text-[#123D32] border-[#28785A]/25",
  confirmed: "bg-[#E6F2EA] text-[#28785A] border-[#28785A]/30",
  pending: "bg-[#FAF2DF] text-[#7D5A18] border-[#D6A54B]/50",
  awaiting_confirmation: "bg-[#FAF2DF] text-[#7D5A18] border-[#D6A54B]/50",
  draft: "bg-[#FAF2DF] text-[#7D5A18] border-[#D6A54B]/50",
  partial: "bg-[#FAF2DF] text-[#7D5A18] border-[#D6A54B]/50",
  processing: "bg-[#FAF2DF] text-[#7D5A18] border-[#D6A54B]/50",
  ready: "bg-[#E6F2EA] text-[#123D32] border-[#D6A54B]/70",
  out_of_stock: "bg-red-50 text-red-800 border-red-200",
  rejected: "bg-red-50 text-red-800 border-red-200",
  cancelled: "bg-red-50 text-red-800 border-red-200",
  expired: "bg-red-50 text-red-800 border-red-200",
  unpaid: "bg-stone-100 text-stone-700 border-stone-200",
  not_connected: "bg-stone-100 text-stone-700 border-stone-200",
  ignored: "bg-stone-100 text-stone-600 border-stone-200",
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? "bg-stone-100 text-stone-700 border-stone-200";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  hint,
  tone = "cream",
  icon,
  onClick,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "cream" | "gold" | "forest" | "obsidian";
  icon?: ReactNode;
  onClick?: () => void;
}) {
  const toneClass =
    tone === "obsidian"
      ? "bg-[#111614] text-[#F8F8F4] border-[#D6A54B]/45"
      : tone === "forest"
      ? "bg-[#123D32] text-[#F8F8F4] border-[#28785A]"
      : tone === "gold"
      ? "bg-[#FAF2DF] text-[#222A26] border-[#D6A54B]/65"
      : "bg-white/95 text-[#222A26] border-[#DFDCD0]";

  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`group relative overflow-hidden w-full text-left rounded-2xl border p-4 shadow-xs transition-all ${toneClass} ${
        onClick ? "cursor-pointer hover:-translate-y-0.5 hover:border-[#D6A54B] hover:shadow-md active:scale-[0.99]" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-[11px] font-bold uppercase tracking-wider ${
            tone === "obsidian" || tone === "forest" ? "text-[#D6A54B]" : "text-[#28785A]"
          }`}
        >
          {label}
        </span>
        {icon}
      </div>
      <div className="mt-2.5 font-display text-2xl font-bold tracking-tight tabular-nums">
        {value}
      </div>
      {hint && (
        <div
          className={`mt-1 text-xs ${
            tone === "obsidian" || tone === "forest" ? "text-[#F8F8F4]/75" : "text-[#222A26]/70"
          }`}
        >
          {hint}
        </div>
      )}
    </Tag>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="animate-rise rounded-2xl border border-[#DFDCD0] bg-white/95 p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(18,61,50,0.06)]">
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[#F1EFE6] pb-3">
          <div>
            {title && <h2 className="font-display text-lg font-bold text-[#123D32]">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-[#222A26]/70">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
