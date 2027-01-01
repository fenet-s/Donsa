import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { z, ZodError } from "zod";
import {
  BUSINESS_CATEGORIES,
  CreateBusinessSchema,
  INVENTORY_MOVEMENT_TYPES,
  LoginInputSchema,
  ORDER_STATUSES,
  RegisterInputSchema,
} from "@donsa/shared";
import { loadConfig, type AppConfig } from "./core/config.js";
import { sha256Hex } from "./core/crypto.js";
import { createDbConnection, type DbHandle } from "./db/client.js";
import { seedPlansAndEntitlements } from "./db/seed.js";
import { StructuredLogger } from "./core/logger.js";
import { LocalDiskStorage, type FileStorage } from "./core/storage.js";
import { AppError, badRequest, forbidden, notFound, unauthorized } from "./core/errors.js";
import { requirePermission, requireTenant, type AuthContext } from "./core/context.js";
import { AuditService } from "./modules/audit/service.js";
import { BillingService } from "./modules/billing/service.js";
import { NotificationsService } from "./modules/notifications/service.js";
import { IdentityService } from "./modules/identity/service.js";
import { TenancyService } from "./modules/tenancy/service.js";
import { InventoryService } from "./modules/inventory/service.js";
import { CatalogService } from "./modules/catalog/service.js";
import { TelegramService } from "./modules/telegram/service.js";
import { HttpTelegramBotTransport, type TelegramBotTransport } from "./modules/telegram/botClient.js";
import { ExtractionService } from "./modules/extraction/service.js";
import { IngestionService } from "./modules/ingestion/service.js";
import { ReviewService } from "./modules/review/service.js";
import { CustomersService } from "./modules/customers/service.js";
import { OrdersService } from "./modules/orders/service.js";
import { AnalyticsService } from "./modules/analytics/service.js";
import { and, eq } from "drizzle-orm";
import { businesses, telegramMessages, telegramSources } from "./db/schema.js";

export interface AppContext {
  app: FastifyInstance;
  dbHandle: DbHandle;
  config: AppConfig;
  storage: FileStorage;
  botTransport: TelegramBotTransport;
  services: {
    identity: IdentityService;
    tenancy: TenancyService;
    inventory: InventoryService;
    catalog: CatalogService;
    telegram: TelegramService;
    extraction: ExtractionService;
    ingestion: IngestionService;
    review: ReviewService;
    customers: CustomersService;
    orders: OrdersService;
    analytics: AnalyticsService;
    billing: BillingService;
    notifications: NotificationsService;
    audit: AuditService;
  };
}

export async function buildApp(
  configOverrides: Partial<AppConfig> = {},
  customStorage?: FileStorage,
  customBotTransport?: TelegramBotTransport
): Promise<AppContext> {
  const config = loadConfig(configOverrides);
  const logger = new StructuredLogger(config.nodeEnv === "test");
  const dbHandle = createDbConnection(config.databaseUrl);
  seedPlansAndEntitlements(dbHandle.db);

  const storage = customStorage ?? new LocalDiskStorage(config.storageDir);
  const botTransport = customBotTransport ?? new HttpTelegramBotTransport(config.telegramBotToken);
  const audit = new AuditService(dbHandle.db);
  const billing = new BillingService(dbHandle.db);
  const notifications = new NotificationsService(dbHandle.db);
  const identity = new IdentityService(dbHandle.db);
  const tenancy = new TenancyService(dbHandle.db);
  const inventory = new InventoryService(dbHandle.db);
  const catalog = new CatalogService(dbHandle.db, storage);
  const telegram = new TelegramService(dbHandle.db, config);
  const extraction = new ExtractionService(config);
  const ingestion = new IngestionService(dbHandle.db, extraction);
  const review = new ReviewService(dbHandle.db, catalog, inventory);
  const customers = new CustomersService(dbHandle.db);
  const orders = new OrdersService(dbHandle.db, inventory);
  const analytics = new AnalyticsService(dbHandle.db);

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true, credentials: true });
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024 } });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload.",
          details: err.flatten(),
        },
      });
    }
    logger.error("Unhandled request error", {
      path: request.url,
      method: request.method,
      err: err instanceof Error ? err.message : String(err),
    });
    return reply.status(500).send({
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." },
    });
  });

  function extractToken(authHeader?: string): string | undefined {
    if (!authHeader) return undefined;
    const [scheme, token] = authHeader.split(" ");
    return scheme?.toLowerCase() === "bearer" ? token : undefined;
  }

  function getAuth(request: { headers: Record<string, string | string[] | undefined> }): AuthContext | null {
    const token = extractToken(
      typeof request.headers.authorization === "string" ? request.headers.authorization : undefined
    );
    const reqBiz =
      typeof request.headers["x-business-id"] === "string"
        ? request.headers["x-business-id"]
        : undefined;
    return identity.resolveAuthContext(token, reqBiz);
  }

  // Health
  app.get("/api/v1/health", async () => ({
    ok: true,
    service: "donsa-api",
    ts: new Date().toISOString(),
  }));

  // Identity & Auth
  app.post("/api/v1/auth/register", async (req, reply) => {
    const body = RegisterInputSchema.parse(req.body);
    return reply.status(201).send(identity.register(body));
  });

  app.post("/api/v1/auth/login", async (req) => {
    const body = LoginInputSchema.parse(req.body);
    return identity.login(body);
  });

  app.post("/api/v1/auth/telegram-miniapp", async (req) => {
    const body = z.object({ initData: z.string().min(1) }).parse(req.body);
    return identity.loginWithTelegramMiniApp(body.initData, config.telegramBotToken);
  });

  app.post("/api/v1/auth/logout", async (req) => {
    identity.logout(extractToken(req.headers.authorization));
    return { ok: true };
  });

  app.get("/api/v1/auth/me", async (req) => {
    const auth = getAuth(req);
    if (!auth) throw unauthorized();
    const myBusinesses = tenancy.listUserBusinesses(auth.userId);
    return { auth, businesses: myBusinesses };
  });

  app.patch("/api/v1/auth/preferences", async (req) => {
    const auth = getAuth(req);
    if (!auth) throw unauthorized();
    const body = z
      .object({
        preferredLang: z.enum(["en", "am", "om"]).optional(),
        calendarPref: z.enum(["ethiopian", "gregorian"]).optional(),
      })
      .parse(req.body);
    identity.updatePreferences(auth.userId, body);
    return { ok: true };
  });

  app.post("/api/v1/auth/switch-business", async (req) => {
    const token = extractToken(req.headers.authorization);
    if (!token) throw unauthorized();
    const body = z.object({ businessId: z.string().min(1) }).parse(req.body);
    identity.switchActiveBusiness(token, body.businessId);
    return { ok: true, businessId: body.businessId };
  });

  // Tenancy & Onboarding
  app.post("/api/v1/businesses", async (req, reply) => {
    const auth = getAuth(req);
    const token = extractToken(req.headers.authorization);
    if (!auth || !token) throw unauthorized();
    const body = CreateBusinessSchema.extend({
      description: z.string().max(500).optional(),
      phone: z.string().max(40).optional(),
      telegramHandle: z.string().max(60).optional(),
    }).parse(req.body);
    return reply.status(201).send(tenancy.createBusiness(auth, token, body));
  });

  app.get("/api/v1/businesses/mine", async (req) => {
    const auth = getAuth(req);
    if (!auth) throw unauthorized();
    return tenancy.listUserBusinesses(auth.userId);
  });

  app.get("/api/v1/businesses/current", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:read");
    return {
      ...tenancy.getBusinessDetail(ctx.businessId),
      botUsername: config.telegramBotUsername,
    };
  });

  app.patch("/api/v1/businesses/current", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:settings");
    const body = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        category: z.enum(BUSINESS_CATEGORIES).optional(),
        primaryLang: z.enum(["en", "am", "om"]).optional(),
        calendarPref: z.enum(["ethiopian", "gregorian"]).optional(),
        description: z.string().max(500).optional(),
        phone: z.string().max(40).optional(),
        telegramHandle: z.string().max(60).optional(),
        onboardingStep: z.number().int().min(1).max(12).optional(),
        onboardingCompleted: z.boolean().optional(),
        storefrontPublished: z.boolean().optional(),
        listInDirectory: z.boolean().optional(),
        settings: z
          .object({
            confidenceThreshold: z.number().min(0.3).max(0.99).optional(),
            autoApproveCatalogDrafts: z.boolean().optional(),
            autoProposeExplicitQty: z.boolean().optional(),
            lowStockDefaultThreshold: z.number().int().min(0).max(500).optional(),
            requireOrderConfirmation: z.boolean().optional(),
            telegramAlertsEnabled: z.boolean().optional(),
          })
          .optional(),
      })
      .parse(req.body);
    return tenancy.updateBusiness(ctx, body);
  });

  // Staff & RBAC
  app.get("/api/v1/staff", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:read");
    return tenancy.listStaff(ctx.businessId);
  });

  app.post("/api/v1/staff/invites", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "staff:manage");
    const body = z
      .object({
        roleName: z.enum(["owner", "manager", "inventory_staff", "sales_staff", "viewer"]),
        targetIdentifier: z.string().optional(),
      })
      .parse(req.body);
    return reply.status(201).send(tenancy.createStaffInvite(ctx, body));
  });

  app.post("/api/v1/staff/invites/accept", async (req) => {
    const auth = getAuth(req);
    const token = extractToken(req.headers.authorization);
    if (!auth || !token) throw unauthorized();
    const body = z.object({ inviteToken: z.string().min(8) }).parse(req.body);
    return tenancy.acceptStaffInvite(auth, token, body.inviteToken);
  });

  app.patch("/api/v1/staff/:membershipId/role", async (req) => {
    const ctx = requirePermission(getAuth(req), "staff:manage");
    const { membershipId } = req.params as { membershipId: string };
    const body = z
      .object({ roleName: z.enum(["owner", "manager", "inventory_staff", "sales_staff", "viewer"]) })
      .parse(req.body);
    tenancy.updateStaffRole(ctx, membershipId, body.roleName);
    return { ok: true };
  });

  app.delete("/api/v1/staff/:membershipId", async (req) => {
    const ctx = requirePermission(getAuth(req), "staff:manage");
    const { membershipId } = req.params as { membershipId: string };
    tenancy.revokeStaff(ctx, membershipId);
    return { ok: true };
  });

  // Telegram connections & ingestion
  app.get("/api/v1/telegram/connections", async (req) => {
    const ctx = requirePermission(getAuth(req), "telegram:read");
    return telegram.listConnections(ctx.businessId);
  });

  app.post("/api/v1/telegram/bot-source", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "telegram:manage");
    const body = z
      .object({
        chatId: z.string().trim().min(2),
        title: z.string().trim().min(1).max(120),
        username: z.string().optional(),
        sourceType: z.enum(["channel", "group"]),
        autoMonitor: z.boolean().optional(),
      })
      .parse(req.body);
    return reply.status(201).send(telegram.connectBotSource(ctx, body));
  });

  app.post("/api/v1/telegram/mtproto", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "telegram:manage");
    const body = z
      .object({
        displayLabel: z.string().trim().min(2).max(100),
        sessionString: z.string().min(8),
        sources: z
          .array(
            z.object({
              chatId: z.string().trim().min(2),
              title: z.string().trim().min(1),
              username: z.string().optional(),
              sourceType: z.enum(["channel", "group"]),
            })
          )
          .optional(),
      })
      .parse(req.body);
    return reply.status(201).send(telegram.connectMtprotoSession(ctx, body));
  });

  app.delete("/api/v1/telegram/connections/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "telegram:manage");
    const { id } = req.params as { id: string };
    telegram.disconnectConnection(ctx, id);
    return { ok: true };
  });

  app.post("/api/v1/telegram/sources/:sourceId/import", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "telegram:manage");
    const { sourceId } = req.params as { sourceId: string };
    const body = z
      .object({
        mode: z.enum(["json_export", "forward_batch", "mtproto_history"]).default("json_export"),
        messages: z
          .array(
            z.object({
              chatId: z.string().min(1),
              messageId: z.string().min(1),
              text: z.string().default(""),
              senderName: z.string().optional(),
              hasMedia: z.boolean().optional(),
              mediaHashes: z.array(z.string()).optional(),
              isEdited: z.boolean().optional(),
              isForwarded: z.boolean().optional(),
              forwardedFromChatId: z.string().optional(),
              forwardedFromMessageId: z.string().optional(),
              telegramDateUtc: z.string().optional(),
            })
          )
          .min(1)
          .max(500),
      })
      .parse(req.body);

    const queued = ingestion.enqueueHistoryImport(ctx, sourceId, body.mode, body.messages);
    await ingestion.runPendingJobsOnce(50);
    return reply.status(202).send(queued);
  });

  app.post("/api/v1/telegram/jobs/run", async (req) => {
    requirePermission(getAuth(req), "telegram:manage");
    const processedJobs = await ingestion.runPendingJobsOnce(50);
    return { ok: true, processedJobs };
  });

  function resolvePublicBaseUrl(req: { headers: Record<string, string | string[] | undefined> }): string {
    const fwdHost = typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"] : undefined;
    const host = fwdHost ?? (typeof req.headers.host === "string" ? req.headers.host : undefined);
    if (host && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
      const proto = typeof req.headers["x-forwarded-proto"] === "string" ? req.headers["x-forwarded-proto"] : "https";
      return `${proto}://${host}`;
    }
    return config.appUrl.replace(/\/+$/, "");
  }

  // Telegram Bot API Webhook
  app.post("/api/v1/webhooks/telegram", async (req) => {
    const secretHeader = req.headers["x-telegram-bot-api-secret-token"];
    if (secretHeader !== config.telegramWebhookSecret) {
      throw unauthorized("Invalid Telegram webhook secret token.");
    }

    const update = req.body as Record<string, unknown>;
    const post = (update.channel_post ??
      update.edited_channel_post ??
      update.message ??
      update.edited_message) as Record<string, unknown> | undefined;

    if (!post || !post.chat || typeof post.message_id === "undefined") {
      return { ok: true, ignored: true };
    }

    const chat = post.chat as { id: number | string; type?: string };
    const chatId = String(chat.id);
    const text =
      (typeof post.text === "string" ? post.text : undefined) ??
      (typeof post.caption === "string" ? post.caption : "");

    // Handle private buyer/seller `/start` & `/start <slug>` deep links
    if (chat.type === "private" && text.trim().startsWith("/start")) {
      const baseUrl = resolvePublicBaseUrl(req);
      const arg = text.trim().split(/\s+/)[1] ?? "";
      const targetBiz = arg
        ? dbHandle.db
            .select()
            .from(businesses)
            .where(
              and(
                eq(businesses.slug, arg),
                eq(businesses.storefrontPublished, true),
                eq(businesses.status, "active")
              )
            )
            .get()
        : null;

      if (targetBiz) {
        const descLine = targetBiz.description ? `\n${targetBiz.description}\n` : "\n";
        await botTransport.sendMessage(
          chatId,
          `*${targetBiz.name}*${descLine}\nTap below to browse available products and place an order:`,
          {
            parseMode: "Markdown",
            replyMarkup: {
              inline_keyboard: [
                [{ text: `Open ${targetBiz.name}`, web_app: { url: `${baseUrl}/?store=${targetBiz.slug}` } }],
                [{ text: "Browse Donsa Market", web_app: { url: `${baseUrl}/` } }],
              ],
            },
          }
        );
        return { ok: true, handledStart: true, matchedSlug: targetBiz.slug };
      }

      await botTransport.sendMessage(
        chatId,
        "Welcome to *Donsa*! Browse Ethiopian shops in Donsa Market or open your Seller Dashboard:",
        {
          parseMode: "Markdown",
          replyMarkup: {
            inline_keyboard: [
              [{ text: "Browse Donsa Market", web_app: { url: `${baseUrl}/` } }],
              [{ text: "Seller Workspace", web_app: { url: `${baseUrl}/?seller=1` } }],
            ],
          },
        }
      );
      return { ok: true, handledStart: true, matchedSlug: null };
    }

    const matchingSources = dbHandle.db
      .select()
      .from(telegramSources)
      .where(
        and(
          eq(telegramSources.chatId, chatId),
          eq(telegramSources.isActive, true),
          eq(telegramSources.autoMonitor, true)
        )
      )
      .all();

    // Live Telegram photo downloading via getFile when post includes photos
    let downloadedPhoto: { data: Buffer; mimeType: string; sha256: string } | null = null;
    if (matchingSources.length > 0 && Array.isArray(post.photo) && post.photo.length > 0) {
      const photos = post.photo as Array<{ file_id?: string; file_size?: number }>;
      const largest = photos[photos.length - 1];
      if (largest?.file_id) {
        const fetched = await botTransport.downloadPhotoByFileId(largest.file_id);
        if (fetched) {
          downloadedPhoto = { ...fetched, sha256: sha256Hex(fetched.data) };
        }
      }
    }

    const isEdited = Boolean(update.edited_channel_post || update.edited_message);
    const results = [];
    for (const src of matchingSources) {
      const mediaItems = [];
      if (downloadedPhoto) {
        const ext =
          downloadedPhoto.mimeType === "image/png"
            ? "png"
            : downloadedPhoto.mimeType === "image/webp"
            ? "webp"
            : "jpg";
        const key = `${src.businessId}/telegram/${chatId}_${post.message_id}.${ext}`;
        const stored = await storage.put(key, downloadedPhoto.data, downloadedPhoto.mimeType);
        mediaItems.push({
          storageKey: stored.key,
          sha256: stored.sha256,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        });
      }

      const res = await ingestion.ingestMessage(src.businessId, src.id, {
        chatId,
        messageId: String(post.message_id),
        text,
        hasMedia: Boolean(post.photo || post.document || mediaItems.length > 0),
        mediaItems,
        isEdited,
        telegramDateUtc:
          typeof post.date === "number"
            ? new Date(post.date * 1000).toISOString()
            : new Date().toISOString(),
        sourceType: chat.type === "channel" ? "channel" : "group",
      });
      results.push({ businessId: src.businessId, ...res });
    }
    return { ok: true, processed: results.length, results };
  });

  // Review Queue
  app.get("/api/v1/review-queue", async (req) => {
    const ctx = requirePermission(getAuth(req), "review:read");
    const { status } = req.query as { status?: string };
    return review.list(ctx.businessId, status ?? "pending");
  });

  app.post("/api/v1/review-queue/:id/decide", async (req) => {
    const ctx = requirePermission(getAuth(req), "review:decide");
    const { id } = req.params as { id: string };
    const body = z
      .object({
        action: z.enum(["approve", "edit_approve", "merge", "reject", "ignore"]),
        targetProductId: z.string().optional(),
        productName: z.string().optional(),
        description: z.string().optional(),
        category: z.string().optional(),
        sellingPriceEtb: z.number().nonnegative().optional(),
        confirmedStockQuantity: z.number().int().min(0).optional(),
        variants: z
          .array(
            z.object({
              label: z.string().optional(),
              size: z.string().optional(),
              color: z.string().optional(),
              initialStock: z.number().int().min(0).optional(),
            })
          )
          .optional(),
        resolutionNote: z.string().max(300).optional(),
      })
      .parse(req.body);
    return review.decide(ctx, id, body);
  });

  // Products & Catalog
  app.get("/api/v1/products", async (req) => {
    const ctx = requirePermission(getAuth(req), "catalog:read");
    const q = req.query as { status?: string; search?: string; category?: string };
    return catalog.listProducts(ctx.businessId, q);
  });

  app.get("/api/v1/products/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "catalog:read");
    const { id } = req.params as { id: string };
    return catalog.getProduct(ctx.businessId, id);
  });

  app.post("/api/v1/products", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "catalog:write");
    const body = z
      .object({
        name: z.string().trim().min(1).max(140),
        description: z.string().max(2000).optional(),
        category: z.string().max(80).optional(),
        sku: z.string().max(80).optional(),
        sellingPriceEtb: z.number().nonnegative(),
        costPriceEtb: z.number().nonnegative().optional(),
        status: z.enum(["draft", "active", "out_of_stock", "archived"]).optional(),
        variants: z
          .array(
            z.object({
              label: z.string().optional(),
              size: z.string().optional(),
              color: z.string().optional(),
              model: z.string().optional(),
              material: z.string().optional(),
              sku: z.string().optional(),
              sellingPriceEtb: z.number().nonnegative().optional(),
              initialStock: z.number().int().min(0).optional(),
              lowStockThreshold: z.number().int().min(0).optional(),
            })
          )
          .optional(),
      })
      .parse(req.body);
    return reply.status(201).send(catalog.createProduct(ctx, body));
  });

  app.patch("/api/v1/products/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "catalog:write");
    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().trim().min(1).max(140).optional(),
        description: z.string().max(2000).optional(),
        category: z.string().max(80).optional(),
        sku: z.string().nullable().optional(),
        sellingPriceEtb: z.number().nonnegative().optional(),
        costPriceEtb: z.number().nonnegative().nullable().optional(),
        status: z.enum(["draft", "active", "out_of_stock", "archived"]).optional(),
      })
      .parse(req.body);
    return catalog.updateProduct(ctx, id, body);
  });

  app.post("/api/v1/products/:id/variants", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "catalog:write");
    const { id } = req.params as { id: string };
    const body = z
      .object({
        label: z.string().optional(),
        size: z.string().optional(),
        color: z.string().optional(),
        model: z.string().optional(),
        material: z.string().optional(),
        sku: z.string().optional(),
        sellingPriceEtb: z.number().nonnegative().optional(),
        initialStock: z.number().int().min(0).optional(),
        lowStockThreshold: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    return reply.status(201).send(catalog.addVariant(ctx, id, body));
  });

  app.post("/api/v1/products/:id/images", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "catalog:write");
    const { id } = req.params as { id: string };
    const file = await req.file();
    if (!file) throw badRequest("FILE_REQUIRED", "Image file is required.");
    const buf = await file.toBuffer();
    const saved = await catalog.uploadProductImage(ctx, id, buf);
    return reply.status(201).send(saved);
  });

  // Inventory & Ledger
  app.get("/api/v1/inventory", async (req) => {
    const ctx = requirePermission(getAuth(req), "inventory:read");
    const { filter } = req.query as { filter?: "low" | "out" | "all" };
    return inventory.listInventory(ctx.businessId, filter);
  });

  app.post("/api/v1/inventory/adjust", async (req) => {
    const ctx = requirePermission(getAuth(req), "inventory:adjust");
    const body = z
      .object({
        variantId: z.string().min(1),
        movementType: z.enum(["initial", "restock", "return", "damage", "adjustment"]),
        quantityDelta: z.number().int(),
        lowStockThreshold: z.number().int().min(0).optional(),
        note: z.string().max(300).optional(),
        idempotencyKey: z.string().max(120).optional(),
      })
      .parse(req.body);
    return inventory.adjustStock(ctx, body);
  });

  app.get("/api/v1/inventory/transactions", async (req) => {
    const ctx = requirePermission(getAuth(req), "inventory:read");
    const { variantId } = req.query as { variantId?: string };
    return inventory.listTransactions(ctx.businessId, variantId);
  });

  // Orders
  app.get("/api/v1/orders", async (req) => {
    const ctx = requirePermission(getAuth(req), "orders:read");
    const { status } = req.query as { status?: string };
    return orders.listOrders(ctx.businessId, status);
  });

  app.get("/api/v1/orders/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "orders:read");
    const { id } = req.params as { id: string };
    return orders.getOrder(ctx.businessId, id);
  });

  app.post("/api/v1/orders", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "orders:create");
    const body = z
      .object({
        customerId: z.string().optional(),
        customerName: z.string().optional(),
        customerPhone: z.string().optional(),
        source: z.enum(["manual", "telegram_detected", "storefront"]).optional(),
        confirmImmediately: z.boolean().optional(),
        deliveryOrPickupInfo: z.string().max(300).optional(),
        notes: z.string().max(500).optional(),
        items: z
          .array(
            z.object({
              variantId: z.string().min(1),
              quantity: z.number().int().min(1),
            })
          )
          .min(1),
      })
      .parse(req.body);
    return reply.status(201).send(orders.createOrder(ctx, body));
  });

  app.post("/api/v1/orders/:id/transition", async (req) => {
    const ctx = requirePermission(getAuth(req), "orders:transition");
    const { id } = req.params as { id: string };
    const body = z.object({ status: z.enum(ORDER_STATUSES) }).parse(req.body);
    return orders.transitionOrder(ctx, id, body.status);
  });

  app.post("/api/v1/orders/:id/payments", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "orders:transition");
    const { id } = req.params as { id: string };
    const body = z
      .object({
        amountEtb: z.number().positive(),
        method: z.enum(["cash", "telebirr_manual", "bank_transfer", "other"]).optional(),
        reference: z.string().max(120).optional(),
      })
      .parse(req.body);
    return reply.status(201).send(orders.recordPayment(ctx, id, body));
  });

  // Customers
  app.get("/api/v1/customers", async (req) => {
    const ctx = requirePermission(getAuth(req), "customers:read");
    const { search } = req.query as { search?: string };
    return customers.list(ctx.businessId, search);
  });

  app.get("/api/v1/customers/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "customers:read");
    const { id } = req.params as { id: string };
    return customers.getDetail(ctx.businessId, id);
  });

  app.post("/api/v1/customers", async (req, reply) => {
    const ctx = requirePermission(getAuth(req), "customers:write");
    const body = z
      .object({
        name: z.string().trim().min(1).max(120),
        phone: z.string().max(40).optional(),
        telegramId: z.string().max(60).optional(),
        telegramUsername: z.string().max(60).optional(),
        preferredLang: z.enum(["en", "am", "om"]).optional(),
        notes: z.string().max(500).optional(),
        consentGiven: z.boolean().optional(),
        channel: z.string().optional(),
      })
      .parse(req.body);
    return reply.status(201).send(customers.create(ctx, body));
  });

  app.patch("/api/v1/customers/:id", async (req) => {
    const ctx = requirePermission(getAuth(req), "customers:write");
    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        phone: z.string().nullable().optional(),
        preferredLang: z.enum(["en", "am", "om"]).optional(),
        notes: z.string().max(500).optional(),
      })
      .parse(req.body);
    return customers.update(ctx, id, body);
  });

  app.get("/api/v1/customers/:id/export", async (req) => {
    const ctx = requirePermission(getAuth(req), "customers:export_erase");
    const { id } = req.params as { id: string };
    return customers.exportCustomer(ctx, id);
  });

  app.post("/api/v1/customers/:id/erase", async (req) => {
    const ctx = requirePermission(getAuth(req), "customers:export_erase");
    const { id } = req.params as { id: string };
    return customers.eraseCustomer(ctx, id);
  });

  // Analytics, Notifications, Entitlements, Audit
  app.get("/api/v1/analytics", async (req) => {
    const ctx = requirePermission(getAuth(req), "analytics:read");
    return analytics.getDashboardAndReports(ctx.businessId);
  });

  app.get("/api/v1/notifications", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:read");
    const { unread } = req.query as { unread?: string };
    return notifications.list(ctx.businessId, unread === "true");
  });

  app.post("/api/v1/notifications/:id/read", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:read");
    const { id } = req.params as { id: string };
    notifications.markRead(ctx.businessId, id);
    return { ok: true };
  });

  app.get("/api/v1/entitlements", async (req) => {
    const ctx = requirePermission(getAuth(req), "business:read");
    return billing.getBusinessEntitlements(ctx.businessId);
  });

  app.post("/api/v1/entitlements/plan", async (req) => {
    const ctx = requirePermission(getAuth(req), "billing:manage");
    const body = z.object({ planCode: z.enum(["free", "pro", "business"]) }).parse(req.body);
    return billing.changePlan(ctx.businessId, body.planCode);
  });

  app.get("/api/v1/audit-logs", async (req) => {
    const ctx = requirePermission(getAuth(req), "audit:read");
    return audit.list(ctx.businessId);
  });

  // Public Market Directory & Storefronts (PRD §8) & Media
  app.get("/api/v1/public/market", async (req) => {
    const q = req.query as { q?: string; category?: string };
    return {
      botUsername: config.telegramBotUsername,
      shops: tenancy.listPublicMarket(q),
    };
  });

  app.get("/api/v1/public/storefront/:slug", async (req) => {
    const { slug } = req.params as { slug: string };
    return tenancy.getPublicStorefront(slug);
  });

  app.post("/api/v1/public/storefront/:slug/orders", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const biz = dbHandle.db
      .select()
      .from(businesses)
      .where(and(eq(businesses.slug, slug), eq(businesses.storefrontPublished, true)))
      .get();
    if (!biz) throw notFound("Storefront not found or not published.");

    const body = z
      .object({
        customerName: z.string().trim().min(1).max(120),
        customerPhone: z.string().trim().min(5).max(40),
        deliveryOrPickupInfo: z.string().max(300).optional(),
        notes: z.string().max(400).optional(),
        items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1) })).min(1),
      })
      .parse(req.body);

    const storefrontCtx = requireTenant({
      userId: "storefront_guest",
      fullName: body.customerName,
      preferredLang: "en",
      calendarPref: "ethiopian",
      isSuperAdmin: false,
      businessId: biz.id,
      roleName: "sales_staff",
      customPermissions: null,
    });

    const created = orders.createOrder(storefrontCtx, {
      ...body,
      source: "storefront",
      confirmImmediately: false,
    });
    return reply.status(201).send(created);
  });

  app.get("/api/v1/public/media/:imageId", async (req, reply) => {
    const { imageId } = req.params as { imageId: string };
    const file = await catalog.getImageFile(imageId);
    if (!file) throw notFound("Image not found.");
    reply.header("Content-Type", file.mimeType);
    reply.header("Cache-Control", "public, max-age=3600");
    return reply.send(file.data);
  });

  app.get("/api/v1/public/telegram-media/:messageId/:index", async (req, reply) => {
    const { messageId, index } = req.params as { messageId: string; index: string };
    const msg = dbHandle.db
      .select()
      .from(telegramMessages)
      .where(eq(telegramMessages.id, messageId))
      .get();
    if (!msg) throw notFound("Telegram media not found.");
    let items: Array<{ storageKey: string }> = [];
    try {
      items = JSON.parse(msg.mediaMetaJson) as Array<{ storageKey: string }>;
    } catch {
      items = [];
    }
    const target = items[Number(index)];
    if (!target) throw notFound("Telegram media index not found.");
    const file = await storage.get(target.storageKey);
    if (!file) throw notFound("Stored image missing.");
    reply.header("Content-Type", file.mimeType);
    reply.header("Cache-Control", "public, max-age=3600");
    return reply.send(file.data);
  });

  // Serve built web assets in production regardless of working directory
  const __appDir = path.dirname(fileURLToPath(import.meta.url));
  const webDist = [
    path.resolve(__appDir, "../../web/dist"),
    path.resolve(process.cwd(), "apps/web/dist"),
    path.resolve(process.cwd(), "../web/dist"),
  ].find((p) => fs.existsSync(p));
  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: "/",
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) {
        return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Route not found." } });
      }
      reply.header("Cache-Control", "no-store, no-cache, must-revalidate");
      return reply.sendFile("index.html");
    });
  }

  return {
    app,
    dbHandle,
    config,
    storage,
    botTransport,
    services: {
      identity,
      tenancy,
      inventory,
      catalog,
      telegram,
      extraction,
      ingestion,
      review,
      customers,
      orders,
      analytics,
      billing,
      notifications,
      audit,
    },
  };
}
