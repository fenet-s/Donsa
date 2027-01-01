import { detectImageMimeFromMagicBytes } from "../../core/storage.js";

export interface TelegramBotTransport {
  sendMessage(
    chatId: string | number,
    text: string,
    options?: { parseMode?: "Markdown" | "HTML"; replyMarkup?: unknown }
  ): Promise<void>;
  downloadPhotoByFileId(fileId: string): Promise<{ data: Buffer; mimeType: string } | null>;
}

const MAX_TG_PHOTO_BYTES = 5 * 1024 * 1024;

export class HttpTelegramBotTransport implements TelegramBotTransport {
  constructor(private readonly botToken: string) {}

  async sendMessage(
    chatId: string | number,
    text: string,
    options?: { parseMode?: "Markdown" | "HTML"; replyMarkup?: unknown }
  ): Promise<void> {
    if (!this.botToken) return;
    await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: options?.parseMode,
        reply_markup: options?.replyMarkup,
      }),
    });
  }

  async downloadPhotoByFileId(
    fileId: string
  ): Promise<{ data: Buffer; mimeType: string } | null> {
    if (!this.botToken || !fileId) return null;

    const metaRes = await fetch(
      `https://api.telegram.org/bot${this.botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
    );
    if (!metaRes.ok) return null;

    const meta = (await metaRes.json()) as {
      ok?: boolean;
      result?: { file_path?: string; file_size?: number };
    };
    const filePath = meta.result?.file_path;
    if (!meta.ok || !filePath) return null;
    if (typeof meta.result?.file_size === "number" && meta.result.file_size > MAX_TG_PHOTO_BYTES) {
      return null;
    }

    const fileRes = await fetch(
      `https://api.telegram.org/file/bot${this.botToken}/${filePath}`
    );
    if (!fileRes.ok) return null;

    const buf = Buffer.from(await fileRes.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_TG_PHOTO_BYTES) return null;

    const mimeType = detectImageMimeFromMagicBytes(buf);
    if (!mimeType) return null;

    return { data: buf, mimeType };
  }
}
