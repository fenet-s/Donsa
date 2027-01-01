import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import {
  businessSettings,
  inventoryBalances,
  inventoryTransactions,
  productImages,
  products,
  productVariants,
} from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { badRequest, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { detectImageMimeFromMagicBytes, type FileStorage } from "../../core/storage.js";
import { AuditService } from "../audit/service.js";
import { BillingService } from "../billing/service.js";

const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB post-client-compression

export interface CreateVariantInput {
  label?: string;
  size?: string;
  color?: string;
  model?: string;
  material?: string;
  sku?: string;
  sellingPriceEtb?: number;
  initialStock?: number;
  lowStockThreshold?: number;
}

export class CatalogService {
  private readonly audit: AuditService;
  private readonly billing: BillingService;

  constructor(
    private readonly db: AppDatabase,
    private readonly storage: FileStorage
  ) {
    this.audit = new AuditService(db);
    this.billing = new BillingService(db);
  }

  listProducts(
    businessId: string,
    opts?: { status?: string; search?: string; category?: string }
  ) {
    const allProducts = this.db
      .select()
      .from(products)
      .where(eq(products.businessId, businessId))
      .orderBy(desc(products.updatedAt))
      .all();

    const filtered = allProducts.filter((p) => {
      if (opts?.status && opts.status !== "all" && p.status !== opts.status) return false;
      if (opts?.category && opts.category !== "all" && p.category !== opts.category) return false;
      if (opts?.search) {
        const q = opts.search.toLowerCase();
        if (
          !p.name.toLowerCase().includes(q) &&
          !p.description.toLowerCase().includes(q) &&
          !(p.sku ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    const variants = this.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.businessId, businessId))
      .all();
    const balances = this.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.businessId, businessId))
      .all();
    const images = this.db
      .select()
      .from(productImages)
      .where(eq(productImages.businessId, businessId))
      .all();

    const balMap = new Map(balances.map((b) => [b.variantId, b]));
    return filtered.map((p) => {
      const pVariants = variants
        .filter((v) => v.productId === p.id)
        .map((v) => {
          const b = balMap.get(v.id);
          return {
            ...v,
            onHand: b?.onHand ?? 0,
            reserved: b?.reserved ?? 0,
            available: (b?.onHand ?? 0) - (b?.reserved ?? 0),
            lowStockThreshold: b?.lowStockThreshold ?? 3,
          };
        });
      const pImages = images
        .filter((img) => img.productId === p.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((img) => ({ ...img, url: `/api/v1/public/media/${img.id}` }));
      const totalAvailable = pVariants.reduce((sum, v) => sum + v.available, 0);
      return { ...p, variants: pVariants, images: pImages, totalAvailable };
    });
  }

  getProduct(businessId: string, productId: string) {
    const prod = this.listProducts(businessId).find((p) => p.id === productId);
    if (!prod) throw notFound("Product not found.");
    return prod;
  }

  createProduct(
    ctx: TenantContext,
    input: {
      name: string;
      description?: string;
      category?: string;
      sku?: string;
      sellingPriceEtb: number;
      costPriceEtb?: number;
      status?: "draft" | "active" | "out_of_stock" | "archived";
      sourceId?: string;
      sourceChatId?: string;
      sourceMessageId?: string;
      provenance?: "manual" | "telegram_confirmed";
      variants?: CreateVariantInput[];
    }
  ) {
    const existingCount = this.db
      .select()
      .from(products)
      .where(eq(products.businessId, ctx.businessId))
      .all().length;
    this.billing.assertCanConsume(ctx.businessId, "max_products", existingCount);

    const settings = this.db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.businessId, ctx.businessId))
      .get();
    const defaultThreshold = settings?.lowStockDefaultThreshold ?? 3;

    const productId = newId("prd");
    const now = new Date().toISOString();
    const variantsInput: CreateVariantInput[] =
      input.variants && input.variants.length > 0 ? input.variants : [{ label: "Default", initialStock: 0 }];

    this.db.transaction((tx) => {
      tx.insert(products)
        .values({
          id: productId,
          businessId: ctx.businessId,
          name: input.name.trim(),
          description: input.description?.trim() ?? "",
          category: input.category?.trim() || "General",
          sku: input.sku?.trim() || null,
          sellingPriceEtb: input.sellingPriceEtb,
          costPriceEtb: input.costPriceEtb ?? null,
          status: input.status ?? "active",
          sourceId: input.sourceId ?? null,
          sourceChatId: input.sourceChatId ?? null,
          sourceMessageId: input.sourceMessageId ?? null,
          provenance: input.provenance ?? "manual",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      for (const v of variantsInput) {
        const variantId = newId("var");
        const initQty = Math.max(0, Math.trunc(v.initialStock ?? 0));
        const label =
          v.label?.trim() ||
          [v.size, v.color, v.model, v.material].filter(Boolean).join(" / ") ||
          "Default";

        tx.insert(productVariants)
          .values({
            id: variantId,
            businessId: ctx.businessId,
            productId,
            label,
            size: v.size ?? null,
            color: v.color ?? null,
            model: v.model ?? null,
            material: v.material ?? null,
            sku: v.sku ?? null,
            sellingPriceEtb: v.sellingPriceEtb ?? null,
            isActive: true,
            createdAt: now,
          })
          .run();

        tx.insert(inventoryBalances)
          .values({
            variantId,
            businessId: ctx.businessId,
            productId,
            onHand: initQty,
            reserved: 0,
            lowStockThreshold: v.lowStockThreshold ?? defaultThreshold,
            updatedAt: now,
          })
          .run();

        if (initQty > 0) {
          tx.insert(inventoryTransactions)
            .values({
              id: newId("itx"),
              businessId: ctx.businessId,
              productId,
              variantId,
              movementType: "initial",
              quantityDelta: initQty,
              reservedDelta: 0,
              balanceAfterOnHand: initQty,
              balanceAfterReserved: 0,
              referenceType: "product_create",
              referenceId: productId,
              actorUserId: ctx.userId,
              note: "Opening stock on product creation",
              idempotencyKey: `init:${variantId}`,
              createdAt: now,
            })
            .run();
        }
      }
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "product.created",
      targetType: "product",
      targetId: productId,
    });

    return this.getProduct(ctx.businessId, productId);
  }

  updateProduct(
    ctx: TenantContext,
    productId: string,
    updates: Partial<{
      name: string;
      description: string;
      category: string;
      sku: string | null;
      sellingPriceEtb: number;
      costPriceEtb: number | null;
      status: "draft" | "active" | "out_of_stock" | "archived";
    }>
  ) {
    const existing = this.db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
      .get();
    if (!existing) throw notFound("Product not found.");

    this.db
      .update(products)
      .set({ ...updates, updatedAt: new Date().toISOString() })
      .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "product.updated",
      targetType: "product",
      targetId: productId,
    });

    return this.getProduct(ctx.businessId, productId);
  }

  addVariant(ctx: TenantContext, productId: string, v: CreateVariantInput) {
    const prod = this.db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
      .get();
    if (!prod) throw notFound("Product not found.");

    const variantId = newId("var");
    const now = new Date().toISOString();
    const initQty = Math.max(0, Math.trunc(v.initialStock ?? 0));
    const label =
      v.label?.trim() ||
      [v.size, v.color, v.model, v.material].filter(Boolean).join(" / ") ||
      "Variant";

    this.db.transaction((tx) => {
      tx.insert(productVariants)
        .values({
          id: variantId,
          businessId: ctx.businessId,
          productId,
          label,
          size: v.size ?? null,
          color: v.color ?? null,
          model: v.model ?? null,
          material: v.material ?? null,
          sku: v.sku ?? null,
          sellingPriceEtb: v.sellingPriceEtb ?? null,
          isActive: true,
          createdAt: now,
        })
        .run();

      tx.insert(inventoryBalances)
        .values({
          variantId,
          businessId: ctx.businessId,
          productId,
          onHand: initQty,
          reserved: 0,
          lowStockThreshold: v.lowStockThreshold ?? 3,
          updatedAt: now,
        })
        .run();

      if (initQty > 0) {
        tx.insert(inventoryTransactions)
          .values({
            id: newId("itx"),
            businessId: ctx.businessId,
            productId,
            variantId,
            movementType: "initial",
            quantityDelta: initQty,
            reservedDelta: 0,
            balanceAfterOnHand: initQty,
            balanceAfterReserved: 0,
            referenceType: "variant_create",
            referenceId: variantId,
            actorUserId: ctx.userId,
            note: "Initial variant stock",
            idempotencyKey: `init:${variantId}`,
            createdAt: now,
          })
          .run();
      }
    });

    return this.getProduct(ctx.businessId, productId);
  }

  async uploadProductImage(ctx: TenantContext, productId: string, fileBytes: Buffer) {
    const prod = this.db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
      .get();
    if (!prod) throw notFound("Product not found.");

    if (fileBytes.length === 0 || fileBytes.length > MAX_UPLOAD_BYTES) {
      throw badRequest("INVALID_IMAGE_SIZE", "Compressed image must be between 1 byte and 1 MB.");
    }

    const mimeType = detectImageMimeFromMagicBytes(fileBytes);
    if (!mimeType) {
      throw badRequest("INVALID_IMAGE_TYPE", "Only JPEG, PNG, and WebP images are supported.");
    }

    const imageId = newId("img");
    const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
    const key = `${ctx.businessId}/products/${productId}/${imageId}.${ext}`;
    const stored = await this.storage.put(key, fileBytes, mimeType);

    const existingImages = this.db
      .select()
      .from(productImages)
      .where(and(eq(productImages.businessId, ctx.businessId), eq(productImages.productId, productId)))
      .all();

    this.db
      .insert(productImages)
      .values({
        id: imageId,
        businessId: ctx.businessId,
        productId,
        storageKey: stored.key,
        sha256: stored.sha256,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        sortOrder: existingImages.length,
        createdAt: new Date().toISOString(),
      })
      .run();

    return { id: imageId, url: `/api/v1/public/media/${imageId}`, ...stored };
  }

  attachStoredImage(
    ctx: TenantContext,
    productId: string,
    meta: { storageKey: string; sha256: string; mimeType: string; sizeBytes: number }
  ) {
    const existingImages = this.db
      .select()
      .from(productImages)
      .where(and(eq(productImages.businessId, ctx.businessId), eq(productImages.productId, productId)))
      .all();
    if (existingImages.some((img) => img.sha256 === meta.sha256)) {
      return null;
    }

    const imageId = newId("img");
    this.db
      .insert(productImages)
      .values({
        id: imageId,
        businessId: ctx.businessId,
        productId,
        storageKey: meta.storageKey,
        sha256: meta.sha256,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes,
        sortOrder: existingImages.length,
        createdAt: new Date().toISOString(),
      })
      .run();

    return { id: imageId, url: `/api/v1/public/media/${imageId}` };
  }

  async getImageFile(imageId: string) {
    const img = this.db.select().from(productImages).where(eq(productImages.id, imageId)).get();
    if (!img) return null;
    return this.storage.get(img.storageKey);
  }
}
