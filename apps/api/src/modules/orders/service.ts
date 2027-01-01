import { and, desc, eq } from "drizzle-orm";
import { ALLOWED_ORDER_TRANSITIONS, type OrderStatus } from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import {
  customers,
  orderItems,
  orders,
  paymentRecords,
  products,
  productVariants,
} from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { badRequest, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { AuditService } from "../audit/service.js";
import { InventoryService } from "../inventory/service.js";
import { NotificationsService } from "../notifications/service.js";

const RESERVED_STATUSES = new Set<OrderStatus>(["confirmed", "processing", "ready"]);

export class OrdersService {
  private readonly audit: AuditService;
  private readonly notifications: NotificationsService;

  constructor(
    private readonly db: AppDatabase,
    private readonly inventory: InventoryService
  ) {
    this.audit = new AuditService(db);
    this.notifications = new NotificationsService(db);
  }

  listOrders(businessId: string, status?: string) {
    const allOrders = this.db
      .select()
      .from(orders)
      .where(
        status && status !== "all"
          ? and(eq(orders.businessId, businessId), eq(orders.status, status))
          : eq(orders.businessId, businessId)
      )
      .orderBy(desc(orders.createdAt))
      .all();

    const items = this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.businessId, businessId))
      .all();
    const custs = this.db
      .select()
      .from(customers)
      .where(eq(customers.businessId, businessId))
      .all();
    const custMap = new Map(custs.map((c) => [c.id, c]));

    return allOrders.map((o) => ({
      ...o,
      customer: o.customerId ? custMap.get(o.customerId) ?? null : null,
      items: items.filter((i) => i.orderId === o.id),
    }));
  }

  getOrder(businessId: string, orderId: string) {
    const order = this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.businessId, businessId)))
      .get();
    if (!order) throw notFound("Order not found.");

    const items = this.db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.businessId, businessId)))
      .all();
    const payments = this.db
      .select()
      .from(paymentRecords)
      .where(and(eq(paymentRecords.orderId, orderId), eq(paymentRecords.businessId, businessId)))
      .all();
    const customer = order.customerId
      ? this.db.select().from(customers).where(eq(customers.id, order.customerId)).get() ?? null
      : null;

    return { ...order, customer, items, payments };
  }

  createOrder(
    ctx: TenantContext,
    input: {
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      source?: "manual" | "telegram_detected" | "storefront";
      confirmImmediately?: boolean;
      deliveryOrPickupInfo?: string;
      notes?: string;
      sourceTelegramMessageId?: string;
      items: Array<{ variantId: string; quantity: number }>;
    }
  ) {
    if (!input.items || input.items.length === 0) {
      throw badRequest("EMPTY_ORDER", "Order must contain at least one item.");
    }

    const orderId = newId("ord");
    const now = new Date().toISOString();
    const initialStatus: OrderStatus = input.confirmImmediately ? "confirmed" : "pending";

    this.db.transaction((tx) => {
      let resolvedCustomerId = input.customerId ?? null;
      if (resolvedCustomerId) {
        const cust = tx
          .select()
          .from(customers)
          .where(and(eq(customers.id, resolvedCustomerId), eq(customers.businessId, ctx.businessId)))
          .get();
        if (!cust) throw notFound("Customer not found.");
      } else if (input.customerName?.trim()) {
        resolvedCustomerId = newId("cus");
        tx.insert(customers)
          .values({
            id: resolvedCustomerId,
            businessId: ctx.businessId,
            name: input.customerName.trim(),
            phone: input.customerPhone?.trim() || null,
            preferredLang: "en",
            notes: "",
            status: "active",
            totalOrdersCount: 0,
            totalSpentEtb: 0,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const existingCount = tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.businessId, ctx.businessId))
        .all().length;
      const orderNumber = `DNS-${1001 + existingCount}`;

      let totalEtb = 0;
      const preparedItems: Array<{
        id: string;
        productId: string;
        variantId: string;
        productNameSnapshot: string;
        variantLabelSnapshot: string;
        quantity: number;
        unitPriceEtb: number;
        lineTotalEtb: number;
      }> = [];

      // Aggregate quantities per variant to avoid partial reservations if same variant appears twice
      const qtyByVariant = new Map<string, number>();

      for (const line of input.items) {
        if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
          throw badRequest("INVALID_QTY", "Order item quantity must be a positive integer.");
        }
        const variant = tx
          .select()
          .from(productVariants)
          .where(
            and(
              eq(productVariants.id, line.variantId),
              eq(productVariants.businessId, ctx.businessId)
            )
          )
          .get();
        if (!variant) throw notFound(`Variant ${line.variantId} not found.`);

        const product = tx
          .select()
          .from(products)
          .where(and(eq(products.id, variant.productId), eq(products.businessId, ctx.businessId)))
          .get();
        if (!product) throw notFound("Product not found.");

        const unitPriceEtb = variant.sellingPriceEtb ?? product.sellingPriceEtb;
        const lineTotalEtb = Math.round(unitPriceEtb * line.quantity * 100) / 100;
        totalEtb += lineTotalEtb;

        preparedItems.push({
          id: newId("oit"),
          productId: product.id,
          variantId: variant.id,
          productNameSnapshot: product.name,
          variantLabelSnapshot: variant.label,
          quantity: line.quantity,
          unitPriceEtb,
          lineTotalEtb,
        });

        qtyByVariant.set(variant.id, (qtyByVariant.get(variant.id) ?? 0) + line.quantity);
      }

      tx.insert(orders)
        .values({
          id: orderId,
          businessId: ctx.businessId,
          orderNumber,
          customerId: resolvedCustomerId,
          source: input.source ?? "manual",
          status: initialStatus,
          paymentStatus: "unpaid",
          totalEtb: Math.round(totalEtb * 100) / 100,
          paidEtb: 0,
          deliveryOrPickupInfo: input.deliveryOrPickupInfo?.trim() ?? "",
          notes: input.notes?.trim() ?? "",
          sourceTelegramMessageId: input.sourceTelegramMessageId ?? null,
          createdByUserId: ctx.userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      for (const item of preparedItems) {
        tx.insert(orderItems)
          .values({
            businessId: ctx.businessId,
            orderId,
            ...item,
          })
          .run();
      }

      if (initialStatus === "confirmed") {
        for (const [variantId, totalQty] of qtyByVariant.entries()) {
          this.inventory.reserveInTx(tx, ctx.businessId, variantId, totalQty, orderId, ctx.userId);
        }
      }
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "order.created",
      targetType: "order",
      targetId: orderId,
      details: { status: initialStatus },
    });

    this.notifications.notify({
      businessId: ctx.businessId,
      type: "order_created",
      title: "New order recorded",
      body: `Order ${orderId} created (${initialStatus}).`,
      metadata: { orderId },
    });

    return this.getOrder(ctx.businessId, orderId);
  }

  transitionOrder(ctx: TenantContext, orderId: string, nextStatus: OrderStatus) {
    this.db.transaction((tx) => {
      const order = tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.businessId, ctx.businessId)))
        .get();
      if (!order) throw notFound("Order not found.");

      const currentStatus = order.status as OrderStatus;
      if (currentStatus === nextStatus) return;

      const allowed = ALLOWED_ORDER_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(nextStatus)) {
        throw badRequest(
          "INVALID_ORDER_TRANSITION",
          `Cannot transition order from '${currentStatus}' to '${nextStatus}'.`
        );
      }

      const items = tx
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.orderId, orderId), eq(orderItems.businessId, ctx.businessId)))
        .all();

      const qtyByVariant = new Map<string, number>();
      for (const item of items) {
        qtyByVariant.set(item.variantId, (qtyByVariant.get(item.variantId) ?? 0) + item.quantity);
      }

      const wasReserved = RESERVED_STATUSES.has(currentStatus);

      if (!wasReserved && nextStatus === "confirmed") {
        for (const [variantId, qty] of qtyByVariant.entries()) {
          this.inventory.reserveInTx(tx, ctx.businessId, variantId, qty, orderId, ctx.userId);
        }
      } else if (nextStatus === "completed") {
        for (const [variantId, qty] of qtyByVariant.entries()) {
          this.inventory.commitSaleInTx(tx, ctx.businessId, variantId, qty, orderId, ctx.userId, wasReserved);
        }
        if (order.customerId) {
          const cust = tx.select().from(customers).where(eq(customers.id, order.customerId)).get();
          if (cust) {
            tx.update(customers)
              .set({
                totalOrdersCount: cust.totalOrdersCount + 1,
                totalSpentEtb: Math.round((cust.totalSpentEtb + order.totalEtb) * 100) / 100,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(customers.id, cust.id))
              .run();
          }
        }
      } else if (wasReserved && nextStatus === "cancelled") {
        for (const [variantId, qty] of qtyByVariant.entries()) {
          this.inventory.releaseReservationInTx(tx, ctx.businessId, variantId, qty, orderId, ctx.userId);
        }
      }

      tx.update(orders)
        .set({ status: nextStatus, updatedAt: new Date().toISOString() })
        .where(and(eq(orders.id, orderId), eq(orders.businessId, ctx.businessId)))
        .run();
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: `order.${nextStatus}`,
      targetType: "order",
      targetId: orderId,
    });

    return this.getOrder(ctx.businessId, orderId);
  }

  recordPayment(
    ctx: TenantContext,
    orderId: string,
    input: {
      amountEtb: number;
      method?: "cash" | "telebirr_manual" | "bank_transfer" | "other";
      reference?: string;
    }
  ) {
    if (!Number.isFinite(input.amountEtb) || input.amountEtb <= 0) {
      throw badRequest("INVALID_PAYMENT", "Payment amount must be positive.");
    }

    this.db.transaction((tx) => {
      const order = tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.businessId, ctx.businessId)))
        .get();
      if (!order) throw notFound("Order not found.");

      const now = new Date().toISOString();
      tx.insert(paymentRecords)
        .values({
          id: newId("pay"),
          businessId: ctx.businessId,
          orderId,
          amountEtb: input.amountEtb,
          method: input.method ?? "cash",
          reference: input.reference ?? null,
          recordedByUserId: ctx.userId,
          recordedAt: now,
        })
        .run();

      const nextPaid = Math.round((order.paidEtb + input.amountEtb) * 100) / 100;
      const paymentStatus = nextPaid >= order.totalEtb ? "paid" : nextPaid > 0 ? "partial" : "unpaid";

      tx.update(orders)
        .set({ paidEtb: nextPaid, paymentStatus, updatedAt: now })
        .where(eq(orders.id, orderId))
        .run();
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "order.payment_recorded",
      targetType: "order",
      targetId: orderId,
      details: { amountEtb: input.amountEtb, method: input.method ?? "cash" },
    });

    return this.getOrder(ctx.businessId, orderId);
  }
}
