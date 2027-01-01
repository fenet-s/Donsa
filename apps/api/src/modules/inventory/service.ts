import { and, desc, eq } from "drizzle-orm";
import type { InventoryMovementType } from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import {
  inventoryBalances,
  inventoryTransactions,
  products,
  productVariants,
} from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { badRequest, conflict, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { AuditService } from "../audit/service.js";
import { NotificationsService } from "../notifications/service.js";

export type DbOrTx = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export class InventoryService {
  private readonly audit: AuditService;
  private readonly notifications: NotificationsService;

  constructor(private readonly db: AppDatabase) {
    this.audit = new AuditService(db);
    this.notifications = new NotificationsService(db);
  }

  private applyMovementInTx(
    tx: DbOrTx,
    input: {
      businessId: string;
      variantId: string;
      movementType: InventoryMovementType;
      quantityDelta: number;
      reservedDelta?: number;
      referenceType?: string;
      referenceId?: string;
      actorUserId?: string | null;
      note?: string;
      idempotencyKey?: string;
    }
  ) {
    if (input.idempotencyKey) {
      const existing = tx
        .select()
        .from(inventoryTransactions)
        .where(eq(inventoryTransactions.idempotencyKey, input.idempotencyKey))
        .get();
      if (existing) {
        return { transaction: existing, deduplicated: true };
      }
    }

    const bal = tx
      .select()
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.variantId, input.variantId),
          eq(inventoryBalances.businessId, input.businessId)
        )
      )
      .get();

    if (!bal) {
      throw notFound(`Inventory balance not found for variant ${input.variantId}`);
    }

    const reservedDelta = input.reservedDelta ?? 0;
    const nextOnHand = bal.onHand + input.quantityDelta;
    const nextReserved = bal.reserved + reservedDelta;

    if (nextOnHand < 0) {
      throw conflict("INSUFFICIENT_STOCK", "On-hand stock cannot become negative.", {
        variantId: input.variantId,
        onHand: bal.onHand,
        requestedDelta: input.quantityDelta,
      });
    }
    if (nextReserved < 0) {
      throw conflict("INVALID_RESERVATION", "Reserved stock cannot become negative.");
    }
    if (nextOnHand - nextReserved < 0) {
      throw conflict("INSUFFICIENT_AVAILABLE_STOCK", "Available stock is insufficient.", {
        variantId: input.variantId,
        available: bal.onHand - bal.reserved,
      });
    }

    const now = new Date().toISOString();
    tx.update(inventoryBalances)
      .set({ onHand: nextOnHand, reserved: nextReserved, updatedAt: now })
      .where(eq(inventoryBalances.variantId, bal.variantId))
      .run();

    const txRow = {
      id: newId("itx"),
      businessId: input.businessId,
      productId: bal.productId,
      variantId: bal.variantId,
      movementType: input.movementType,
      quantityDelta: input.quantityDelta,
      reservedDelta,
      balanceAfterOnHand: nextOnHand,
      balanceAfterReserved: nextReserved,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      actorUserId: input.actorUserId ?? null,
      note: input.note ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      createdAt: now,
    };

    tx.insert(inventoryTransactions).values(txRow).run();

    // Sync product status between active and out_of_stock automatically
    const product = tx
      .select()
      .from(products)
      .where(and(eq(products.id, bal.productId), eq(products.businessId, input.businessId)))
      .get();

    if (product && (product.status === "active" || product.status === "out_of_stock")) {
      const siblingBalances = tx
        .select()
        .from(inventoryBalances)
        .where(
          and(eq(inventoryBalances.businessId, input.businessId), eq(inventoryBalances.productId, bal.productId))
        )
        .all();
      const totalAvailable = siblingBalances.reduce((sum, b) => sum + (b.onHand - b.reserved), 0);
      const targetStatus = totalAvailable <= 0 ? "out_of_stock" : "active";
      if (product.status !== targetStatus) {
        tx.update(products)
          .set({ status: targetStatus, updatedAt: now })
          .where(eq(products.id, product.id))
          .run();
      }
    }

    return {
      transaction: txRow,
      deduplicated: false,
      lowStockTriggered: nextOnHand - nextReserved <= bal.lowStockThreshold,
      productId: bal.productId,
      availableAfter: nextOnHand - nextReserved,
    };
  }

  adjustStock(
    ctx: TenantContext,
    input: {
      variantId: string;
      movementType: Exclude<InventoryMovementType, "reservation" | "release" | "sale">;
      quantityDelta: number;
      lowStockThreshold?: number;
      note?: string;
      idempotencyKey?: string;
    }
  ) {
    if (!Number.isInteger(input.quantityDelta)) {
      throw badRequest("INVALID_QUANTITY", "Quantity change must be an integer.");
    }
    if (
      (input.movementType === "restock" || input.movementType === "return" || input.movementType === "initial") &&
      input.quantityDelta < 0
    ) {
      throw badRequest("INVALID_DELTA", `${input.movementType} requires a non-negative quantity.`);
    }
    if (input.movementType === "damage" && input.quantityDelta > 0) {
      input.quantityDelta = -Math.abs(input.quantityDelta);
    }

    const result = this.db.transaction((tx) => {
      if (typeof input.lowStockThreshold === "number" && input.lowStockThreshold >= 0) {
        tx.update(inventoryBalances)
          .set({ lowStockThreshold: input.lowStockThreshold, updatedAt: new Date().toISOString() })
          .where(
            and(
              eq(inventoryBalances.variantId, input.variantId),
              eq(inventoryBalances.businessId, ctx.businessId)
            )
          )
          .run();
      }
      return this.applyMovementInTx(tx, {
        businessId: ctx.businessId,
        variantId: input.variantId,
        movementType: input.movementType,
        quantityDelta: input.quantityDelta,
        referenceType: "manual",
        actorUserId: ctx.userId,
        note: input.note,
        idempotencyKey: input.idempotencyKey,
      });
    });

    if (!result.deduplicated) {
      this.audit.record({
        businessId: ctx.businessId,
        actorUserId: ctx.userId,
        actorRole: ctx.roleName,
        action: `inventory.${input.movementType}`,
        targetType: "product_variant",
        targetId: input.variantId,
        details: { quantityDelta: input.quantityDelta },
      });
      if ("lowStockTriggered" in result && result.lowStockTriggered) {
        this.notifications.notify({
          businessId: ctx.businessId,
          type: "low_stock",
          title: "Low stock alert",
          body: `Variant ${input.variantId} has ${result.availableAfter} unit(s) available.`,
          metadata: { variantId: input.variantId, productId: result.productId },
        });
      }
    }

    return result;
  }

  reserveInTx(
    tx: DbOrTx,
    businessId: string,
    variantId: string,
    quantity: number,
    orderId: string,
    actorUserId: string | null
  ) {
    return this.applyMovementInTx(tx, {
      businessId,
      variantId,
      movementType: "reservation",
      quantityDelta: 0,
      reservedDelta: quantity,
      referenceType: "order",
      referenceId: orderId,
      actorUserId,
      note: `Reserved for order ${orderId}`,
      idempotencyKey: `order-reserve:${orderId}:${variantId}`,
    });
  }

  releaseReservationInTx(
    tx: DbOrTx,
    businessId: string,
    variantId: string,
    quantity: number,
    orderId: string,
    actorUserId: string | null
  ) {
    return this.applyMovementInTx(tx, {
      businessId,
      variantId,
      movementType: "release",
      quantityDelta: 0,
      reservedDelta: -quantity,
      referenceType: "order",
      referenceId: orderId,
      actorUserId,
      note: `Reservation released for order ${orderId}`,
      idempotencyKey: `order-release:${orderId}:${variantId}`,
    });
  }

  commitSaleInTx(
    tx: DbOrTx,
    businessId: string,
    variantId: string,
    quantity: number,
    orderId: string,
    actorUserId: string | null,
    wasReserved: boolean
  ) {
    return this.applyMovementInTx(tx, {
      businessId,
      variantId,
      movementType: "sale",
      quantityDelta: -quantity,
      reservedDelta: wasReserved ? -quantity : 0,
      referenceType: "order",
      referenceId: orderId,
      actorUserId,
      note: `Sale completed for order ${orderId}`,
      idempotencyKey: `order-complete:${orderId}:${variantId}`,
    });
  }

  listInventory(businessId: string, filter?: "low" | "out" | "all") {
    const rows = this.db
      .select({
        variantId: inventoryBalances.variantId,
        productId: inventoryBalances.productId,
        productName: products.name,
        productStatus: products.status,
        category: products.category,
        sellingPriceEtb: productVariants.sellingPriceEtb,
        productPriceEtb: products.sellingPriceEtb,
        variantLabel: productVariants.label,
        size: productVariants.size,
        color: productVariants.color,
        sku: productVariants.sku,
        onHand: inventoryBalances.onHand,
        reserved: inventoryBalances.reserved,
        lowStockThreshold: inventoryBalances.lowStockThreshold,
        updatedAt: inventoryBalances.updatedAt,
      })
      .from(inventoryBalances)
      .innerJoin(products, eq(inventoryBalances.productId, products.id))
      .innerJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
      .where(eq(inventoryBalances.businessId, businessId))
      .all()
      .map((r) => ({
        ...r,
        effectivePriceEtb: r.sellingPriceEtb ?? r.productPriceEtb,
        available: r.onHand - r.reserved,
        isLowStock: r.onHand - r.reserved > 0 && r.onHand - r.reserved <= r.lowStockThreshold,
        isOutOfStock: r.onHand - r.reserved <= 0,
      }));

    if (filter === "low") return rows.filter((r) => r.isLowStock);
    if (filter === "out") return rows.filter((r) => r.isOutOfStock);
    return rows;
  }

  listTransactions(businessId: string, variantId?: string, limit = 100) {
    const whereClause = variantId
      ? and(eq(inventoryTransactions.businessId, businessId), eq(inventoryTransactions.variantId, variantId))
      : eq(inventoryTransactions.businessId, businessId);

    return this.db
      .select()
      .from(inventoryTransactions)
      .where(whereClause)
      .orderBy(desc(inventoryTransactions.createdAt))
      .limit(limit)
      .all();
  }
}
