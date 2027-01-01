import { z } from "zod";

export const BUSINESS_CATEGORIES = [
  "retail_seller",
  "cafe_restaurant",
  "salon_beauty",
  "tutor_training",
  "service_other",
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const ORDER_STATUSES = [
  "pending",
  "awaiting_confirmation",
  "confirmed",
  "processing",
  "ready",
  "completed",
  "cancelled",
  "rejected",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const INVENTORY_MOVEMENT_TYPES = [
  "initial",
  "restock",
  "sale",
  "reservation",
  "release",
  "return",
  "damage",
  "adjustment",
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["awaiting_confirmation", "confirmed", "cancelled", "rejected"],
  awaiting_confirmation: ["confirmed", "cancelled", "rejected"],
  confirmed: ["processing", "ready", "completed", "cancelled"],
  processing: ["ready", "completed", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  rejected: [],
};

export const DONSA_PALETTE = {
  primary: "#123D32",
  secondary: "#28785A",
  tint: "#E6F2EA",
  background: "#F8F8F4",
  text: "#222A26",
  accent: "#D6A54B",
  accentTint: "#FAF2DF",
  obsidian: "#111614",
} as const;

export const RegisterInputSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  identifier: z.string().trim().min(4).max(120),
  password: z.string().min(6).max(128),
  language: z.enum(["en", "am", "om"]).default("en"),
});

export const LoginInputSchema = z.object({
  identifier: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(128),
});

export const CreateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(BUSINESS_CATEGORIES).default("retail_seller"),
  language: z.enum(["en", "am", "om"]).default("en"),
  calendarPref: z.enum(["ethiopian", "gregorian"]).default("ethiopian"),
});
