import path from "node:path";

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  databaseUrl: string;
  storageDir: string;
  appUrl: string;
  encryptionMasterKey: string;
  sessionSecret: string;
  telegramBotToken: string;
  telegramWebhookSecret: string;
  telegramBotUsername: string;
  extractionAiProvider: string;
  extractionAiApiKey: string;
  extractionAiModel: string;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const cwd = process.cwd();
  return {
    port: Number(process.env.PORT ?? 3001),
    host: process.env.HOST ?? "0.0.0.0",
    nodeEnv: process.env.NODE_ENV ?? "development",
    databaseUrl: process.env.DATABASE_URL ?? path.resolve(cwd, "data/donsa.db"),
    storageDir: process.env.STORAGE_DIR ?? path.resolve(cwd, "uploads"),
    appUrl: process.env.APP_URL ?? "http://localhost:5173",
    encryptionMasterKey:
      process.env.ENCRYPTION_MASTER_KEY ??
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    sessionSecret:
      process.env.JWT_SESSION_SECRET ?? "donsa-dev-session-secret-change-me-32-chars",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
    telegramWebhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? "donsa-dev-webhook-secret",
    telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME ?? "DonsaAppBot",
    extractionAiProvider: process.env.EXTRACTION_AI_PROVIDER ?? "none",
    extractionAiApiKey: process.env.EXTRACTION_AI_API_KEY ?? "",
    extractionAiModel: process.env.EXTRACTION_AI_MODEL ?? "",
    ...overrides,
  };
}
