import type { Permission, RoleName } from "@donsa/shared";
import { hasPermission } from "@donsa/shared";
import { forbidden, unauthorized } from "./errors.js";

export interface AuthContext {
  userId: string;
  fullName: string;
  preferredLang: "en" | "am" | "om";
  calendarPref: "ethiopian" | "gregorian";
  isSuperAdmin: boolean;
  businessId: string | null;
  roleName: RoleName | null;
  customPermissions: string[] | null;
}

export interface TenantContext extends AuthContext {
  businessId: string;
  roleName: RoleName;
}

export function requireTenant(auth: AuthContext | null | undefined): TenantContext {
  if (!auth) throw unauthorized();
  if (!auth.businessId || !auth.roleName) {
    throw forbidden("No active business selected");
  }
  return auth as TenantContext;
}

export function requirePermission(auth: AuthContext | null | undefined, perm: Permission): TenantContext {
  const ctx = requireTenant(auth);
  if (ctx.isSuperAdmin) return ctx;
  if (!hasPermission(ctx.roleName, perm, ctx.customPermissions)) {
    throw forbidden(`Missing permission: ${perm}`);
  }
  return ctx;
}
