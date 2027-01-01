import { desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import { auditLogs } from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { sanitizeLogMeta } from "../../core/logger.js";

export class AuditService {
  constructor(private readonly db: AppDatabase) {}

  record(input: {
    businessId: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
  }): void {
    this.db
      .insert(auditLogs)
      .values({
        id: newId("aud"),
        businessId: input.businessId,
        actorUserId: input.actorUserId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        detailsJson: JSON.stringify(sanitizeLogMeta(input.details) ?? {}),
        createdAt: new Date().toISOString(),
      })
      .run();
  }

  list(businessId: string, limit = 50) {
    return this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.businessId, businessId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .all();
  }
}
