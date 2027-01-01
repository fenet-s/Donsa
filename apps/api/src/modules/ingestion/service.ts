import { and, eq } from "drizzle-orm";
import type { ExtractionOutput, NormalizedTelegramMessage } from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import {
  businessSettings,
  extractionResults,
  jobQueue,
  processedMessages,
  productImages,
  products,
  reviewItems,
  telegramConnections,
  telegramImportJobs,
  telegramMessages,
  telegramSources,
} from "../../db/schema.js";
import { newId, sha256Hex } from "../../core/crypto.js";
import { notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { AuditService } from "../audit/service.js";
import { NotificationsService } from "../notifications/service.js";
import { ExtractionService } from "../extraction/service.js";

export interface TelegramMediaItem {
  storageKey: string;
  sha256: string;
  mimeType: string;
  sizeBytes: number;
}

export interface IncomingTelegramPost {
  chatId: string;
  messageId: string;
  text: string;
  senderName?: string;
  hasMedia?: boolean;
  mediaHashes?: string[];
  mediaItems?: TelegramMediaItem[];
  isEdited?: boolean;
  isForwarded?: boolean;
  forwardedFromChatId?: string;
  forwardedFromMessageId?: string;
  telegramDateUtc?: string;
  sourceType?: "channel" | "group" | "private_forward" | "json_export";
}

function normalizeTitle(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export class IngestionService {
  private readonly audit: AuditService;
  private readonly notifications: NotificationsService;

  constructor(
    private readonly db: AppDatabase,
    private readonly extraction: ExtractionService
  ) {
    this.audit = new AuditService(db);
    this.notifications = new NotificationsService(db);
  }

  private findDuplicateProduct(
    businessId: string,
    post: IncomingTelegramPost,
    extracted: ExtractionOutput
  ): string | null {
    // 1. Exact Telegram source message match (re-posted / edited)
    const byMsg = this.db
      .select()
      .from(products)
      .where(
        and(
          eq(products.businessId, businessId),
          eq(products.sourceChatId, post.chatId),
          eq(products.sourceMessageId, post.messageId)
        )
      )
      .get();
    if (byMsg) return byMsg.id;

    // 2. Forwarded origin message match
    if (post.isForwarded && post.forwardedFromChatId && post.forwardedFromMessageId) {
      const byFwd = this.db
        .select()
        .from(products)
        .where(
          and(
            eq(products.businessId, businessId),
            eq(products.sourceChatId, post.forwardedFromChatId),
            eq(products.sourceMessageId, post.forwardedFromMessageId)
          )
        )
        .get();
      if (byFwd) return byFwd.id;
    }

    // 3. Image hash match
    if (post.mediaHashes && post.mediaHashes.length > 0) {
      const existingImgs = this.db
        .select()
        .from(productImages)
        .where(eq(productImages.businessId, businessId))
        .all();
      const matchedImg = existingImgs.find((img) => post.mediaHashes!.includes(img.sha256));
      if (matchedImg) return matchedImg.productId;
    }

    // 4. Normalized product title match
    const firstTitle = normalizeTitle(extracted.products[0]?.title);
    if (firstTitle.length >= 3) {
      const allProducts = this.db
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(eq(products.businessId, businessId))
        .all();
      const hit = allProducts.find((p) => normalizeTitle(p.name) === firstTitle);
      if (hit) return hit.id;
    }

    return null;
  }

  async ingestMessage(businessId: string, sourceId: string, post: IncomingTelegramPost) {
    const source = this.db
      .select()
      .from(telegramSources)
      .where(and(eq(telegramSources.id, sourceId), eq(telegramSources.businessId, businessId)))
      .get();
    if (!source) throw notFound("Telegram source not found.");

    const mediaItems = post.mediaItems ?? [];
    const mediaHashes = post.mediaHashes ?? mediaItems.map((m) => m.sha256);

    const contentHash = sha256Hex(
      JSON.stringify({ text: post.text.trim(), media: mediaHashes })
    );

    const alreadyProcessed = this.db
      .select()
      .from(processedMessages)
      .where(
        and(
          eq(processedMessages.businessId, businessId),
          eq(processedMessages.chatId, post.chatId),
          eq(processedMessages.messageId, post.messageId)
        )
      )
      .get();

    if (alreadyProcessed && (!post.isEdited || alreadyProcessed.contentHash === contentHash)) {
      return { deduplicated: true, reviewCreated: false, classification: alreadyProcessed.classification };
    }

    const normalized: NormalizedTelegramMessage = {
      businessId,
      sourceId,
      chatId: post.chatId,
      messageId: post.messageId,
      text: post.text,
      senderName: post.senderName,
      hasMedia: Boolean(post.hasMedia || mediaHashes.length > 0 || mediaItems.length > 0),
      mediaHashes,
      isEdited: post.isEdited,
      isForwarded: post.isForwarded,
      forwardedFromChatId: post.forwardedFromChatId,
      forwardedFromMessageId: post.forwardedFromMessageId,
      sourceType: post.sourceType ?? (source.sourceType as "channel" | "group"),
    };

    const extracted = await this.extraction.extract(normalized, false);
    const matchedProductId = this.findDuplicateProduct(businessId, { ...post, mediaHashes }, extracted);
    const now = new Date().toISOString();
    const tgMsgId = newId("tgm");
    const extId = newId("ext");
    let reviewId: string | null = null;

    const reasons = [...extracted.reviewReasons];
    if (matchedProductId && !reasons.includes("possible_duplicate")) {
      reasons.push("possible_duplicate");
    }

    const settings = this.db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.businessId, businessId))
      .get();

    const shouldCreateReview =
      extracted.requiresReview ||
      Boolean(matchedProductId) ||
      !(settings?.autoApproveCatalogDrafts ?? false);

    const isActionable =
      extracted.classification !== "irrelevant" &&
      extracted.classification !== "customer_inquiry" &&
      extracted.classification !== "general_announcement";

    this.db.transaction((tx) => {
      if (alreadyProcessed) {
        tx.update(telegramMessages)
          .set({
            rawText: post.text,
            ...(mediaItems.length > 0 ? { mediaMetaJson: JSON.stringify(mediaItems) } : {}),
            mediaHashesJson: JSON.stringify(mediaHashes),
            isEdited: true,
          })
          .where(
            and(
              eq(telegramMessages.businessId, businessId),
              eq(telegramMessages.chatId, post.chatId),
              eq(telegramMessages.messageId, post.messageId)
            )
          )
          .run();
        tx.update(processedMessages)
          .set({ contentHash, classification: extracted.classification, processedAt: now })
          .where(eq(processedMessages.id, alreadyProcessed.id))
          .run();
      } else {
        tx.insert(telegramMessages)
          .values({
            id: tgMsgId,
            businessId,
            sourceId,
            chatId: post.chatId,
            messageId: post.messageId,
            rawText: post.text,
            mediaMetaJson: JSON.stringify(mediaItems),
            mediaHashesJson: JSON.stringify(mediaHashes),
            senderName: post.senderName ?? null,
            isEdited: Boolean(post.isEdited),
            isForwarded: Boolean(post.isForwarded),
            forwardedFromChatId: post.forwardedFromChatId ?? null,
            forwardedFromMessageId: post.forwardedFromMessageId ?? null,
            telegramDateUtc: post.telegramDateUtc ?? now,
            ingestedAt: now,
          })
          .run();

        tx.insert(processedMessages)
          .values({
            id: newId("pmg"),
            businessId,
            chatId: post.chatId,
            messageId: post.messageId,
            contentHash,
            classification: extracted.classification,
            processedAt: now,
          })
          .run();
      }

      const persistedMsgId = alreadyProcessed
        ? tx
            .select({ id: telegramMessages.id })
            .from(telegramMessages)
            .where(
              and(
                eq(telegramMessages.businessId, businessId),
                eq(telegramMessages.chatId, post.chatId),
                eq(telegramMessages.messageId, post.messageId)
              )
            )
            .get()!.id
        : tgMsgId;

      tx.insert(extractionResults)
        .values({
          id: extId,
          businessId,
          telegramMessageId: persistedMsgId,
          provider: extracted.provider,
          classification: extracted.classification,
          confidence: extracted.confidence,
          extractedJson: JSON.stringify(extracted),
          createdAt: now,
        })
        .run();

      if (isActionable && shouldCreateReview) {
        reviewId = newId("rev");
        const itemType =
          extracted.classification === "potential_order"
            ? "order_candidate"
            : extracted.classification === "stock_announcement"
            ? "stock_update"
            : extracted.classification === "price_update"
            ? "price_update"
            : matchedProductId
            ? "duplicate_candidate"
            : "product";

        tx.insert(reviewItems)
          .values({
            id: reviewId,
            businessId,
            telegramMessageId: persistedMsgId,
            extractionResultId: extId,
            sourceId,
            itemType,
            reason: reasons[0] ?? "owner_review_required",
            confidence: extracted.confidence,
            suggestedPayloadJson: JSON.stringify({
              classification: extracted.classification,
              reviewReasons: reasons,
              products: extracted.products,
              orderHint: extracted.orderHint,
              detectedLanguages: extracted.detectedLanguages,
            }),
            matchedProductId,
            status: "pending",
            createdAt: now,
          })
          .run();
      }

      tx.update(telegramSources)
        .set({ lastMessageId: post.messageId, lastSyncAt: now })
        .where(eq(telegramSources.id, sourceId))
        .run();

      tx.update(telegramConnections)
        .set({ lastSyncAt: now, updatedAt: now })
        .where(eq(telegramConnections.id, source.connectionId))
        .run();
    });

    if (reviewId) {
      this.notifications.notify({
        businessId,
        type: "review_required",
        title: "New Telegram item needs review",
        body: `${extracted.classification.replace("_", " ")} detected from ${source.title}.`,
        metadata: { reviewId, sourceId },
      });
    }

    return {
      deduplicated: false,
      reviewCreated: Boolean(reviewId),
      reviewId,
      classification: extracted.classification,
      matchedProductId,
    };
  }

  enqueueHistoryImport(
    ctx: TenantContext,
    sourceId: string,
    mode: "json_export" | "forward_batch" | "mtproto_history",
    messages: IncomingTelegramPost[]
  ) {
    const source = this.db
      .select()
      .from(telegramSources)
      .where(and(eq(telegramSources.id, sourceId), eq(telegramSources.businessId, ctx.businessId)))
      .get();
    if (!source) throw notFound("Telegram source not found.");

    const importJobId = newId("imp");
    const queueId = newId("job");
    const now = new Date().toISOString();

    this.db.transaction((tx) => {
      tx.insert(telegramImportJobs)
        .values({
          id: importJobId,
          businessId: ctx.businessId,
          sourceId,
          mode,
          status: "queued",
          totalEstimated: messages.length,
          processedCount: 0,
          createdReviewsCount: 0,
          skippedDuplicateCount: 0,
          cursorJson: JSON.stringify({ index: 0 }),
          createdAt: now,
        })
        .run();

      tx.insert(jobQueue)
        .values({
          id: queueId,
          businessId: ctx.businessId,
          jobType: "telegram_history_import",
          payloadJson: JSON.stringify({ importJobId, sourceId, messages }),
          cursorJson: JSON.stringify({ index: 0 }),
          status: "queued",
          attempts: 0,
          maxAttempts: 3,
          runAfter: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "telegram.import_queued",
      targetType: "telegram_import_job",
      targetId: importJobId,
      details: { mode, count: messages.length },
    });

    return { importJobId, queueId, totalEstimated: messages.length };
  }

  async runPendingJobsOnce(batchSize = 25): Promise<number> {
    const now = new Date().toISOString();
    const pendingJobs = this.db
      .select()
      .from(jobQueue)
      .where(eq(jobQueue.status, "queued"))
      .all()
      .filter((j) => j.runAfter <= now);

    let processedJobs = 0;
    for (const job of pendingJobs) {
      this.db
        .update(jobQueue)
        .set({ status: "running", lockedAt: now, updatedAt: now })
        .where(eq(jobQueue.id, job.id))
        .run();

      try {
        if (job.jobType === "telegram_history_import") {
          const payload = JSON.parse(job.payloadJson) as {
            importJobId: string;
            sourceId: string;
            messages: IncomingTelegramPost[];
          };
          const cursor = JSON.parse(job.cursorJson ?? '{"index":0}') as { index: number };
          const importRow = this.db
            .select()
            .from(telegramImportJobs)
            .where(eq(telegramImportJobs.id, payload.importJobId))
            .get();

          if (importRow) {
            this.db
              .update(telegramImportJobs)
              .set({ status: "running", startedAt: importRow.startedAt ?? now })
              .where(eq(telegramImportJobs.id, importRow.id))
              .run();

            const slice = payload.messages.slice(cursor.index, cursor.index + batchSize);
            let reviewsCreated = importRow.createdReviewsCount;
            let skippedDup = importRow.skippedDuplicateCount;
            let count = importRow.processedCount;

            for (const msg of slice) {
              const res = await this.ingestMessage(job.businessId, payload.sourceId, {
                ...msg,
                sourceType: msg.sourceType ?? "json_export",
              });
              count += 1;
              if (res.deduplicated) skippedDup += 1;
              if (res.reviewCreated) reviewsCreated += 1;
            }

            const nextIndex = cursor.index + slice.length;
            const done = nextIndex >= payload.messages.length;
            const doneAt = new Date().toISOString();

            this.db
              .update(telegramImportJobs)
              .set({
                processedCount: count,
                createdReviewsCount: reviewsCreated,
                skippedDuplicateCount: skippedDup,
                cursorJson: JSON.stringify({ index: nextIndex }),
                status: done ? "completed" : "queued",
                completedAt: done ? doneAt : null,
              })
              .where(eq(telegramImportJobs.id, importRow.id))
              .run();

            this.db
              .update(jobQueue)
              .set({
                cursorJson: JSON.stringify({ index: nextIndex }),
                status: done ? "completed" : "queued",
                lockedAt: null,
                updatedAt: doneAt,
              })
              .where(eq(jobQueue.id, job.id))
              .run();
          }
        }
        processedJobs += 1;
      } catch (err) {
        const nextAttempts = job.attempts + 1;
        const dead = nextAttempts >= job.maxAttempts;
        const backoffMs = Math.pow(2, nextAttempts) * 5000;
        const runAfter = new Date(Date.now() + backoffMs).toISOString();
        const errMsg = err instanceof Error ? err.message : "Job failed";

        this.db
          .update(jobQueue)
          .set({
            status: dead ? "dead_letter" : "queued",
            attempts: nextAttempts,
            runAfter,
            lockedAt: null,
            lastError: errMsg,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(jobQueue.id, job.id))
          .run();
      }
    }
    return processedJobs;
  }
}
