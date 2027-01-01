const SENSITIVE_KEYS = new Set([
  "password",
  "passwordHash",
  "token",
  "tokenHash",
  "session",
  "sessionString",
  "encryptedSession",
  "botToken",
  "secret",
  "authorization",
  "phone",
  "customerName",
  "rawText",
  "initData",
]);

export function sanitizeLogMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.has(k)) {
      clean[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      clean[k] = sanitizeLogMeta(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export class StructuredLogger {
  constructor(private readonly silent = process.env.NODE_ENV === "test") {}

  private write(level: "info" | "warn" | "error", message: string, meta?: Record<string, unknown>) {
    if (this.silent && level !== "error") return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      message,
      ...(meta ? { meta: sanitizeLogMeta(meta) } : {}),
    };
    if (level === "error") {
      if (!this.silent) console.error(JSON.stringify(entry));
    } else {
      console.log(JSON.stringify(entry));
    }
  }

  info(message: string, meta?: Record<string, unknown>) {
    this.write("info", message, meta);
  }
  warn(message: string, meta?: Record<string, unknown>) {
    this.write("warn", message, meta);
  }
  error(message: string, meta?: Record<string, unknown>) {
    this.write("error", message, meta);
  }
}
