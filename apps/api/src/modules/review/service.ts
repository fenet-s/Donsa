import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import {
  products,
  reviewItems,
  telegramMessages,
  telegramSources,
} from "../../db/schema.js";
import { badRequest, conflict, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { AuditService } from "../audit/service.js";
import { CatalogService } from "../catalog/service.js";
import { InventoryService } from "../inventory/service.js";

export interface ReviewDecisionInput {
  action: "approve" | "edit_approve" | "merge" | "reject" | "ignore";
  targetProductId?: string;
  productName?: string;
  description?: string;
  category?: string;
  sellingPriceEtb?: number;
  confirmedStockQuantity?: number;
  variants?: Array<{ label?: string; size?: string; color?: string; initialStock?: number }>;
  resolutionNote?: string;
}

export class ReviewService {
  private readonly audit: AuditService;

  constructor(
    private readonly db: AppDatabase,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService
  ) {
    this.audit = new AuditService(db);
  }

  list(businessId: string, status = "pending") {
    const items = this.db
      .select()
      .from(reviewItems)
      .where(
        status === "all"
          ? eq(reviewItems.businessId, businessId)
          : and(eq(reviewItems.businessId, businessId), eq(reviewItems.status, status))
      )
      .orderBy(desc(reviewItems.createdAt))
      .all();

    return items.map((item) => {
      const msg = this.db
        .select()
        .from(telegramMessages)
        .where(eq(telegramMessages.id, item.telegramMessageId))
        .get();
      const src = this.db
        .select()
        .from(telegramSources)
        .where(eq(telegramSources.id, item.sourceId))
        .get();
      const matchedProduct = item.matchedProductId
        ? this.db.select().from(products).where(eq(products.id, item.matchedProductId)).get()
        : null;

      let mediaMeta: Array<{ storageKey: string }> = [];
      if (msg?.mediaMetaJson) {
        try {
          mediaMeta = JSON.parse(msg.mediaMetaJson) as Array<{ storageKey: string }>;
        } catch {
          mediaMeta = [];
        }
      }

      return {
        ...item,
        suggestedPayload: JSON.parse(item.suggestedPayloadJson),
        source: src ? { id: src.id, title: src.title, sourceType: src.sourceType } : null,
        originalMessage: msg
          ? {
              id: msg.id,
              chatId: msg.chatId,
              messageId: msg.messageId,
              rawText: msg.rawText,
              telegramDateUtc: msg.telegramDateUtc,
              mediaUrls: mediaMeta.map((_, idx) => `/api/v1/public/telegram-media/${msg.id}/${idx}`),
            }
          : null,
        matchedProduct: matchedProduct
          ? {
              id: matchedProduct.id,
              name: matchedProduct.name,
              sellingPriceEtb: matchedProduct.sellingPriceEtb,
              status: matchedProduct.status,
            }
          : null,
      };
    });
  }

  decide(ctx: TenantContext, reviewId: string, input: ReviewDecisionInput) {
    const item = this.db
      .select()
      .from(reviewItems)
      .where(and(eq(reviewItems.id, reviewId), eq(reviewItems.businessId, ctx.businessId)))
      .get();
    if (!item) throw notFound("Review item not found.");
    if (item.status !== "pending") {
      throw conflict("ALREADY_RESOLVED", "This review item has already been resolved.");
    }

    const msg = this.db
      .select()
      .from(telegramMessages)
      .where(eq(telegramMessages.id, item.telegramMessageId))
      .get();
    const payload = JSON.parse(item.suggestedPayloadJson) as {
      products?: Array<{
        title?: string | null;
        description?: string | null;
        priceEtb?: number | null;
        explicitQuantity?: number | null;
        variants?: Array<{ size?: string; color?: string; rawLabel: string }>;
      }>;
    };
    const candidate = payload.products?.[0];
    let createdOrUpdatedProductId: string | null = null;

    if (input.action === "approve" || input.action === "edit_approve") {
      if (item.itemType === "price_update" && (input.targetProductId ?? item.matchedProductId)) {
        const targetId = (input.targetProductId ?? item.matchedProductId)!;
        const nextPrice = input.sellingPriceEtb ?? candidate?.priceEtb;
        if (typeof nextPrice !== "number" || nextPrice <= 0) {
          throw badRequest("PRICE_REQUIRED", "Valid price in ETB is required.");
        }
        this.catalog.updateProduct(ctx, targetId, { sellingPriceEtb: nextPrice });
        createdOrUpdatedProductId = targetId;
      } else if (item.itemType === "stock_update" && (input.targetProductId ?? item.matchedProductId)) {
        const targetId = (input.targetProductId ?? item.matchedProductId)!;
        const prod = this.catalog.getProduct(ctx.businessId, targetId);
        const targetVariant = prod.variants[0];
        if (!targetVariant) throw badRequest("NO_VARIANT", "Target product has no variants.");
        if (typeof input.confirmedStockQuantity === "number") {
          const delta = input.confirmedStockQuantity - targetVariant.onHand;
          if (delta !== 0) {
            this.inventory.adjustStock(ctx, {
              variantId: targetVariant.id,
              movementType: "adjustment",
              quantityDelta: delta,
              note: `Confirmed from Telegram review ${reviewId}`,
              idempotencyKey: `review-stock:${reviewId}`,
            });
          }
        }
        createdOrUpdatedProductId = targetId;
      } else {
        const finalName = input.productName?.trim() || candidate?.title?.trim();
        if (!finalName) {
          throw badRequest("PRODUCT_NAME_REQUIRED", "Provide a product name before approving.");
        }
        const finalPrice = input.sellingPriceEtb ?? candidate?.priceEtb ?? 0;
        const confirmedQty =
          typeof input.confirmedStockQuantity === "number"
            ? Math.max(0, Math.trunc(input.confirmedStockQuantity))
            : candidate?.explicitQuantity ?? 0;

        const variantInputs =
          input.variants && input.variants.length > 0
            ? input.variants
            : candidate?.variants && candidate.variants.length > 0
            ? candidate.variants.map((v, idx) => ({
                label: v.rawLabel,
                size: v.size,
                color: v.color,
                initialStock: idx === 0 ? confirmedQty : 0,
              }))
            : [{ label: "Default", initialStock: confirmedQty }];

        const created = this.catalog.createProduct(ctx, {
          name: finalName,
          description: input.description ?? candidate?.description ?? msg?.rawText ?? "",
          category: input.category ?? "General",
          sellingPriceEtb: finalPrice,
          status: "active",
          sourceId: item.sourceId,
          sourceChatId: msg?.chatId,
          sourceMessageId: msg?.messageId,
          provenance: "telegram_confirmed",
          variants: variantInputs,
        });
        createdOrUpdatedProductId = created.id;
      }
    } else if (input.action === "merge") {
      const targetId = input.targetProductId ?? item.matchedProductId;
      if (!targetId) {
        throw badRequest("TARGET_PRODUCT_REQUIRED", "Select an existing product to merge into.");
      }
      const existing = this.catalog.getProduct(ctx.businessId, targetId);
      if (typeof input.sellingPriceEtb === "number" && input.sellingPriceEtb > 0) {
        this.catalog.updateProduct(ctx, existing.id, { sellingPriceEtb: input.sellingPriceEtb });
      }
      if (typeof input.confirmedStockQuantity === "number" && existing.variants[0]) {
        const delta = input.confirmedStockQuantity;
        if (delta > 0) {
          this.inventory.adjustStock(ctx, {
            variantId: existing.variants[0].id,
            movementType: "restock",
            quantityDelta: delta,
            note: `Restocked via Telegram merge ${reviewId}`,
            idempotencyKey: `review-merge:${reviewId}`,
          });
        }
      }
      createdOrUpdatedProductId = existing.id;
    }

    const nextStatus =
      input.action === "approve"
        ? "approved"
        : input.action === "edit_approve"
        ? "edited_approved"
        : input.action === "merge"
        ? "merged"
        : input.action === "reject"
        ? "rejected"
        : "ignored";

    if (
      createdOrUpdatedProductId &&
      msg?.mediaMetaJson &&
      (nextStatus === "approved" || nextStatus === "edited_approved" || nextStatus === "merged")
    ) {
      try {
        const mediaItems = JSON.parse(msg.mediaMetaJson) as Array<{
          storageKey: string;
          sha256: string;
          mimeType: string;
          sizeBytes: number;
        }>;
        for (const m of mediaItems) {
          this.catalog.attachStoredImage(ctx, createdOrUpdatedProductId, m);
        }
      } catch {
        // ignore malformed media meta
      }
    }

    this.db
      .update(reviewItems)
      .set({
        status: nextStatus,
        matchedProductId: createdOrUpdatedProductId ?? item.matchedProductId,
        reviewedByUserId: ctx.userId,
        reviewedAt: new Date().toISOString(),
        resolutionNote: input.resolutionNote ?? null,
      })
      .where(and(eq(reviewItems.id, reviewId), eq(reviewItems.businessId, ctx.businessId)))
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: `review.${nextStatus}`,
      targetType: "review_item",
      targetId: reviewId,
      details: { productId: createdOrUpdatedProductId },
    });

    return { reviewId, status: nextStatus, productId: createdOrUpdatedProductId };
  }
}
