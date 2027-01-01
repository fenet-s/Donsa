import { eq } from "drizzle-orm";
import type { AppDatabase } from "./client.js";
import { plans, planEntitlements } from "./schema.js";
import { newId } from "../core/crypto.js";

const DEFAULT_PLANS = [
  { code: "free", name: "Free", monthlyPriceEtb: 0 },
  { code: "pro", name: "Pro", monthlyPriceEtb: 950 },
  { code: "business", name: "Business", monthlyPriceEtb: 2900 },
] as const;

const DEFAULT_ENTITLEMENTS: Array<{
  planCode: string;
  key: string;
  limitValue: number | null;
  enabled: boolean;
}> = [
  // Free tier (PRD §13: configurable limits, not hardcoded)
  { planCode: "free", key: "max_products", limitValue: 50, enabled: true },
  { planCode: "free", key: "max_telegram_sources", limitValue: 1, enabled: true },
  { planCode: "free", key: "max_staff_members", limitValue: 2, enabled: true },
  { planCode: "free", key: "continuous_monitoring", limitValue: null, enabled: true },
  { planCode: "free", key: "ai_extraction", limitValue: 0, enabled: false },
  { planCode: "free", key: "advanced_analytics", limitValue: null, enabled: false },
  // Pro tier
  { planCode: "pro", key: "max_products", limitValue: 1000, enabled: true },
  { planCode: "pro", key: "max_telegram_sources", limitValue: 5, enabled: true },
  { planCode: "pro", key: "max_staff_members", limitValue: 10, enabled: true },
  { planCode: "pro", key: "continuous_monitoring", limitValue: null, enabled: true },
  { planCode: "pro", key: "ai_extraction", limitValue: 1000, enabled: true },
  { planCode: "pro", key: "advanced_analytics", limitValue: null, enabled: true },
  // Business tier
  { planCode: "business", key: "max_products", limitValue: null, enabled: true },
  { planCode: "business", key: "max_telegram_sources", limitValue: 25, enabled: true },
  { planCode: "business", key: "max_staff_members", limitValue: 50, enabled: true },
  { planCode: "business", key: "continuous_monitoring", limitValue: null, enabled: true },
  { planCode: "business", key: "ai_extraction", limitValue: 10000, enabled: true },
  { planCode: "business", key: "advanced_analytics", limitValue: null, enabled: true },
];

export function seedPlansAndEntitlements(db: AppDatabase): void {
  for (const plan of DEFAULT_PLANS) {
    const existing = db.select().from(plans).where(eq(plans.code, plan.code)).get();
    if (!existing) {
      db.insert(plans).values({ ...plan, isActive: true }).run();
    }
  }

  for (const ent of DEFAULT_ENTITLEMENTS) {
    db.insert(planEntitlements)
      .values({
        id: newId("ent"),
        planCode: ent.planCode,
        entitlementKey: ent.key,
        limitValue: ent.limitValue,
        isEnabled: ent.enabled,
      })
      .onConflictDoNothing()
      .run();
  }
}
