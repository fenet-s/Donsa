import { describe, expect, it } from "vitest";
import {
  DeterministicExtractionProvider,
  formatEatDateTime,
  gregorianToEthiopian,
  hasPermission,
  redactPiiForExternalAi,
  validateDictionaryParity,
} from "./index.js";

describe("i18n dictionary parity", () => {
  it("has 100% key parity across en, am, and om", () => {
    const res = validateDictionaryParity();
    expect(res.missingByLang.en).toEqual([]);
    expect(res.missingByLang.am).toEqual([]);
    expect(res.missingByLang.om).toEqual([]);
    expect(res.valid).toBe(true);
  });
});

describe("Ethiopian & Gregorian EAT calendar", () => {
  it("converts Meskerem 1, 2019 (2026-09-11) and Pagume 6 leap day accurately", () => {
    expect(gregorianToEthiopian(2026, 9, 11)).toEqual({ year: 2019, month: 1, day: 1 });
    expect(gregorianToEthiopian(2026, 12, 30)).toEqual({ year: 2019, month: 4, day: 21 });
    // 2019 EC is a leap year (2019 % 4 === 3), so 2027-09-11 is Pagume 6, 2019
    expect(gregorianToEthiopian(2027, 9, 11)).toEqual({ year: 2019, month: 13, day: 6 });
    expect(gregorianToEthiopian(2027, 9, 12)).toEqual({ year: 2020, month: 1, day: 1 });
  });

  it("formats Ethiopian clock with explicit day-period labels (08:00 EAT = 2:00 Morning/ጠዋት/Ganama)", () => {
    const utc = "2026-12-30T05:00:00.000Z"; // 08:00 EAT
    expect(formatEatDateTime(utc, "en", "ethiopian")).toBe("Tahsas 21, 2019 · 2:00 (Morning)");
    expect(formatEatDateTime(utc, "am", "ethiopian")).toContain("2:00 (ጠዋት)");
    expect(formatEatDateTime(utc, "om", "ethiopian")).toContain("2:00 (Ganama)");
    expect(formatEatDateTime(utc, "en", "gregorian")).toBe("Dec 30, 2026 · 8:00 AM");
  });
});

describe("RBAC permissions", () => {
  it("enforces owner vs inventory/sales/viewer boundaries", () => {
    expect(hasPermission("owner", "billing:manage")).toBe(true);
    expect(hasPermission("inventory_staff", "inventory:adjust")).toBe(true);
    expect(hasPermission("inventory_staff", "orders:create")).toBe(false);
    expect(hasPermission("sales_staff", "orders:create")).toBe(true);
    expect(hasPermission("sales_staff", "inventory:adjust")).toBe(false);
    expect(hasPermission("viewer", "catalog:write")).toBe(false);
  });
});

describe("Deterministic multilingual extractor", () => {
  const extractor = new DeterministicExtractionProvider();

  it("extracts product, ETB price, variants, and flags unclear stock", async () => {
    const out = await extractor.extract({
      businessId: "b1",
      sourceId: "s1",
      chatId: "-1001",
      messageId: "101",
      text: "Air Force 1 White\nSize: 40, 41, 42\nPrice: 4,200 ETB\nAvailable in shop",
      hasMedia: true,
      sourceType: "channel",
    });

    expect(out.classification).toBe("new_product");
    expect(out.requiresReview).toBe(true);
    expect(out.reviewReasons).toContain("unclear_quantity");
    expect(out.products[0].title).toBe("Air Force 1 White");
    expect(out.products[0].priceEtb).toBe(4200);
    expect(out.products[0].explicitQuantity).toBeNull();
    expect(out.products[0].variants.map((v) => v.size)).toEqual(["40", "41", "42"]);
  });

  it("treats 'available' without number as null quantity and 'sold out' as review signal", async () => {
    const soldOut = await extractor.extract({
      businessId: "b1",
      sourceId: "s1",
      chatId: "-1001",
      messageId: "102",
      text: "አልቋል ❌",
      hasMedia: false,
      sourceType: "channel",
    });
    expect(soldOut.classification).toBe("stock_announcement");
    expect(soldOut.requiresReview).toBe(true);
    expect(soldOut.reviewReasons).toContain("sold_out_signal");
    expect(soldOut.products[0].explicitQuantity).toBeNull();
  });

  it("distinguishes casual group inquiry from potential customer order", async () => {
    const inquiry = await extractor.extract({
      businessId: "b1",
      sourceId: "s2",
      chatId: "-1002",
      messageId: "201",
      text: "ዋጋ ስንት ነው?",
      hasMedia: false,
      sourceType: "group",
    });
    expect(inquiry.classification).toBe("customer_inquiry");
    expect(inquiry.requiresReview).toBe(false);

    const order = await extractor.extract({
      businessId: "b1",
      sourceId: "s2",
      chatId: "-1002",
      messageId: "202",
      text: "I want to order 2 black hoodies please",
      senderName: "Abebe",
      hasMedia: false,
      sourceType: "group",
    });
    expect(order.classification).toBe("potential_order");
    expect(order.requiresReview).toBe(true);
    expect(order.orderHint?.quantity).toBe(2);
  });

  it("redacts phone numbers and handles before external AI", () => {
    expect(redactPiiForExternalAi("Call +251911223344 or @abebe_shop")).toBe(
      "Call [PHONE] or [USERNAME]"
    );
  });
});
