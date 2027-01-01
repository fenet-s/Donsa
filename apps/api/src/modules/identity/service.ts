import { and, eq } from "drizzle-orm";
import type { Language, RoleName } from "@donsa/shared";
import type { AppDatabase } from "../../db/client.js";
import { staffMemberships, userSessions, users } from "../../db/schema.js";
import {
  hashPassword,
  newId,
  randomToken,
  sha256Hex,
  verifyPassword,
  verifyTelegramInitData,
} from "../../core/crypto.js";
import type { AuthContext } from "../../core/context.js";
import { badRequest, conflict, forbidden, unauthorized } from "../../core/errors.js";

const SESSION_DAYS = 14;

export class IdentityService {
  constructor(private readonly db: AppDatabase) {}

  private isEmail(identifier: string): boolean {
    return identifier.includes("@");
  }

  private createSession(userId: string, activeBusinessId: string | null = null): string {
    const rawToken = randomToken(32);
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    this.db
      .insert(userSessions)
      .values({
        id: newId("ses"),
        userId,
        tokenHash: sha256Hex(rawToken),
        activeBusinessId,
        expiresAt,
        createdAt: new Date().toISOString(),
      })
      .run();
    return rawToken;
  }

  register(input: {
    fullName: string;
    identifier: string;
    password: string;
    language?: Language;
  }) {
    const cleanId = input.identifier.trim().toLowerCase();
    const isEmail = this.isEmail(cleanId);
    const existing = this.db
      .select()
      .from(users)
      .where(isEmail ? eq(users.email, cleanId) : eq(users.phone, cleanId))
      .get();

    if (existing) {
      throw conflict("USER_EXISTS", "An account with this email or phone already exists.");
    }

    const userId = newId("usr");
    const now = new Date().toISOString();
    this.db
      .insert(users)
      .values({
        id: userId,
        fullName: input.fullName.trim(),
        email: isEmail ? cleanId : null,
        phone: isEmail ? null : cleanId,
        passwordHash: hashPassword(input.password),
        preferredLang: input.language ?? "en",
        calendarPref: "ethiopian",
        isSuperAdmin: false,
        status: "active",
        createdAt: now,
      })
      .run();

    const token = this.createSession(userId, null);
    return {
      token,
      user: {
        id: userId,
        fullName: input.fullName.trim(),
        email: isEmail ? cleanId : null,
        phone: isEmail ? null : cleanId,
        preferredLang: input.language ?? "en",
        calendarPref: "ethiopian",
      },
      businesses: [],
    };
  }

  login(input: { identifier: string; password: string }) {
    const cleanId = input.identifier.trim().toLowerCase();
    const isEmail = this.isEmail(cleanId);
    const user = this.db
      .select()
      .from(users)
      .where(isEmail ? eq(users.email, cleanId) : eq(users.phone, cleanId))
      .get();

    if (!user || !user.passwordHash || !verifyPassword(input.password, user.passwordHash)) {
      throw unauthorized("Invalid credentials.");
    }
    if (user.status !== "active") {
      throw forbidden("Account is suspended.");
    }

    const memberships = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.userId, user.id), eq(staffMemberships.status, "active")))
      .all();

    const activeBiz = memberships[0]?.businessId ?? null;
    const token = this.createSession(user.id, activeBiz);

    return {
      token,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        telegramUsername: user.telegramUsername,
        preferredLang: user.preferredLang,
        calendarPref: user.calendarPref,
        isSuperAdmin: user.isSuperAdmin,
      },
      activeBusinessId: activeBiz,
      memberships,
    };
  }

  loginWithTelegramMiniApp(initDataRaw: string, botToken: string) {
    const verified = verifyTelegramInitData(initDataRaw, botToken);
    if (!verified) {
      throw unauthorized("Invalid or expired Telegram Mini App initData signature.");
    }

    let user = this.db
      .select()
      .from(users)
      .where(eq(users.telegramId, verified.id))
      .get();

    const fullName = [verified.firstName, verified.lastName].filter(Boolean).join(" ").trim() || "Telegram User";

    if (!user) {
      const userId = newId("usr");
      const lang: Language = verified.languageCode === "am" ? "am" : "en";
      this.db
        .insert(users)
        .values({
          id: userId,
          fullName,
          telegramId: verified.id,
          telegramUsername: verified.username ?? null,
          preferredLang: lang,
          calendarPref: "ethiopian",
          isSuperAdmin: false,
          status: "active",
          createdAt: new Date().toISOString(),
        })
        .run();
      user = this.db.select().from(users).where(eq(users.id, userId)).get()!;
    }

    const memberships = this.db
      .select()
      .from(staffMemberships)
      .where(and(eq(staffMemberships.userId, user.id), eq(staffMemberships.status, "active")))
      .all();

    const activeBiz = memberships[0]?.businessId ?? null;
    const token = this.createSession(user.id, activeBiz);
    return {
      token,
      user: {
        id: user.id,
        fullName: user.fullName,
        telegramId: user.telegramId,
        telegramUsername: user.telegramUsername,
        preferredLang: user.preferredLang,
        calendarPref: user.calendarPref,
        isSuperAdmin: user.isSuperAdmin,
      },
      activeBusinessId: activeBiz,
      memberships,
    };
  }

  resolveAuthContext(rawToken: string | undefined, requestedBusinessId?: string): AuthContext | null {
    if (!rawToken) return null;
    const session = this.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.tokenHash, sha256Hex(rawToken)))
      .get();
    if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
      return null;
    }

    const user = this.db.select().from(users).where(eq(users.id, session.userId)).get();
    if (!user || user.status !== "active") return null;

    const targetBizId = requestedBusinessId ?? session.activeBusinessId;
    let roleName: RoleName | null = user.isSuperAdmin ? "super_admin" : null;
    let customPermissions: string[] | null = null;
    let resolvedBusinessId: string | null = null;

    if (targetBizId) {
      const membership = this.db
        .select()
        .from(staffMemberships)
        .where(
          and(
            eq(staffMemberships.userId, user.id),
            eq(staffMemberships.businessId, targetBizId),
            eq(staffMemberships.status, "active")
          )
        )
        .get();

      if (membership) {
        resolvedBusinessId = membership.businessId;
        roleName = membership.roleName as RoleName;
        if (membership.customPermissionsJson) {
          try {
            customPermissions = JSON.parse(membership.customPermissionsJson) as string[];
          } catch {
            customPermissions = null;
          }
        }
      } else if (user.isSuperAdmin) {
        resolvedBusinessId = targetBizId;
        roleName = "super_admin";
      } else if (requestedBusinessId) {
        // Explicit attempt to access a business the user does not belong to
        throw forbidden("You do not belong to the requested business.");
      }
    }

    return {
      userId: user.id,
      fullName: user.fullName,
      preferredLang: (user.preferredLang as Language) ?? "en",
      calendarPref: (user.calendarPref as "ethiopian" | "gregorian") ?? "ethiopian",
      isSuperAdmin: user.isSuperAdmin,
      businessId: resolvedBusinessId,
      roleName,
      customPermissions,
    };
  }

  switchActiveBusiness(rawToken: string, businessId: string): void {
    const session = this.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.tokenHash, sha256Hex(rawToken)))
      .get();
    if (!session) throw unauthorized();

    const user = this.db.select().from(users).where(eq(users.id, session.userId)).get();
    if (!user) throw unauthorized();

    if (!user.isSuperAdmin) {
      const membership = this.db
        .select()
        .from(staffMemberships)
        .where(
          and(
            eq(staffMemberships.userId, user.id),
            eq(staffMemberships.businessId, businessId),
            eq(staffMemberships.status, "active")
          )
        )
        .get();
      if (!membership) throw forbidden("Not a member of this business.");
    }

    this.db
      .update(userSessions)
      .set({ activeBusinessId: businessId })
      .where(eq(userSessions.id, session.id))
      .run();
  }

  updatePreferences(userId: string, prefs: { preferredLang?: Language; calendarPref?: "ethiopian" | "gregorian" }) {
    if (!prefs.preferredLang && !prefs.calendarPref) {
      throw badRequest("NO_UPDATES", "Provide preferredLang or calendarPref.");
    }
    this.db
      .update(users)
      .set({
        ...(prefs.preferredLang ? { preferredLang: prefs.preferredLang } : {}),
        ...(prefs.calendarPref ? { calendarPref: prefs.calendarPref } : {}),
      })
      .where(eq(users.id, userId))
      .run();
  }

  logout(rawToken: string | undefined): void {
    if (!rawToken) return;
    this.db.delete(userSessions).where(eq(userSessions.tokenHash, sha256Hex(rawToken))).run();
  }
}
