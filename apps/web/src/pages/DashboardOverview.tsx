import { formatEatDateTime, getDictionary, type CalendarPreference, type Language } from "@donsa/shared";
import { Card, MetricCard, StatusBadge } from "../components/UiPrimitives";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Package,
  Plus,
  Send,
  ShoppingBag,
  Sparkles,
} from "lucide-react";

export interface AnalyticsPayload {
  kpis: {
    totalProducts: number;
    activeProducts: number;
    outOfStockProducts: number;
    lowStockProducts: number;
    pendingOrdersCount: number;
    confirmedOrdersCount: number;
    completedSalesCount: number;
    pendingReviewCount: number;
    telegramHealth: string;
  };
  financials: {
    orderValueEtb: number;
    confirmedSalesEtb: number;
    completedSalesEtb: number;
    paymentsReceivedEtb: number;
    stockValuationCostEtb: number;
    stockValuationRetailEtb: number;
  };
  rates: {
    completionRatePct: number;
    cancellationRatePct: number;
  };
  bestSellingProducts: Array<{ productId: string; name: string; units: number; revenueEtb: number }>;
  recentActivity: {
    orders: Array<{ id: string; orderNumber: string; status: string; totalEtb: number; createdAt: string }>;
    inventoryTransactions: Array<{
      id: string;
      movementType: string;
      quantityDelta: number;
      balanceAfterOnHand: number;
      createdAt: string;
    }>;
    imports: Array<{ id: string; status: string; processedCount: number; createdAt: string }>;
  };
}

export function DashboardOverview({
  analytics,
  lang,
  calendar,
  onNavigate,
}: {
  analytics: AnalyticsPayload | null;
  lang: Language;
  calendar: CalendarPreference;
  onNavigate: (tab: string) => void;
}) {
  const dict = getDictionary(lang);
  if (!analytics) {
    return <div className="p-6 text-sm text-[#222A26]/70">{dict.common.loading}</div>;
  }

  const { kpis, financials, recentActivity } = analytics;

  return (
    <div className="space-y-6">
      {/* Obsidian + Gold Hero Summary inspired by uploaded swatch */}
      <div className="overflow-hidden rounded-3xl bg-[#111614] text-[#F8F8F4] border border-[#D6A54B]/45 shadow-lg">
        <div className="tibeb-strip" />
        <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D6A54B]/20 px-3 py-1 text-xs font-semibold text-[#D6A54B]">
              <Sparkles className="h-3.5 w-3.5" /> {dict.app.name} Live Snapshot
            </span>
            <div className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F8F8F4] tabular-nums">
              {financials.completedSalesEtb.toLocaleString()} {dict.common.etb}
            </div>
            <p className="mt-1 text-xs text-[#F8F8F4]/75">
              {dict.orders.paidValue}: <strong className="text-[#D6A54B]">{financials.paymentsReceivedEtb.toLocaleString()} {dict.common.etb}</strong> ·{" "}
              {dict.orders.confirmedValue}: {financials.confirmedSalesEtb.toLocaleString()} {dict.common.etb}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate("products")}
              className="min-h-12 rounded-xl bg-[#D6A54B] px-4 text-xs font-bold text-[#111614] hover:brightness-95 inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" /> {dict.dashboard.quickAddProduct}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("inventory")}
              className="min-h-12 rounded-xl bg-[#123D32] border border-[#28785A] px-4 text-xs font-semibold text-[#F8F8F4] hover:bg-[#28785A] inline-flex items-center gap-1.5"
            >
              <Boxes className="h-4 w-4" /> {dict.dashboard.quickAddStock}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("orders")}
              className="min-h-12 rounded-xl bg-white/10 px-4 text-xs font-semibold text-[#F8F8F4] hover:bg-white/20 inline-flex items-center gap-1.5"
            >
              <ShoppingBag className="h-4 w-4" /> {dict.dashboard.quickCreateOrder}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("review")}
              className="min-h-12 rounded-xl bg-white/10 px-4 text-xs font-semibold text-[#D6A54B] hover:bg-white/20 inline-flex items-center gap-1.5"
            >
              <ClipboardList className="h-4 w-4" /> {dict.dashboard.quickReview} ({kpis.pendingReviewCount})
            </button>
          </div>
        </div>
      </div>

      {/* All 10 KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard
          label={dict.dashboard.totalProducts}
          value={kpis.totalProducts}
          icon={<Package className="h-4 w-4 text-[#28785A]" />}
          onClick={() => onNavigate("products")}
        />
        <MetricCard
          label={dict.dashboard.activeProducts}
          value={kpis.activeProducts}
          icon={<CheckCircle2 className="h-4 w-4 text-[#28785A]" />}
          onClick={() => onNavigate("products")}
        />
        <MetricCard
          label={dict.dashboard.lowStock}
          value={kpis.lowStockProducts}
          tone={kpis.lowStockProducts > 0 ? "gold" : "cream"}
          icon={<AlertTriangle className="h-4 w-4 text-[#D6A54B]" />}
          onClick={() => onNavigate("inventory")}
        />
        <MetricCard
          label={dict.dashboard.outOfStock}
          value={kpis.outOfStockProducts}
          onClick={() => onNavigate("inventory")}
        />
        <MetricCard
          label={dict.dashboard.pendingReviews}
          value={kpis.pendingReviewCount}
          tone={kpis.pendingReviewCount > 0 ? "gold" : "cream"}
          onClick={() => onNavigate("review")}
        />
        <MetricCard
          label={dict.dashboard.pendingOrders}
          value={kpis.pendingOrdersCount}
          onClick={() => onNavigate("orders")}
        />
        <MetricCard
          label={dict.dashboard.confirmedOrders}
          value={kpis.confirmedOrdersCount}
          onClick={() => onNavigate("orders")}
        />
        <MetricCard
          label={dict.dashboard.completedSales}
          value={kpis.completedSalesCount}
          onClick={() => onNavigate("orders")}
        />
        <MetricCard
          label={dict.dashboard.salesValue}
          value={`${financials.completedSalesEtb.toLocaleString()} ${dict.common.etb}`}
          tone="forest"
          onClick={() => onNavigate("reports")}
        />
        <MetricCard
          label={dict.dashboard.telegramHealth}
          value={kpis.telegramHealth.replace(/_/g, " ")}
          icon={<Send className="h-4 w-4 text-[#28785A]" />}
          onClick={() => onNavigate("telegram")}
        />
      </div>

      {/* Activity Grid */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Recent Orders" action={<button type="button" onClick={() => onNavigate("orders")} className="text-xs font-semibold text-[#28785A]">View all</button>}>
          {recentActivity.orders.length === 0 ? (
            <p className="text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="divide-y divide-[#ECEAE0]">
              {recentActivity.orders.map((o) => (
                <div key={o.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <div className="font-semibold text-[#123D32]">{o.orderNumber}</div>
                    <div className="text-xs text-[#222A26]/60">
                      {formatEatDateTime(o.createdAt, lang, calendar)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{o.totalEtb.toLocaleString()} {dict.common.etb}</span>
                    <StatusBadge status={o.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Recent Inventory Movements" action={<button type="button" onClick={() => onNavigate("inventory")} className="text-xs font-semibold text-[#28785A]">Ledger</button>}>
          {recentActivity.inventoryTransactions.length === 0 ? (
            <p className="text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="divide-y divide-[#ECEAE0]">
              {recentActivity.inventoryTransactions.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <div className="font-semibold capitalize">{tx.movementType.replace(/_/g, " ")}</div>
                    <div className="text-xs text-[#222A26]/60">
                      {formatEatDateTime(tx.createdAt, lang, calendar)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`font-bold ${tx.quantityDelta >= 0 ? "text-[#28785A]" : "text-red-700"}`}>
                      {tx.quantityDelta >= 0 ? `+${tx.quantityDelta}` : tx.quantityDelta}
                    </div>
                    <div className="text-xs text-[#222A26]/60">On hand: {tx.balanceAfterOnHand}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
