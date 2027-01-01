import { and, desc, eq } from "drizzle-orm";
import type { Language } from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import { customerConsents, customers, orders } from "../../db/schema.js";
import { newId } from "../../core/crypto.js";
import { conflict, notFound } from "../../core/errors.js";
import type { TenantContext } from "../../core/context.js";
import { AuditService } from "../audit/service.js";

export class CustomersService {
  private readonly audit: AuditService;

  constructor(private readonly db: AppDatabase) {
    this.audit = new AuditService(db);
  }

  list(businessId: string, search?: string) {
    const rows = this.db
      .select()
      .from(customers)
      .where(eq(customers.businessId, businessId))
      .orderBy(desc(customers.updatedAt))
      .all();

    if (!search) return rows;
    const q = search.toLowerCase();
    return rows.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone ?? "").toLowerCase().includes(q) ||
        (c.telegramUsername ?? "").toLowerCase().includes(q)
    );
  }

  getDetail(businessId: string, customerId: string) {
    const cust = this.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.businessId, businessId)))
      .get();
    if (!cust) throw notFound("Customer not found.");

    const orderHistory = this.db
      .select()
      .from(orders)
      .where(and(eq(orders.businessId, businessId), eq(orders.customerId, customerId)))
      .orderBy(desc(orders.createdAt))
      .all();

    const consents = this.db
      .select()
      .from(customerConsents)
      .where(and(eq(customerConsents.businessId, businessId), eq(customerConsents.customerId, customerId)))
      .all();

    return { customer: cust, orders: orderHistory, consents };
  }

  create(
    ctx: TenantContext,
    input: {
      name: string;
      phone?: string;
      telegramId?: string;
      telegramUsername?: string;
      preferredLang?: Language;
      notes?: string;
      consentGiven?: boolean;
      channel?: string;
    }
  ) {
    if (input.telegramId) {
      const existing = this.db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.businessId, ctx.businessId),
            eq(customers.telegramId, input.telegramId.trim())
          )
        )
        .get();
      if (existing) {
        throw conflict("CUSTOMER_EXISTS", "Customer with this Telegram ID already exists.");
      }
    }

    const id = newId("cus");
    const now = new Date().toISOString();

    this.db.transaction((tx) => {
      tx.insert(customers)
        .values({
          id,
          businessId: ctx.businessId,
          name: input.name.trim(),
          phone: input.phone?.trim() || null,
          telegramId: input.telegramId?.trim() || null,
          telegramUsername: input.telegramUsername?.trim() || null,
          preferredLang: input.preferredLang ?? "en",
          notes: input.notes?.trim() ?? "",
          status: "active",
          totalOrdersCount: 0,
          totalSpentEtb: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      if (typeof input.consentGiven === "boolean") {
        tx.insert(customerConsents)
          .values({
            id: newId("con"),
            businessId: ctx.businessId,
            customerId: id,
            channel: input.channel ?? "manual",
            consentGiven: input.consentGiven,
            noticeVersion: "v2.0",
            recordedAt: now,
          })
          .run();
      }
    });

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "customer.created",
      targetType: "customer",
      targetId: id,
    });

    return this.getDetail(ctx.businessId, id).customer;
  }

  update(
    ctx: TenantContext,
    customerId: string,
    updates: Partial<{
      name: string;
      phone: string | null;
      preferredLang: Language;
      notes: string;
    }>
  ) {
    const existing = this.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.businessId, ctx.businessId)))
      .get();
    if (!existing) throw notFound("Customer not found.");

    this.db
      .update(customers)
      .set({ ...updates, updatedAt: new Date().toISOString() })
      .where(and(eq(customers.id, customerId), eq(customers.businessId, ctx.businessId)))
      .run();

    return this.getDetail(ctx.businessId, customerId).customer;
  }

  exportCustomer(ctx: TenantContext, customerId: string) {
    const detail = this.getDetail(ctx.businessId, customerId);
    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "customer.exported",
      targetType: "customer",
      targetId: customerId,
    });
    return { exportedAt: new Date().toISOString(), ...detail };
  }

  eraseCustomer(ctx: TenantContext, customerId: string) {
    const existing = this.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.businessId, ctx.businessId)))
      .get();
    if (!existing) throw notFound("Customer not found.");

    this.db
      .update(customers)
      .set({
        name: "Erased Customer",
        phone: null,
        telegramId: null,
        telegramUsername: null,
        notes: "",
        status: "erased",
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(customers.id, customerId), eq(customers.businessId, ctx.businessId)))
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "customer.erased",
      targetType: "customer",
      targetId: customerId,
    });
    return { id: customerId, status: "erased" };
  }
}
