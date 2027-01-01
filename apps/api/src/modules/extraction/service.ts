import {
  DeterministicExtractionProvider,
  redactPiiForExternalAi,
  type ExtractionOutput,
  type ExtractionProvider,
  type NormalizedTelegramMessage,
} from "@donsa/shared";
import type { AppConfig } from "../../core/config.js";

export class ExtractionService {
  private readonly deterministic = new DeterministicExtractionProvider();
  private externalProvider: ExtractionProvider | null = null;

  constructor(private readonly config: AppConfig) {}

  registerExternalProvider(provider: ExtractionProvider) {
    this.externalProvider = provider;
  }

  async extract(
    message: NormalizedTelegramMessage,
    allowExternalAi = false
  ): Promise<ExtractionOutput> {
    const baseResult = await this.deterministic.extract(message);

    // Use deterministic parser first; only call optional AI provider when enabled, allowed, and low confidence
    if (
      allowExternalAi &&
      this.externalProvider &&
      this.config.extractionAiProvider !== "none" &&
      baseResult.confidence < 0.75
    ) {
      const scrubbedMsg: NormalizedTelegramMessage = {
        ...message,
        text: redactPiiForExternalAi(message.text),
        senderName: undefined,
      };
      try {
        return await this.externalProvider.extract(scrubbedMsg);
      } catch {
        return baseResult;
      }
    }

    return baseResult;
  }
}
