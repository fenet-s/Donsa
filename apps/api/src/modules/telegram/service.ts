import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import { telegramConnections, telegramImportJobs, telegramSources } from "../../db/schema.js";
import { encryptSecret, newId } from "../../core/crypto.js";
import { badRequest, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import type { AppConfig } from "../../core/config.js";
import { AuditService } from "../audit/service.js";
import { BillingService } from "../billing/service.js";

export class TelegramService {
  private readonly audit: AuditService;
  private readonly billing: BillingService;

  constructor(
    private readonly db: AppDatabase,
    private readonly config: AppConfig
  ) {
    this.audit = new AuditService(db);
    this.billing = new BillingService(db);
  }

  listConnections(businessId: string) {
    const conns = this.db
      .select({
        id: telegramConnections.id,
        businessId: telegramConnections.businessId,
        connectionType: telegramConnections.connectionType,
        displayLabel: telegramConnections.displayLabel,
        status: telegramConnections.status,
        lastError: telegramConnections.lastError,
        lastSyncAt: telegramConnections.lastSyncAt,
        createdAt: telegramConnections.createdAt,
        updatedAt: telegramConnections.updatedAt,
      })
      .from(telegramConnections)
      .where(eq(telegramConnections.businessId, businessId))
      .orderBy(desc(telegramConnections.createdAt))
      .all();

    const sources = this.db
      .select()
      .from(telegramSources)
      .where(eq(telegramSources.businessId, businessId))
      .all();

    const jobs = this.db
      .select()
      .from(telegramImportJobs)
      .where(eq(telegramImportJobs.businessId, businessId))
      .orderBy(desc(telegramImportJobs.createdAt))
      .limit(20)
      .all();

    return {
      botUsername: this.config.telegramBotUsername,
      capabilities: {
        botApi:
          "Reads new messages in channels/groups where the bot is added as admin. Historical posts require Forward-to-Bot or Telegram Desktop JSON export.",
        mtproto:
          "Optional user-authorized sync for historical channel/group pagination. Sessions are AES-256-GCM encrypted and never require storing passwords.",
      },
      connections: conns.map((c) => ({
        ...c,
        sources: sources.filter((s) => s.connectionId === c.id),
      })),
      importJobs: jobs,
    };
  }

  connectBotSource(
    ctx: TenantContext,
    input: {
      chatId: string;
      title: string;
      username?: string;
      sourceType: "channel" | "group";
      autoMonitor?: boolean;
    }
  ) {
    const activeSources = this.db
      .select()
      .from(telegramSources)
      .where(and(eq(telegramSources.businessId, ctx.businessId), eq(telegramSources.isActive, true)))
      .all();
    this.billing.assertCanConsume(ctx.businessId, "max_telegram_sources", activeSources.length);

    const now = new Date().toISOString();
    let conn = this.db
      .select()
      .from(telegramConnections)
      .where(
        and(
          eq(telegramConnections.businessId, ctx.businessId),
          eq(telegramConnections.connectionType, "bot_api"),
          eq(telegramConnections.status, "connected")
        )
      )
      .get();

    const connId = conn?.id ?? newId("tgc");
    const sourceId = newId("tgs");

    this.db.transaction((tx) => {
      if (!conn) {
        tx.insert(telegramConnections)
          .values({
            id: connId,
            businessId: ctx.businessId,
            connectionType: "bot_api",
            displayLabel: `@${this.config.telegramBotUsername} (Bot API)`,
            status: "connected",
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const existingSource = tx
        .select()
        .from(telegramSources)
        .where(and(eq(telegramSources.businessId, ctx.businessId), eq(telegramSources.chatId, input.chatId)))
        .get();

      if (existingSource) {
        tx.update(telegramSources)
          .set({
            connectionId: connId,
            title: input.title.trim(),
            username: input.username ?? null,
            sourceType: input.sourceType,
            autoMonitor: input.autoMonitor ?? true,
            isActive: true,
          })
          .where(eq(telegramSources.id, existingSource.id))
          .run();
      } else {
        tx.insert(telegramSources)
          .values({
            id: sourceId,
            businessId: ctx.businessId,
            connectionId: connId,
            chatId: input.chatId.trim(),
            title: input.title.trim(),
            username: input.username ?? null,
            sourceType: input.sourceType,
            autoMonitor: input.autoMonitor ?? true,
            isActive: true,
            createdAt: now,
          })
          .run();
      }
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "telegram.source_connected",
      targetType: "telegram_source",
      targetId: input.chatId,
      details: { connectionType: "bot_api", sourceType: input.sourceType },
    });

    return this.listConnections(ctx.businessId);
  }

  connectMtprotoSession(
    ctx: TenantContext,
    input: {
      displayLabel: string;
      sessionString: string;
      sources?: Array<{ chatId: string; title: string; username?: string; sourceType: "channel" | "group" }>;
    }
  ) {
    if (!input.sessionString || input.sessionString.trim().length < 8) {
      throw badRequest("INVALID_SESSION", "Authorized Telegram session string is required.");
    }

    const activeSources = this.db
      .select()
      .from(telegramSources)
      .where(and(eq(telegramSources.businessId, ctx.businessId), eq(telegramSources.isActive, true)))
      .all();
    const toAdd = input.sources?.length ?? 0;
    if (toAdd > 0) {
      this.billing.assertCanConsume(ctx.businessId, "max_telegram_sources", activeSources.length + toAdd - 1);
    }

    const now = new Date().toISOString();
    const connId = newId("tgc");
    const encrypted = encryptSecret(input.sessionString.trim(), this.config.encryptionMasterKey);

    this.db.transaction((tx) => {
      tx.insert(telegramConnections)
        .values({
          id: connId,
          businessId: ctx.businessId,
          connectionType: "mtproto",
          displayLabel: input.displayLabel.trim(),
          encryptedSession: encrypted,
          status: "connected",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      for (const s of input.sources ?? []) {
        tx.insert(telegramSources)
          .values({
            id: newId("tgs"),
            businessId: ctx.businessId,
            connectionId: connId,
            chatId: s.chatId.trim(),
            title: s.title.trim(),
            username: s.username ?? null,
            sourceType: s.sourceType,
            autoMonitor: true,
            isActive: true,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
      }
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "telegram.mtproto_connected",
      targetType: "telegram_connection",
      targetId: connId,
    });

    return this.listConnections(ctx.businessId);
  }

  disconnectConnection(ctx: TenantContext, connectionId: string) {
    const conn = this.db
      .select()
      .from(telegramConnections)
      .where(
        and(eq(telegramConnections.id, connectionId), eq(telegramConnections.businessId, ctx.businessId))
      )
      .get();
    if (!conn) throw notFound("Telegram connection not found.");

    const now = new Date().toISOString();
    this.db.transaction((tx) => {
      tx.update(telegramConnections)
        .set({ status: "disconnected", encryptedSession: null, updatedAt: now })
        .where(eq(telegramConnections.id, conn.id))
        .run();
      tx.update(telegramSources)
        .set({ isActive: false, autoMonitor: false })
        .where(and(eq(telegramSources.connectionId, conn.id), eq(telegramSources.businessId, ctx.businessId)))
        .run();
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "telegram.connection_disconnected",
      targetType: "telegram_connection",
      targetId: conn.id,
    });
  }

  markConnectionStatus(
    businessId: string,
    connectionId: string,
    status: "connected" | "degraded" | "expired" | "disconnected",
    lastError?: string | null
  ) {
    this.db
      .update(telegramConnections)
      .set({
        status,
        lastError: lastError ?? null,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(telegramConnections.id, connectionId), eq(telegramConnections.businessId, businessId)))
      .run();
  }
}
