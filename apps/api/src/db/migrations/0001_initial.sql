CREATE TABLE IF NOT EXISTS _schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'retail_seller',
  primary_lang TEXT NOT NULL DEFAULT 'en',
  currency TEXT NOT NULL DEFAULT 'ETB',
  calendar_pref TEXT NOT NULL DEFAULT 'ethiopian',
  timezone TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
  description TEXT,
  phone TEXT,
  telegram_handle TEXT,
  onboarding_step INTEGER NOT NULL DEFAULT 1,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  storefront_published INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS businesses_slug_uq ON businesses(slug);

CREATE TABLE IF NOT EXISTS business_settings (
  business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  confidence_threshold REAL NOT NULL DEFAULT 0.85,
  auto_approve_catalog_drafts INTEGER NOT NULL DEFAULT 0,
  auto_propose_explicit_qty INTEGER NOT NULL DEFAULT 1,
  low_stock_default_threshold INTEGER NOT NULL DEFAULT 3,
  require_order_confirmation INTEGER NOT NULL DEFAULT 1,
  telegram_alerts_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_modules (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS business_modules_biz_key_uq ON business_modules(business_id, module_key);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  telegram_id TEXT,
  telegram_username TEXT,
  password_hash TEXT,
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  calendar_pref TEXT NOT NULL DEFAULT 'ethiopian',
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_uq ON users(phone);
CREATE UNIQUE INDEX IF NOT EXISTS users_tg_uq ON users(telegram_id);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  active_business_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS user_sessions_token_uq ON user_sessions(token_hash);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  is_system INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS roles_biz_name_uq ON roles(business_id, name);

CREATE TABLE IF NOT EXISTS staff_memberships (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT REFERENCES roles(id),
  role_name TEXT NOT NULL,
  custom_permissions_json TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  invited_by_user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_biz_user_uq ON staff_memberships(business_id, user_id);

CREATE TABLE IF NOT EXISTS staff_invites (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  role_name TEXT NOT NULL,
  target_identifier TEXT,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_invites_token_uq ON staff_invites(token_hash);

CREATE TABLE IF NOT EXISTS telegram_connections (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  connection_type TEXT NOT NULL,
  display_label TEXT NOT NULL,
  encrypted_session TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  last_error TEXT,
  last_sync_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_conn_biz_idx ON telegram_connections(business_id);

CREATE TABLE IF NOT EXISTS telegram_sources (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES telegram_connections(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  title TEXT NOT NULL,
  username TEXT,
  source_type TEXT NOT NULL,
  auto_monitor INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_message_id TEXT,
  last_sync_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS tg_sources_biz_chat_uq ON telegram_sources(business_id, chat_id);

CREATE TABLE IF NOT EXISTS telegram_import_jobs (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  total_estimated INTEGER NOT NULL DEFAULT 0,
  processed_count INTEGER NOT NULL DEFAULT 0,
  created_reviews_count INTEGER NOT NULL DEFAULT 0,
  skipped_duplicate_count INTEGER NOT NULL DEFAULT 0,
  cursor_json TEXT,
  error_message TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tg_import_jobs_biz_idx ON telegram_import_jobs(business_id, created_at);

CREATE TABLE IF NOT EXISTS telegram_messages (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  raw_text TEXT NOT NULL DEFAULT '',
  media_meta_json TEXT NOT NULL DEFAULT '[]',
  media_hashes_json TEXT NOT NULL DEFAULT '[]',
  sender_name TEXT,
  is_edited INTEGER NOT NULL DEFAULT 0,
  is_forwarded INTEGER NOT NULL DEFAULT 0,
  forwarded_from_chat_id TEXT,
  forwarded_from_message_id TEXT,
  telegram_date_utc TEXT NOT NULL,
  ingested_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS tg_msg_biz_chat_msg_uq ON telegram_messages(business_id, chat_id, message_id);

CREATE TABLE IF NOT EXISTS processed_messages (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  classification TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS proc_msg_biz_chat_msg_uq ON processed_messages(business_id, chat_id, message_id);

CREATE TABLE IF NOT EXISTS extraction_results (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  telegram_message_id TEXT NOT NULL REFERENCES telegram_messages(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  classification TEXT NOT NULL,
  confidence REAL NOT NULL,
  extracted_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS extract_biz_msg_idx ON extraction_results(business_id, telegram_message_id);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  sku TEXT,
  selling_price_etb REAL NOT NULL DEFAULT 0,
  cost_price_etb REAL,
  status TEXT NOT NULL DEFAULT 'draft',
  source_id TEXT,
  source_chat_id TEXT,
  source_message_id TEXT,
  provenance TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS products_biz_status_idx ON products(business_id, status);
CREATE INDEX IF NOT EXISTS products_biz_source_msg_idx ON products(business_id, source_chat_id, source_message_id);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Default',
  size TEXT,
  color TEXT,
  model TEXT,
  material TEXT,
  sku TEXT,
  selling_price_etb REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS variants_biz_prod_idx ON product_variants(business_id, product_id);

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prod_images_biz_prod_idx ON product_images(business_id, product_id);

CREATE TABLE IF NOT EXISTS review_items (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  telegram_message_id TEXT NOT NULL REFERENCES telegram_messages(id) ON DELETE CASCADE,
  extraction_result_id TEXT NOT NULL REFERENCES extraction_results(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  item_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  confidence REAL NOT NULL,
  suggested_payload_json TEXT NOT NULL,
  matched_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  resolution_note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_biz_status_idx ON review_items(business_id, status, created_at);

CREATE TABLE IF NOT EXISTS inventory_balances (
  variant_id TEXT PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  on_hand INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inv_bal_biz_prod_idx ON inventory_balances(business_id, product_id);

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL,
  quantity_delta INTEGER NOT NULL,
  reserved_delta INTEGER NOT NULL DEFAULT 0,
  balance_after_on_hand INTEGER NOT NULL,
  balance_after_reserved INTEGER NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  actor_user_id TEXT,
  note TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inv_tx_biz_var_idx ON inventory_transactions(business_id, variant_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS inv_tx_idempotency_uq ON inventory_transactions(idempotency_key);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  telegram_id TEXT,
  telegram_username TEXT,
  phone TEXT,
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  total_orders_count INTEGER NOT NULL DEFAULT 0,
  total_spent_etb REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS customers_biz_idx ON customers(business_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS customers_biz_tg_uq ON customers(business_id, telegram_id);

CREATE TABLE IF NOT EXISTS customer_consents (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  consent_given INTEGER NOT NULL,
  notice_version TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cust_consent_idx ON customer_consents(business_id, customer_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_number TEXT NOT NULL,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'pending',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  total_etb REAL NOT NULL DEFAULT 0,
  paid_etb REAL NOT NULL DEFAULT 0,
  delivery_or_pickup_info TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source_telegram_message_id TEXT,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_biz_num_uq ON orders(business_id, order_number);
CREATE INDEX IF NOT EXISTS orders_biz_status_idx ON orders(business_id, status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  product_name_snapshot TEXT NOT NULL,
  variant_label_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_etb REAL NOT NULL,
  line_total_etb REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(business_id, order_id);

CREATE TABLE IF NOT EXISTS payment_records (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount_etb REAL NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  reference TEXT,
  recorded_by_user_id TEXT,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_biz_order_idx ON payment_records(business_id, order_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notif_biz_read_idx ON notifications(business_id, is_read, created_at);

CREATE TABLE IF NOT EXISTS plans (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  monthly_price_etb REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS plan_entitlements (
  id TEXT PRIMARY KEY,
  plan_code TEXT NOT NULL REFERENCES plans(code) ON DELETE CASCADE,
  entitlement_key TEXT NOT NULL,
  limit_value INTEGER,
  is_enabled INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_ent_uq ON plan_entitlements(plan_code, entitlement_key);

CREATE TABLE IF NOT EXISTS subscriptions (
  business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL REFERENCES plans(code),
  status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT NOT NULL,
  renews_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  metric_key TEXT NOT NULL,
  period_key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS usage_biz_metric_period_uq ON usage_records(business_id, metric_key, period_key);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_biz_created_idx ON audit_logs(business_id, created_at);

CREATE TABLE IF NOT EXISTS job_queue (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  cursor_json TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after TEXT NOT NULL,
  locked_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS job_queue_status_run_idx ON job_queue(status, run_after);
