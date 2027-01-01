export type RoleName =
  | "owner"
  | "manager"
  | "inventory_staff"
  | "sales_staff"
  | "viewer"
  | "super_admin";

export type Permission =
  | "business:read"
  | "business:settings"
  | "staff:manage"
  | "telegram:read"
  | "telegram:manage"
  | "catalog:read"
  | "catalog:write"
  | "inventory:read"
  | "inventory:adjust"
  | "orders:read"
  | "orders:create"
  | "orders:transition"
  | "customers:read"
  | "customers:write"
  | "customers:export_erase"
  | "review:read"
  | "review:decide"
  | "analytics:read"
  | "billing:manage"
  | "audit:read"
  | "platform:admin";

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleName, readonly Permission[]> = {
  owner: [
    "business:read",
    "business:settings",
    "staff:manage",
    "telegram:read",
    "telegram:manage",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:adjust",
    "orders:read",
    "orders:create",
    "orders:transition",
    "customers:read",
    "customers:write",
    "customers:export_erase",
    "review:read",
    "review:decide",
    "analytics:read",
    "billing:manage",
    "audit:read",
  ],
  manager: [
    "business:read",
    "telegram:read",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:adjust",
    "orders:read",
    "orders:create",
    "orders:transition",
    "customers:read",
    "customers:write",
    "review:read",
    "review:decide",
    "analytics:read",
    "audit:read",
  ],
  inventory_staff: [
    "business:read",
    "catalog:read",
    "inventory:read",
    "inventory:adjust",
    "review:read",
  ],
  sales_staff: [
    "business:read",
    "catalog:read",
    "inventory:read",
    "orders:read",
    "orders:create",
    "orders:transition",
    "customers:read",
    "customers:write",
  ],
  viewer: [
    "business:read",
    "catalog:read",
    "inventory:read",
    "orders:read",
    "analytics:read",
  ],
  super_admin: [
    "business:read",
    "business:settings",
    "staff:manage",
    "telegram:read",
    "telegram:manage",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:adjust",
    "orders:read",
    "orders:create",
    "orders:transition",
    "customers:read",
    "customers:write",
    "customers:export_erase",
    "review:read",
    "review:decide",
    "analytics:read",
    "billing:manage",
    "audit:read",
    "platform:admin",
  ],
};

export function hasPermission(
  role: RoleName,
  required: Permission,
  customPermissions?: readonly string[] | null
): boolean {
  if (customPermissions && customPermissions.length > 0) {
    return customPermissions.includes(required);
  }
  return DEFAULT_ROLE_PERMISSIONS[role]?.includes(required) ?? false;
}
