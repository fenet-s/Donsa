export type MessageClassification =
  | "new_product"
  | "product_update"
  | "price_update"
  | "stock_announcement"
  | "potential_order"
  | "customer_inquiry"
  | "promotion"
  | "general_announcement"
  | "irrelevant";

export type ReviewReason =
  | "unclear_quantity"
  | "possible_duplicate"
  | "sold_out_signal"
  | "ambiguous_price_change"
  | "potential_order"
  | "incomplete_product"
  | "multiple_products"
  | "image_only_post";

export interface NormalizedTelegramMessage {
  businessId: string;
  sourceId: string;
  chatId: string;
  messageId: string;
  text: string;
  senderName?: string;
  hasMedia: boolean;
  mediaHashes?: string[];
  isEdited?: boolean;
  isForwarded?: boolean;
  forwardedFromChatId?: string;
  forwardedFromMessageId?: string;
  sourceType: "channel" | "group" | "private_forward" | "json_export";
}

export interface ExtractedVariantHint {
  size?: string;
  color?: string;
  rawLabel: string;
}

export interface ExtractedProductCandidate {
  title: string | null;
  description: string | null;
  priceEtb: number | null;
  currency: "ETB" | null;
  explicitQuantity: number | null;
  availabilitySignal: "available" | "sold_out" | "low_stock" | null;
  variants: ExtractedVariantHint[];
}

export interface ExtractionOutput {
  provider: string;
  classification: MessageClassification;
  confidence: number; // 0..1
  requiresReview: boolean;
  reviewReasons: ReviewReason[];
  products: ExtractedProductCandidate[];
  orderHint: {
    customerMention?: string;
    requestedItemsText?: string;
    quantity?: number | null;
    isInquiryOnly: boolean;
  } | null;
  detectedLanguages: Array<"en" | "am" | "om">;
}

export interface ExtractionProvider {
  readonly name: string;
  extract(message: NormalizedTelegramMessage): Promise<ExtractionOutput>;
}

export function redactPiiForExternalAi(text: string): string {
  return text
    .replace(/(?:\+?251|0)[79]\d{8}\b/g, "[PHONE]")
    .replace(/@[A-Za-z0-9_]{3,}\b/g, "[USERNAME]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]");
}

export function detectLanguages(text: string): Array<"en" | "am" | "om"> {
  const langs: Array<"en" | "am" | "om"> = [];
  if (/[\u1200-\u137F]/.test(text)) langs.push("am");
  if (/\b(qarshii|gatii|jira|jiram|dhumeera|ajaja|meeqa|bifa|hammi)\b/i.test(text)) langs.push("om");
  if (/[a-zA-Z]{2,}/.test(text)) langs.push("en");
  return langs.length > 0 ? langs : ["en"];
}

const SOLD_OUT_RE = /\b(sold\s*out|out\s*of\s*stock|finished|dhumeera|dhumee)\b|አልቋል|ተሸጧል|ጨርሷል/i;
const AVAILABLE_RE = /\b(available|in\s*stock|new\s*arrival|arrived|jira|jiram)\b|አለ|ገብቷል|ይገኛል/i;
const LOW_STOCK_RE = /\b(few\s*left|limited\s*stock|last\s*piece|xiqqaa)\b|ጥቂት\s*ቀርቷል/i;
const INQUIRY_RE = /\b(how\s*much|is\s*it\s*available|price\s*please|meeqa|jiraa)\b|\?|ስንት\s*ነው|ዋጋ\s*ስንት|አለ\s*ወይ/i;
const ORDER_INTENT_RE = /\b(i\s*want|order|deliver|send\s*me|book\s*for\s*me|ajaja|nan\s*barbaada)\b|እፈልጋለሁ|ላኩልኝ|ይዘዝልኝ|አድርሱልኝ/i;
const PROMO_RE = /\b(discount|sale|offer|promo|off)\b|ቅናሽ/i;

function extractPricesEtb(text: string): number[] {
  const prices: number[] = [];
  // Matches: 1,500 ETB, 1500 birr, 1500 br, ETB 1500, 1500 ብር, 1.5k birr
  const patterns = [
    /(?:etb|birr|br|ብር|qarshii)\s*[:.]?\s*([\d,]+(?:\.\d+)?)\s*(k)?/gi,
    /([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:etb|birr|br|ብር|qarshii)\b/gi,
  ];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const raw = match[1].replace(/,/g, "");
      const num = Number.parseFloat(raw);
      if (Number.isFinite(num) && num > 0 && num < 10_000_000) {
        const scaled = match[2]?.toLowerCase() === "k" ? num * 1000 : num;
        prices.push(Math.round(scaled * 100) / 100);
      }
    }
  }
  return [...new Set(prices)];
}

function extractExplicitQuantity(text: string): number | null {
  const match = text.match(
    /(?:only\s+)?(\d{1,4})\s*(?:pcs?|pieces?|items?|pairs?|units?|left|available|ፍሬ|ቁጥር|kappaa)\b/i
  );
  if (!match) return null;
  const qty = Number.parseInt(match[1], 10);
  return Number.isFinite(qty) && qty >= 0 ? qty : null;
}

function extractVariantHints(text: string): ExtractedVariantHint[] {
  const hints: ExtractedVariantHint[] = [];
  const sizeMatch = text.match(/\bsize[s]?\s*[:\-]?\s*([A-Z0-9,\s/\-]{1,28})/i);
  if (sizeMatch) {
    const tokens = sizeMatch[1]
      .split(/[,/\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^(XS|S|M|L|XL|XXL|2XL|3XL|\d{2})$/i.test(s));
    for (const token of tokens) {
      hints.push({ size: token.toUpperCase(), rawLabel: `Size ${token.toUpperCase()}` });
    }
  }
  const colorMatch = text.match(/\bcolor[s]?\s*[:\-]?\s*([A-Za-z,\s/]{2,32})/i);
  if (colorMatch) {
    const colors = colorMatch[1]
      .split(/[,/]+/)
      .map((c) => c.trim())
      .filter((c) => c.length >= 3 && c.length <= 15);
    for (const c of colors) {
      hints.push({ color: c, rawLabel: c });
    }
  }
  return hints;
}

function deriveTitle(lines: string[]): string | null {
  for (const line of lines) {
    const cleaned = line
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
      .replace(/^[•\-*#\s]+/, "")
      .trim();
    if (
      cleaned.length >= 3 &&
      cleaned.length <= 90 &&
      !INQUIRY_RE.test(cleaned) &&
      !/^(\+?251|0)[79]\d{8}$/.test(cleaned) &&
      !/^(etb|birr|ብር|price|ዋጋ)\b/i.test(cleaned)
    ) {
      return cleaned;
    }
  }
  return null;
}

export class DeterministicExtractionProvider implements ExtractionProvider {
  readonly name = "deterministic-multilingual-v1";

  async extract(message: NormalizedTelegramMessage): Promise<ExtractionOutput> {
    const raw = message.text.trim();
    const detectedLanguages = detectLanguages(raw);

    if (!raw && message.hasMedia) {
      return {
        provider: this.name,
        classification: "new_product",
        confidence: 0.4,
        requiresReview: true,
        reviewReasons: ["image_only_post", "incomplete_product"],
        products: [
          {
            title: null,
            description: null,
            priceEtb: null,
            currency: null,
            explicitQuantity: null,
            availabilitySignal: null,
            variants: [],
          },
        ],
        orderHint: null,
        detectedLanguages,
      };
    }

    if (!raw) {
      return {
        provider: this.name,
        classification: "irrelevant",
        confidence: 0.95,
        requiresReview: false,
        reviewReasons: [],
        products: [],
        orderHint: null,
        detectedLanguages,
      };
    }

    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const prices = extractPricesEtb(raw);
    const explicitQuantity = extractExplicitQuantity(raw);
    const variants = extractVariantHints(raw);
    const isSoldOut = SOLD_OUT_RE.test(raw);
    const isAvailable = AVAILABLE_RE.test(raw);
    const isLowStock = LOW_STOCK_RE.test(raw);
    const isInquiry = INQUIRY_RE.test(raw);
    const hasOrderIntent = ORDER_INTENT_RE.test(raw);

    // Group/direct conversation inquiries vs actual potential orders
    if (message.sourceType === "group" && isInquiry && !hasOrderIntent && prices.length === 0) {
      return {
        provider: this.name,
        classification: "customer_inquiry",
        confidence: 0.85,
        requiresReview: false,
        reviewReasons: [],
        products: [],
        orderHint: { isInquiryOnly: true, requestedItemsText: raw },
        detectedLanguages,
      };
    }

    if (hasOrderIntent && (message.sourceType === "group" || message.sourceType === "private_forward")) {
      const qtyMatch = raw.match(/\b(\d{1,3})\b/);
      return {
        provider: this.name,
        classification: "potential_order",
        confidence: 0.72,
        requiresReview: true,
        reviewReasons: ["potential_order"],
        products: [],
        orderHint: {
          customerMention: message.senderName,
          requestedItemsText: raw,
          quantity: qtyMatch ? Number.parseInt(qtyMatch[1], 10) : null,
          isInquiryOnly: false,
        },
        detectedLanguages,
      };
    }

    // Multiple products posted in one message (multiple numbered lines with prices)
    const productLines = lines.filter((l) => extractPricesEtb(l).length === 1);
    if (productLines.length >= 2) {
      const candidates: ExtractedProductCandidate[] = productLines.map((line) => {
        const linePrices = extractPricesEtb(line);
        const title = line
          .replace(/(?:etb|birr|br|ብር|qarshii)\s*[:.]?\s*[\d,]+(?:\.\d+)?k?/gi, "")
          .replace(/[\d,]+(?:\.\d+)?k?\s*(?:etb|birr|br|ብር|qarshii)/gi, "")
          .replace(/^[•\-*\d.)\s]+/, "")
          .trim();
        return {
          title: title || null,
          description: line,
          priceEtb: linePrices[0] ?? null,
          currency: linePrices[0] ? "ETB" : null,
          explicitQuantity: extractExplicitQuantity(line),
          availabilitySignal: SOLD_OUT_RE.test(line)
            ? "sold_out"
            : AVAILABLE_RE.test(line)
            ? "available"
            : null,
          variants: extractVariantHints(line),
        };
      });

      return {
        provider: this.name,
        classification: "new_product",
        confidence: 0.75,
        requiresReview: true,
        reviewReasons: ["multiple_products", "unclear_quantity"],
        products: candidates,
        orderHint: null,
        detectedLanguages,
      };
    }

    const reviewReasons: ReviewReason[] = [];
    const availabilitySignal = isSoldOut
      ? "sold_out"
      : isLowStock
      ? "low_stock"
      : isAvailable
      ? "available"
      : null;

    if (isSoldOut) reviewReasons.push("sold_out_signal");
    if (prices.length > 1) reviewReasons.push("ambiguous_price_change");
    if (explicitQuantity === null && !isSoldOut) reviewReasons.push("unclear_quantity");

    const title = deriveTitle(lines);
    if (!title || prices.length === 0) {
      if (!isSoldOut && (prices.length > 0 || message.hasMedia || isAvailable)) {
        reviewReasons.push("incomplete_product");
      }
    }

    let classification: MessageClassification = "general_announcement";
    if (isSoldOut && !title && prices.length === 0) {
      classification = "stock_announcement";
    } else if (title && prices.length > 0) {
      classification = message.isEdited ? "product_update" : "new_product";
    } else if (prices.length > 0 && !title) {
      classification = "price_update";
    } else if (isSoldOut || explicitQuantity !== null || isAvailable) {
      classification = "stock_announcement";
    } else if (PROMO_RE.test(raw)) {
      classification = "promotion";
    }

    const confidence =
      classification === "new_product" && title && prices.length === 1
        ? explicitQuantity !== null
          ? 0.92
          : 0.82
        : classification === "stock_announcement"
        ? 0.74
        : 0.55;

    const products: ExtractedProductCandidate[] =
      classification === "new_product" ||
      classification === "product_update" ||
      classification === "price_update" ||
      classification === "stock_announcement"
        ? [
            {
              title,
              description: raw,
              priceEtb: prices.length === 1 ? prices[0] : null,
              currency: prices.length === 1 ? "ETB" : null,
              explicitQuantity,
              availabilitySignal,
              variants,
            },
          ]
        : [];

    // Per PRD §3.1/4.3: Stock-changing or uncertain signals require owner review
    const requiresReview =
      reviewReasons.length > 0 ||
      classification === "new_product" ||
      classification === "product_update" ||
      classification === "price_update" ||
      classification === "stock_announcement";

    return {
      provider: this.name,
      classification,
      confidence,
      requiresReview,
      reviewReasons: [...new Set(reviewReasons)],
      products,
      orderHint: null,
      detectedLanguages,
    };
  }
}
