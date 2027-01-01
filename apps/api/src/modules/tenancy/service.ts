import { and, eq } from "drizzle-orm";
import {
  DEFAULT_ROLE_PERMISSIONS,
  type BusinessCategory,
  type Language,
  type RoleName,
} from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import {
  businessModules,
  businessSettings,
  businesses,
  inventoryBalances,
  productImages,
  products,
  productVariants,
  roles,
  staffInvites,
  staffMemberships,
  userSessions,
  users,
} from "../../db/schema.js";
import { newId, randomToken, sha256Hex } from "../../core/crypto.js";
import type { AuthContext, TenantContext } from "../../core/context.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { AuditService } from "../audit/service.js";
import { BillingService } from "../billing/service.js";

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "donsa-shop";
}

export class TenancyService {
  private readonly audit: AuditService;
  private readonly billing: BillingService;

  constructor(private readonly db: AppDatabase) {
    this.audit = new AuditService(db);
    this.billing = new BillingService(db);
  }

  createBusiness(
    auth: AuthContext,
    rawToken: string,
    input: {
      name: string;
      category?: BusinessCategory;
      language?: Language;
      calendarPref?: "ethiopian" | "gregorian";
      description?: string;
      phone?: string;
      telegramHandle?: string;
    }
  ) {
    const businessId = newId("biz");
    const now = new Date().toISOString();
    const baseSlug = slugify(input.name);
    const existingSlug = this.db.select().from(businesses).where(eq(businesses.slug, baseSlug)).get();
    const slug = existingSlug ? `${baseSlug}-${businessId.slice(-4)}` : baseSlug;

    const category = input.category ?? "retail_seller";
    const primaryLang = input.language ?? auth.preferredLang ?? "en";

    this.db.transaction((tx) => {
      tx.insert(businesses)
        .values({
          id: businessId,
          slug,
          name: input.name.trim(),
          category,
          primaryLang,
          currency: "ETB",
          calendarPref: input.calendarPref ?? auth.calendarPref ?? "ethiopian",
          timezone: "Africa/Addis_Ababa",
          description: input.description ?? null,
          phone: input.phone ?? null,
          telegramHandle: input.telegramHandle ?? null,
          onboardingStep: 3,
          onboardingCompleted: false,
          storefrontPublished: false,
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(businessSettings)
        .values({
          businessId,
          confidenceThreshold: 0.85,
          autoApproveCatalogDrafts: false,
          autoProposeExplicitQty: true,
          lowStockDefaultThreshold: 3,
          requireOrderConfirmation: true,
          telegramAlertsEnabled: true,
          updatedAt: now,
        })
        .run();

      const modules = [
        { key: "catalog", enabled: true },
        { key: "inventory", enabled: true },
        { key: "orders", enabled: true },
        { key: "telegram", enabled: true },
        { key: "customers", enabled: true },
        { key: "analytics", enabled: true },
        { key: "appointments", enabled: category === "salon_beauty" || category === "tutor_training" },
      ];
      for (const m of modules) {
        tx.insert(businessModules)
          .values({
            id: newId("mod"),
            businessId,
            moduleKey: m.key,
            enabled: m.enabled,
            configJson: "{}",
          })
          .run();
      }

      let ownerRoleId: string | null = null;
      for (const roleKey of ["owner", "manager", "inventory_staff", "sales_staff", "viewer"] as const) {
        const rId = newId("rol");
        if (roleKey === "owner") ownerRoleId = rId;
        tx.insert(roles)
          .values({
            id: rId,
            businessId,
            name: roleKey,
            permissionsJson: JSON.stringify(DEFAULT_ROLE_PERMISSIONS[roleKey]),
            isSystem: true,
          })
          .run();
      }

      tx.insert(staffMemberships)
        .values({
          id: newId("mem"),
          businessId,
          userId: auth.userId,
          roleId: ownerRoleId,
          roleName: "owner",
          status: "active",
          createdAt: now,
        })
        .run();

      tx.update(userSessions)
        .set({ activeBusinessId: businessId })
        .where(eq(userSessions.tokenHash, sha256Hex(rawToken)))
        .run();
    });

    this.billing.ensureFreeSubscription(businessId);
    this.audit.record({
      businessId,
      actorUserId: auth.userId,
      actorRole: "owner",
      action: "business.created",
      targetType: "business",
      targetId: businessId,
      details: { category, primaryLang },
    });

    return this.getBusinessDetail(businessId);
  }

  getBusinessDetail(businessId: string) {
    const business = this.db.select().from(businesses).where(eq(businesses.id, businessId)).get();
    if (!business) throw notFound("Business not found");
    const settings = this.db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.businessId, businessId))
      .get();
    const modules = this.db
      .select()
      .from(businessModules)
      .where(eq(businessModules.businessId, businessId))
      .all();
    const entitlements = this.billing.getBusinessEntitlements(businessId);
    return { business, settings, modules, ...entitlements };
  }

  updateBusiness(
    ctx: TenantContext,
    updates: {
      name?: string;
      category?: BusinessCategory;
      primaryLang?: Language;
      calendarPref?: "ethiopian" | "gregorian";
      description?: string;
      phone?: string;
      telegramHandle?: string;
      onboardingStep?: number;
      onboardingCompleted?: boolean;
      storefrontPublished?: boolean;
      listInDirectory?: boolean;
      settings?: Partial<{
        confidenceThreshold: number;
        autoApproveCatalogDrafts: boolean;
        autoProposeExplicitQty: boolean;
        lowStockDefaultThreshold: number;
        requireOrderConfirmation: boolean;
        telegramAlertsEnabled: boolean;
      }>;
    }
  ) {
    const now = new Date().toISOString();
    const { settings, ...bizFields } = updates;
    if (Object.keys(bizFields).length > 0) {
      this.db
        .update(businesses)
        .set({ ...bizFields, updatedAt: now })
        .where(eq(businesses.id, ctx.businessId))
        .run();
    }
    if (settings && Object.keys(settings).length > 0) {
      this.db
        .update(businessSettings)
        .set({ ...settings, updatedAt: now })
        .where(eq(businessSettings.businessId, ctx.businessId))
        .run();
    }

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "business.updated",
      targetType: "business",
      targetId: ctx.businessId,
    });
    return this.getBusinessDetail(ctx.businessId);
  }

  listUserBusinesses(userId: string) {
    const memberships = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.userId, userId), eq(staffMemberships.status, "active")))
      .all();
    return memberships.map((m) => {
      const biz = this.db.select().from(businesses).where(eq(businesses.id, m.businessId)).get();
      return { membership: m, business: biz };
    });
  }

  listStaff(businessId: string) {
    const rows = this.db
      .select({
        membershipId: staffMemberships.id,
        userId: staffMemberships.userId,
        roleName: staffMemberships.roleName,
        status: staffMemberships.status,
        createdAt: staffMemberships.createdAt,
        fullName: users.fullName,
        email: users.email,
        phone: users.phone,
        telegramUsername: users.telegramUsername,
      })
      .from(staffMemberships)
      .innerJoin(users, eq(staffMemberships.userId, users.id))
      .where(eq(staffMemberships.businessId, businessId))
      .all();
    return rows;
  }

  createStaffInvite(
    ctx: TenantContext,
    input: { roleName: Exclude<RoleName, "super_admin">; targetIdentifier?: string }
  ) {
    const currentStaff = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.businessId, ctx.businessId), eq(staffMemberships.status, "active")))
      .all();
    this.billing.assertCanConsume(ctx.businessId, "max_staff_members", currentStaff.length);

    const rawToken = randomToken(16);
    const inviteId = newId("inv");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    this.db
      .insert(staffInvites)
      .values({
        id: inviteId,
        businessId: ctx.businessId,
        tokenHash: sha256Hex(rawToken),
        roleName: input.roleName,
        targetIdentifier: input.targetIdentifier ?? null,
        expiresAt,
        createdByUserId: ctx.userId,
        createdAt: new Date().toISOString(),
      })
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "staff.invite_created",
      targetType: "staff_invite",
      targetId: inviteId,
      details: { roleName: input.roleName },
    });

    return { inviteId, inviteToken: rawToken, expiresAt, roleName: input.roleName };
  }

  acceptStaffInvite(auth: AuthContext, rawSessionToken: string, inviteToken: string) {
    const invite = this.db
      .select()
      .from(staffInvites)
      .where(eq(staffInvites.tokenHash, sha256Hex(inviteToken)))
      .get();
    if (!invite) throw notFound("Invite not found.");
    if (invite.acceptedAt) throw conflict("INVITE_USED", "Invite already accepted.");
    if (new Date(invite.expiresAt).getTime() <= Date.now()) {
      throw badRequest("INVITE_EXPIRED", "Invite token has expired.");
    }

    const existing = this.db
      .select()
      .from(staffMemberships)
      .where(
        and(
          eq(staffMemberships.businessId, invite.businessId),
          eq(staffMemberships.userId, auth.userId)
        )
      )
      .get();
    if (existing && existing.status === "active") {
      throw conflict("ALREADY_MEMBER", "Already a member of this business.");
    }

    const now = new Date().toISOString();
    const roleRow = this.db
      .select()
      .from(roles)
      .where(and(eq(roles.businessId, invite.businessId), eq(roles.name, invite.roleName)))
      .get();

    this.db.transaction((tx) => {
      if (existing) {
        tx.update(staffMemberships)
          .set({ roleName: invite.roleName, roleId: roleRow?.id ?? null, status: "active" })
          .where(eq(staffMemberships.id, existing.id))
          .run();
      } else {
        tx.insert(staffMemberships)
          .values({
            id: newId("mem"),
            businessId: invite.businessId,
            userId: auth.userId,
            roleId: roleRow?.id ?? null,
            roleName: invite.roleName,
            status: "active",
            invitedByUserId: invite.createdByUserId,
            createdAt: now,
          })
          .run();
      }
      tx.update(staffInvites)
        .set({ acceptedAt: now })
        .where(eq(staffInvites.id, invite.id))
        .run();
      tx.update(userSessions)
        .set({ activeBusinessId: invite.businessId })
        .where(eq(userSessions.tokenHash, sha256Hex(rawSessionToken)))
        .run();
    });

    this.audit.record({
      businessId: invite.businessId,
      actorUserId: auth.userId,
      actorRole: invite.roleName,
      action: "staff.invite_accepted",
      targetType: "staff_membership",
      targetId: auth.userId,
    });

    return { businessId: invite.businessId, roleName: invite.roleName };
  }

  updateStaffRole(ctx: TenantContext, membershipId: string, roleName: Exclude<RoleName, "super_admin">) {
    const target = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.id, membershipId), eq(staffMemberships.businessId, ctx.businessId)))
      .get();
    if (!target) throw notFound("Staff membership not found.");

    if (target.roleName === "owner" && roleName !== "owner") {
      const owners = this.db
        .select()
        .from(staffMemberships)
        .where(
          and(
            eq(staffMemberships.businessId, ctx.businessId),
            eq(staffMemberships.roleName, "owner"),
            eq(staffMemberships.status, "active")
          )
        )
        .all();
      if (owners.length <= 1) {
        throw badRequest("LAST_OWNER", "Cannot demote the last active owner.");
      }
    }

    this.db
      .update(staffMemberships)
      .set({ roleName })
      .where(eq(staffMemberships.id, target.id))
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "staff.role_updated",
      targetType: "staff_membership",
      targetId: target.id,
      details: { roleName },
    });
  }

  revokeStaff(ctx: TenantContext, membershipId: string) {
    const target = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.id, membershipId), eq(staffMemberships.businessId, ctx.businessId)))
      .get();
    if (!target) throw notFound("Staff membership not found.");
    if (target.roleName === "owner") {
      const owners = this.db
        .select()
        .from(staffMemberships)
        .where(
          and(
            eq(staffMemberships.businessId, ctx.businessId),
            eq(staffMemberships.roleName, "owner"),
            eq(staffMemberships.status, "active")
          )
        )
        .all();
      if (owners.length <= 1) {
        throw forbidden("Cannot remove the last active owner.");
      }
    }
    this.db
      .update(staffMemberships)
      .set({ status: "revoked" })
      .where(eq(staffMemberships.id, target.id))
      .run();

    this.audit.record({
      businessId: ctx.businessId,
      actorUserId: ctx.userId,
      actorRole: ctx.roleName,
      action: "staff.revoked",
      targetType: "staff_membership",
      targetId: target.id,
    });
  }

  getPublicStorefront(slug: string) {
    const biz = this.db
      .select()
      .from(businesses)
      .where(and(eq(businesses.slug, slug), eq(businesses.storefrontPublished, true)))
      .get();
    if (!biz) throw notFound("Storefront not found or not published.");

    const activeProducts = this.db
      .select()
      .from(products)
      .where(and(eq(products.businessId, biz.id), eq(products.status, "active")))
      .all();

    const items = activeProducts.map((p) => {
      const variants = this.db
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, p.id))
        .all();
      const balances = this.db
        .select()
        .from(inventoryBalances)
        .where(eq(inventoryBalances.productId, p.id))
        .all();
      const balMap = new Map(balances.map((b) => [b.variantId, b.onHand - b.reserved]));
      const images = this.db
        .select()
        .from(productImages)
        .where(eq(productImages.productId, p.id))
        .all();

      return {
        id: p.id,
        name: p.name,
        description: p.description,
        category: p.category,
        sellingPriceEtb: p.sellingPriceEtb,
        images: images.map((img) => `/api/v1/public/media/${img.id}`),
        variants: variants.map((v) => ({
          id: v.id,
          label: v.label,
          size: v.size,
          color: v.color,
          sellingPriceEtb: v.sellingPriceEtb ?? p.sellingPriceEtb,
          available: Math.max(0, balMap.get(v.id) ?? 0),
        })),
      };
    });

    return {
      business: {
        id: biz.id,
        slug: biz.slug,
        name: biz.name,
        description: biz.description,
        category: biz.category,
        phone: biz.phone,
        telegramHandle: biz.telegramHandle,
        currency: biz.currency,
      },
      products: items,
    };
  }

  listPublicMarket(opts?: { q?: string; category?: string }) {
    const listedShops = this.db
      .select()
      .from(businesses)
      .where(
        and(
          eq(businesses.storefrontPublished, true),
          eq(businesses.listInDirectory, true),
          eq(businesses.status, "active")
        )
      )
      .all();

    const q = opts?.q?.trim().toLowerCase() ?? "";
    const cat = opts?.category?.trim() ?? "";

    const results = listedShops
      .filter((b) => !cat || cat === "all" || b.category === cat)
      .map((b) => {
        const activeProducts = this.db
          .select()
          .from(products)
          .where(and(eq(products.businessId, b.id), eq(products.status, "active")))
          .all();
        const images = this.db
          .select()
          .from(productImages)
          .where(eq(productImages.businessId, b.id))
          .all();
        const firstImgByProd = new Map<string, string>();
        for (const img of images) {
          if (!firstImgByProd.has(img.productId)) {
            firstImgByProd.set(img.productId, `/api/v1/public/media/${img.id}`);
          }
        }

        const matchingProducts = q
          ? activeProducts.filter(
              (p) =>
                p.name.toLowerCase().includes(q) ||
                p.description.toLowerCase().includes(q) ||
                p.category.toLowerCase().includes(q)
            )
          : activeProducts;

        const shopMatchesQuery =
          !q ||
          b.name.toLowerCase().includes(q) ||
          (b.description ?? "").toLowerCase().includes(q) ||
          matchingProducts.length > 0;

        if (!shopMatchesQuery) return null;

        const previewList = (matchingProducts.length > 0 ? matchingProducts : activeProducts).slice(0, 4);

        return {
          id: b.id,
          slug: b.slug,
          name: b.name,
          description: b.description,
          category: b.category,
          phone: b.phone,
          telegramHandle: b.telegramHandle,
          currency: b.currency,
          productCount: activeProducts.length,
          featuredProducts: previewList.map((p) => ({
            id: p.id,
            name: p.name,
            sellingPriceEtb: p.sellingPriceEtb,
            imageUrl: firstImgByProd.get(p.id) ?? null,
          })),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return results;
  }
}
