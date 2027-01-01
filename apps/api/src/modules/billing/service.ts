import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../../db/client.js";
import { planEntitlements, plans, subscriptions, usageRecords } from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { badRequest, forbidden } from "../../core/errors.js";

export class BillingService {
  constructor(private readonly db: AppDatabase) {}

  ensureFreeSubscription(businessId: string): void {
    const existing = this.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.businessId, businessId))
      .get();
    if (existing) return;
    const now = new Date().toISOString();
    this.db
      .insert(subscriptions)
      .values({
        businessId,
        planCode: "free",
        status: "active",
        startedAt: now,
        renewsAt: null,
        updatedAt: now,
      })
      .run();
  }

  getBusinessEntitlements(businessId: string) {
    this.ensureFreeSubscription(businessId);
    const sub = this.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.businessId, businessId))
      .get()!;
    const plan = this.db.select().from(plans).where(eq(plans.code, sub.planCode)).get();
    const ents = this.db
      .select()
      .from(planEntitlements)
      .where(eq(planEntitlements.planCode, sub.planCode))
      .all();
    const allPlans = this.db.select().from(plans).all();

    return {
      subscription: sub,
      plan,
      entitlements: Object.fromEntries(
        ents.map((e) => [e.entitlementKey, { limit: e.limitValue, enabled: e.isEnabled }])
      ),
      availablePlans: allPlans,
    };
  }

  assertCanConsume(businessId: string, entitlementKey: string, currentCount: number): void {
    const info = this.getBusinessEntitlements(businessId);
    if (info.subscription.status === "lapsed") {
      throw forbidden("Subscription lapsed; upgrade or renew to add new records.");
    }
    const ent = info.entitlements[entitlementKey];
    if (!ent) return;
    if (!ent.enabled) {
      throw forbidden(`Feature '${entitlementKey}' requires a higher plan.`);
    }
    if (ent.limit !== null && currentCount >= ent.limit) {
      throw forbidden(`Plan limit reached for '${entitlementKey}' (${ent.limit}).`);
    }
  }

  changePlan(businessId: string, planCode: string) {
    const plan = this.db.select().from(plans).where(eq(plans.code, planCode)).get();
    if (!plan) throw badRequest("INVALID_PLAN", `Unknown plan: ${planCode}`);
    this.ensureFreeSubscription(businessId);
    const now = new Date().toISOString();
    this.db
      .update(subscriptions)
      .set({ planCode: plan.code, status: "active", updatedAt: now })
      .where(eq(subscriptions.businessId, businessId))
      .run();
    return this.getBusinessEntitlements(businessId);
  }

  incrementUsage(businessId: string, metricKey: string, delta = 1): void {
    const periodKey = new Date().toISOString().slice(0, 7); // YYYY-MM
    const now = new Date().toISOString();
    const existing = this.db
      .select()
      .from(usageRecords)
      .where(
        and(
          eq(usageRecords.businessId, businessId),
          eq(usageRecords.metricKey, metricKey),
          eq(usageRecords.periodKey, periodKey)
        )
      )
      .get();

    if (!existing) {
      this.db
        .insert(usageRecords)
        .values({
          id: newId("usg"),
          businessId,
          metricKey,
          periodKey,
          count: delta,
          updatedAt: now,
        })
        .run();
    } else {
      this.db
        .update(usageRecords)
        .set({ count: existing.count + delta, updatedAt: now })
        .where(eq(usageRecords.id, existing.id))
        .run();
    }
  }
}
