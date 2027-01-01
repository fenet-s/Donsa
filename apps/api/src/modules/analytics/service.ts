import { desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import {
  inventoryBalances,
  inventoryTransactions,
  orderItems,
  orders,
  products,
  reviewItems,
  telegramConnections,
  telegramImportJobs,
} from "../../db/schema.js";

export class AnalyticsService {
  constructor(private readonly db: AppDatabase) {}

  getDashboardAndReports(businessId: string) {
    const allProducts = this.db
      .select()
      .from(products)
      .where(eq(products.businessId, businessId))
      .all();
    const balances = this.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.businessId, businessId))
      .all();
    const allOrders = this.db
      .select()
      .from(orders)
      .where(eq(orders.businessId, businessId))
      .orderBy(desc(orders.createdAt))
      .all();
    const allOrderItems = this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.businessId, businessId))
      .all();
    const pendingReviews = this.db
      .select()
      .from(reviewItems)
      .where(eq(reviewItems.businessId, businessId))
      .all()
      .filter((r) => r.status === "pending");
    const tgConns = this.db
      .select({
        id: telegramConnections.id,
        status: telegramConnections.status,
        lastSyncAt: telegramConnections.lastSyncAt,
      })
      .from(telegramConnections)
      .where(eq(telegramConnections.businessId, businessId))
      .all();
    const recentTx = this.db
      .select()
      .from(inventoryTransactions)
      .where(eq(inventoryTransactions.businessId, businessId))
      .orderBy(desc(inventoryTransactions.createdAt))
      .limit(10)
      .all();
    const recentImports = this.db
      .select()
      .from(telegramImportJobs)
      .where(eq(telegramImportJobs.businessId, businessId))
      .orderBy(desc(telegramImportJobs.createdAt))
      .limit(5)
      .all();

    const activeProducts = allProducts.filter((p) => p.status === "active").length;
    const outOfStockProducts = balances.filter((b) => b.onHand - b.reserved <= 0).length;
    const lowStockProducts = balances.filter(
      (b) => b.onHand - b.reserved > 0 && b.onHand - b.reserved <= b.lowStockThreshold
    ).length;

    const pendingOrders = allOrders.filter(
      (o) => o.status === "pending" || o.status === "awaiting_confirmation"
    );
    const confirmedOrders = allOrders.filter((o) =>
      ["confirmed", "processing", "ready"].includes(o.status)
    );
    const completedOrders = allOrders.filter((o) => o.status === "completed");
    const cancelledOrders = allOrders.filter(
      (o) => o.status === "cancelled" || o.status === "rejected"
    );

    // PRD §9 strict separation of expected vs confirmed vs completed vs paid
    const nonCancelled = allOrders.filter(
      (o) => o.status !== "cancelled" && o.status !== "rejected"
    );
    const orderValueEtb = nonCancelled.reduce((s, o) => s + o.totalEtb, 0);
    const confirmedSalesEtb = [...confirmedOrders, ...completedOrders].reduce(
      (s, o) => s + o.totalEtb,
      0
    );
    const completedSalesEtb = completedOrders.reduce((s, o) => s + o.totalEtb, 0);
    const paymentsReceivedEtb = nonCancelled.reduce((s, o) => s + o.paidEtb, 0);

    // Stock valuation (where cost data exists vs retail)
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    let stockValuationCostEtb = 0;
    let stockValuationRetailEtb = 0;
    for (const b of balances) {
      const p = prodMap.get(b.productId);
      if (!p) continue;
      stockValuationRetailEtb += b.onHand * p.sellingPriceEtb;
      if (typeof p.costPriceEtb === "number") {
        stockValuationCostEtb += b.onHand * p.costPriceEtb;
      }
    }

    // Best-selling products across completed orders
    const completedOrderIds = new Set(completedOrders.map((o) => o.id));
    const soldByProduct = new Map<string, { name: string; units: number; revenueEtb: number }>();
    for (const item of allOrderItems) {
      if (!completedOrderIds.has(item.orderId)) continue;
      const cur = soldByProduct.get(item.productId) ?? {
        name: item.productNameSnapshot,
        units: 0,
        revenueEtb: 0,
      };
      cur.units += item.quantity;
      cur.revenueEtb += item.lineTotalEtb;
      soldByProduct.set(item.productId, cur);
    }
    const bestSellingProducts = [...soldByProduct.entries()]
      .map(([productId, stats]) => ({ productId, ...stats }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 10);

    const totalOrdersCount = allOrders.length || 1;
    const telegramHealth =
      tgConns.length === 0
        ? "not_connected"
        : tgConns.some((c) => c.status === "expired")
        ? "expired"
        : tgConns.some((c) => c.status === "connected")
        ? "healthy"
        : "disconnected";

    return {
      kpis: {
        totalProducts: allProducts.length,
        activeProducts,
        outOfStockProducts,
        lowStockProducts,
        pendingOrdersCount: pendingOrders.length,
        confirmedOrdersCount: confirmedOrders.length,
        completedSalesCount: completedOrders.length,
        pendingReviewCount: pendingReviews.length,
        telegramHealth,
      },
      financials: {
        orderValueEtb: Math.round(orderValueEtb * 100) / 100,
        confirmedSalesEtb: Math.round(confirmedSalesEtb * 100) / 100,
        completedSalesEtb: Math.round(completedSalesEtb * 100) / 100,
        paymentsReceivedEtb: Math.round(paymentsReceivedEtb * 100) / 100,
        stockValuationCostEtb: Math.round(stockValuationCostEtb * 100) / 100,
        stockValuationRetailEtb: Math.round(stockValuationRetailEtb * 100) / 100,
      },
      rates: {
        completionRatePct: Math.round((completedOrders.length / totalOrdersCount) * 100),
        cancellationRatePct: Math.round((cancelledOrders.length / totalOrdersCount) * 100),
      },
      bestSellingProducts,
      recentActivity: {
        orders: allOrders.slice(0, 6),
        inventoryTransactions: recentTx,
        imports: recentImports,
      },
    };
  }
}
