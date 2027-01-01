import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

export const businesses = sqliteTable(
  "businesses",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull().default("retail_seller"),
    primaryLang: text("primary_lang").notNull().default("en"),
    currency: text("currency").notNull().default("ETB"),
    calendarPref: text("calendar_pref").notNull().default("ethiopian"),
    timezone: text("timezone").notNull().default("Africa/Addis_Ababa"),
    description: text("description"),
    phone: text("phone"),
    telegramHandle: text("telegram_handle"),
    onboardingStep: integer("onboarding_step").notNull().default(1),
    onboardingCompleted: integer("onboarding_completed", { mode: "boolean" }).notNull().default(false),
    storefrontPublished: integer("storefront_published", { mode: "boolean" }).notNull().default(false),
    listInDirectory: integer("list_in_directory", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("active"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("businesses_slug_uq").on(t.slug)]
);

export const businessSettings = sqliteTable("business_settings", {
  businessId: text("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  confidenceThreshold: real("confidence_threshold").notNull().default(0.85),
  autoApproveCatalogDrafts: integer("auto_approve_catalog_drafts", { mode: "boolean" })
    .notNull()
    .default(false),
  autoProposeExplicitQty: integer("auto_propose_explicit_qty", { mode: "boolean" })
    .notNull()
    .default(true),
  lowStockDefaultThreshold: integer("low_stock_default_threshold").notNull().default(3),
  requireOrderConfirmation: integer("require_order_confirmation", { mode: "boolean" })
    .notNull()
    .default(true),
  telegramAlertsEnabled: integer("telegram_alerts_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  updatedAt: text("updated_at").notNull(),
});

export const businessModules = sqliteTable(
  "business_modules",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    moduleKey: text("module_key").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    configJson: text("config_json").notNull().default("{}"),
  },
  (t) => [uniqueIndex("business_modules_biz_key_uq").on(t.businessId, t.moduleKey)]
);

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    telegramId: text("telegram_id"),
    telegramUsername: text("telegram_username"),
    passwordHash: text("password_hash"),
    preferredLang: text("preferred_lang").notNull().default("en"),
    calendarPref: text("calendar_pref").notNull().default("ethiopian"),
    isSuperAdmin: integer("is_super_admin", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("active"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(t.email),
    uniqueIndex("users_phone_uq").on(t.phone),
    uniqueIndex("users_tg_uq").on(t.telegramId),
  ]
);

export const userSessions = sqliteTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    activeBusinessId: text("active_business_id"),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("user_sessions_token_uq").on(t.tokenHash)]
);

export const roles = sqliteTable(
  "roles",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    permissionsJson: text("permissions_json").notNull().default("[]"),
    isSystem: integer("is_system", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [uniqueIndex("roles_biz_name_uq").on(t.businessId, t.name)]
);

export const staffMemberships = sqliteTable(
  "staff_memberships",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id").references(() => roles.id),
    roleName: text("role_name").notNull(),
    customPermissionsJson: text("custom_permissions_json"),
    status: text("status").notNull().default("active"),
    invitedByUserId: text("invited_by_user_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("staff_biz_user_uq").on(t.businessId, t.userId)]
);

export const staffInvites = sqliteTable(
  "staff_invites",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    roleName: text("role_name").notNull(),
    targetIdentifier: text("target_identifier"),
    expiresAt: text("expires_at").notNull(),
    acceptedAt: text("accepted_at"),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("staff_invites_token_uq").on(t.tokenHash)]
);

export const telegramConnections = sqliteTable(
  "telegram_connections",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    connectionType: text("connection_type").notNull(), // bot_api | mtproto
    displayLabel: text("display_label").notNull(),
    encryptedSession: text("encrypted_session"),
    status: text("status").notNull().default("connected"), // connected | degraded | expired | disconnected
    lastError: text("last_error"),
    lastSyncAt: text("last_sync_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("tg_conn_biz_idx").on(t.businessId)]
);

export const telegramSources = sqliteTable(
  "telegram_sources",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => telegramConnections.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    title: text("title").notNull(),
    username: text("username"),
    sourceType: text("source_type").notNull(), // channel | group
    autoMonitor: integer("auto_monitor", { mode: "boolean" }).notNull().default(true),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    lastMessageId: text("last_message_id"),
    lastSyncAt: text("last_sync_at"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("tg_sources_biz_chat_uq").on(t.businessId, t.chatId)]
);

export const telegramImportJobs = sqliteTable(
  "telegram_import_jobs",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => telegramSources.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(), // json_export | forward_batch | mtproto_history
    status: text("status").notNull().default("queued"), // queued | running | paused | completed | failed
    totalEstimated: integer("total_estimated").notNull().default(0),
    processedCount: integer("processed_count").notNull().default(0),
    createdReviewsCount: integer("created_reviews_count").notNull().default(0),
    skippedDuplicateCount: integer("skipped_duplicate_count").notNull().default(0),
    cursorJson: text("cursor_json"),
    errorMessage: text("error_message"),
    startedAt: text("started_at"),
    completedAt: text("completed_at"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("tg_import_jobs_biz_idx").on(t.businessId, t.createdAt)]
);

export const telegramMessages = sqliteTable(
  "telegram_messages",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => telegramSources.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    messageId: text("message_id").notNull(),
    rawText: text("raw_text").notNull().default(""),
    mediaMetaJson: text("media_meta_json").notNull().default("[]"),
    mediaHashesJson: text("media_hashes_json").notNull().default("[]"),
    senderName: text("sender_name"),
    isEdited: integer("is_edited", { mode: "boolean" }).notNull().default(false),
    isForwarded: integer("is_forwarded", { mode: "boolean" }).notNull().default(false),
    forwardedFromChatId: text("forwarded_from_chat_id"),
    forwardedFromMessageId: text("forwarded_from_message_id"),
    telegramDateUtc: text("telegram_date_utc").notNull(),
    ingestedAt: text("ingested_at").notNull(),
  },
  (t) => [uniqueIndex("tg_msg_biz_chat_msg_uq").on(t.businessId, t.chatId, t.messageId)]
);

export const processedMessages = sqliteTable(
  "processed_messages",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    messageId: text("message_id").notNull(),
    contentHash: text("content_hash").notNull(),
    classification: text("classification").notNull(),
    processedAt: text("processed_at").notNull(),
  },
  (t) => [uniqueIndex("proc_msg_biz_chat_msg_uq").on(t.businessId, t.chatId, t.messageId)]
);

export const extractionResults = sqliteTable(
  "extraction_results",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    telegramMessageId: text("telegram_message_id")
      .notNull()
      .references(() => telegramMessages.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    classification: text("classification").notNull(),
    confidence: real("confidence").notNull(),
    extractedJson: text("extracted_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("extract_biz_msg_idx").on(t.businessId, t.telegramMessageId)]
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("General"),
    sku: text("sku"),
    sellingPriceEtb: real("selling_price_etb").notNull().default(0),
    costPriceEtb: real("cost_price_etb"),
    status: text("status").notNull().default("draft"), // draft | active | out_of_stock | archived
    sourceId: text("source_id"),
    sourceChatId: text("source_chat_id"),
    sourceMessageId: text("source_message_id"),
    provenance: text("provenance").notNull().default("manual"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("products_biz_status_idx").on(t.businessId, t.status),
    index("products_biz_source_msg_idx").on(t.businessId, t.sourceChatId, t.sourceMessageId),
  ]
);

export const productVariants = sqliteTable(
  "product_variants",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("Default"),
    size: text("size"),
    color: text("color"),
    model: text("model"),
    material: text("material"),
    sku: text("sku"),
    sellingPriceEtb: real("selling_price_etb"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("variants_biz_prod_idx").on(t.businessId, t.productId)]
);

export const productImages = sqliteTable(
  "product_images",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("prod_images_biz_prod_idx").on(t.businessId, t.productId)]
);

export const reviewItems = sqliteTable(
  "review_items",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    telegramMessageId: text("telegram_message_id")
      .notNull()
      .references(() => telegramMessages.id, { onDelete: "cascade" }),
    extractionResultId: text("extraction_result_id")
      .notNull()
      .references(() => extractionResults.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    itemType: text("item_type").notNull(), // product | stock_update | price_update | order_candidate | duplicate_candidate
    reason: text("reason").notNull(),
    confidence: real("confidence").notNull(),
    suggestedPayloadJson: text("suggested_payload_json").notNull(),
    matchedProductId: text("matched_product_id").references(() => products.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"), // pending | approved | edited_approved | merged | rejected | ignored
    reviewedByUserId: text("reviewed_by_user_id"),
    reviewedAt: text("reviewed_at"),
    resolutionNote: text("resolution_note"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("review_biz_status_idx").on(t.businessId, t.status, t.createdAt)]
);

export const inventoryBalances = sqliteTable(
  "inventory_balances",
  {
    variantId: text("variant_id")
      .primaryKey()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    onHand: integer("on_hand").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(3),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("inv_bal_biz_prod_idx").on(t.businessId, t.productId)]
);

export const inventoryTransactions = sqliteTable(
  "inventory_transactions",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    movementType: text("movement_type").notNull(),
    quantityDelta: integer("quantity_delta").notNull(),
    reservedDelta: integer("reserved_delta").notNull().default(0),
    balanceAfterOnHand: integer("balance_after_on_hand").notNull(),
    balanceAfterReserved: integer("balance_after_reserved").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    actorUserId: text("actor_user_id"),
    note: text("note"),
    idempotencyKey: text("idempotency_key"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("inv_tx_biz_var_idx").on(t.businessId, t.variantId, t.createdAt),
    uniqueIndex("inv_tx_idempotency_uq").on(t.idempotencyKey),
  ]
);

export const customers = sqliteTable(
  "customers",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    telegramId: text("telegram_id"),
    telegramUsername: text("telegram_username"),
    phone: text("phone"),
    preferredLang: text("preferred_lang").notNull().default("en"),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("active"), // active | erased
    totalOrdersCount: integer("total_orders_count").notNull().default(0),
    totalSpentEtb: real("total_spent_etb").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("customers_biz_idx").on(t.businessId, t.status),
    uniqueIndex("customers_biz_tg_uq").on(t.businessId, t.telegramId),
  ]
);

export const customerConsents = sqliteTable(
  "customer_consents",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    consentGiven: integer("consent_given", { mode: "boolean" }).notNull(),
    noticeVersion: text("notice_version").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (t) => [index("cust_consent_idx").on(t.businessId, t.customerId)]
);

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    orderNumber: text("order_number").notNull(),
    customerId: text("customer_id").references(() => customers.id, { onDelete: "set null" }),
    source: text("source").notNull().default("manual"), // manual | telegram_detected | storefront
    status: text("status").notNull().default("pending"),
    paymentStatus: text("payment_status").notNull().default("unpaid"),
    totalEtb: real("total_etb").notNull().default(0),
    paidEtb: real("paid_etb").notNull().default(0),
    deliveryOrPickupInfo: text("delivery_or_pickup_info").notNull().default(""),
    notes: text("notes").notNull().default(""),
    sourceTelegramMessageId: text("source_telegram_message_id"),
    createdByUserId: text("created_by_user_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("orders_biz_num_uq").on(t.businessId, t.orderNumber),
    index("orders_biz_status_idx").on(t.businessId, t.status, t.createdAt),
  ]
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    variantId: text("variant_id")
      .notNull()
      .references(() => productVariants.id),
    productNameSnapshot: text("product_name_snapshot").notNull(),
    variantLabelSnapshot: text("variant_label_snapshot").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceEtb: real("unit_price_etb").notNull(),
    lineTotalEtb: real("line_total_etb").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.businessId, t.orderId)]
);

export const paymentRecords = sqliteTable(
  "payment_records",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amountEtb: real("amount_etb").notNull(),
    method: text("method").notNull().default("cash"),
    reference: text("reference"),
    recordedByUserId: text("recorded_by_user_id"),
    recordedAt: text("recorded_at").notNull(),
  },
  (t) => [index("payments_biz_order_idx").on(t.businessId, t.orderId)]
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    metadataJson: text("metadata_json").notNull().default("{}"),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("notif_biz_read_idx").on(t.businessId, t.isRead, t.createdAt)]
);

export const plans = sqliteTable("plans", {
  code: text("code").primaryKey(), // free | pro | business
  name: text("name").notNull(),
  monthlyPriceEtb: real("monthly_price_etb").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

export const planEntitlements = sqliteTable(
  "plan_entitlements",
  {
    id: text("id").primaryKey(),
    planCode: text("plan_code")
      .notNull()
      .references(() => plans.code, { onDelete: "cascade" }),
    entitlementKey: text("entitlement_key").notNull(),
    limitValue: integer("limit_value"), // null means unlimited
    isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [uniqueIndex("plan_ent_uq").on(t.planCode, t.entitlementKey)]
);

export const subscriptions = sqliteTable("subscriptions", {
  businessId: text("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  planCode: text("plan_code")
    .notNull()
    .references(() => plans.code),
  status: text("status").notNull().default("active"), // active | past_due | lapsed
  startedAt: text("started_at").notNull(),
  renewsAt: text("renews_at"),
  updatedAt: text("updated_at").notNull(),
});

export const usageRecords = sqliteTable(
  "usage_records",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    metricKey: text("metric_key").notNull(),
    periodKey: text("period_key").notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("usage_biz_metric_period_uq").on(t.businessId, t.metricKey, t.periodKey)]
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id").notNull(),
    actorUserId: text("actor_user_id"),
    actorRole: text("actor_role"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    detailsJson: text("details_json").notNull().default("{}"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("audit_biz_created_idx").on(t.businessId, t.createdAt)]
);

export const jobQueue = sqliteTable(
  "job_queue",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id").notNull(),
    jobType: text("job_type").notNull(),
    payloadJson: text("payload_json").notNull(),
    cursorJson: text("cursor_json"),
    status: text("status").notNull().default("queued"), // queued | running | completed | dead_letter
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    runAfter: text("run_after").notNull(),
    lockedAt: text("locked_at"),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("job_queue_status_run_idx").on(t.status, t.runAfter)]
);

export const schema = {
  businesses,
  businessSettings,
  businessModules,
  users,
  userSessions,
  roles,
  staffMemberships,
  staffInvites,
  telegramConnections,
  telegramSources,
  telegramImportJobs,
  telegramMessages,
  processedMessages,
  extractionResults,
  products,
  productVariants,
  productImages,
  reviewItems,
  inventoryBalances,
  inventoryTransactions,
  customers,
  customerConsents,
  orders,
  orderItems,
  paymentRecords,
  notifications,
  plans,
  planEntitlements,
  subscriptions,
  usageRecords,
  auditLogs,
  jobQueue,
};
