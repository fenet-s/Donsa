import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import { notifications } from "../../db/schema.js";
import { newId } from "../../core/crypto.js";

export class NotificationsService {
  constructor(private readonly db: AppDatabase) {}

  notify(input: {
    businessId: string;
    userId?: string | null;
    type: string;
    title: string;
    body: string;
    metadata?: Record<string, unknown>;
  }) {
    const id = newId("ntf");
    const row = {
      id,
      businessId: input.businessId,
      userId: input.userId ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      metadataJson: JSON.stringify(input.metadata ?? {}),
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.db.insert(notifications).values(row).run();
    return row;
  }

  list(businessId: string, unreadOnly = false) {
    const whereClause = unreadOnly
      ? and(eq(notifications.businessId, businessId), eq(notifications.isRead, false))
      : eq(notifications.businessId, businessId);
    return this.db
      .select()
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt))
      .limit(50)
      .all();
  }

  markRead(businessId: string, notificationId: string) {
    this.db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.businessId, businessId)))
      .run();
  }
}
