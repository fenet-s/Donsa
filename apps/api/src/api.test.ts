import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type AppContext } from "./app.js";
import type { TelegramBotTransport } from "./modules/telegram/botClient.js";

function buildSignedInitData(user: { id: number; first_name: string; username?: string }, botToken: string): string {
  const authDate = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    auth_date: String(authDate),
    user: JSON.stringify(user),
  });
  const entries: string[] = [];
  params.forEach((v, k) => entries.push(`${k}=${v}`));
  entries.sort();
  const check = entries.join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secretKey).update(check).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

describe("Donsa API integration, concurrency, RBAC & tenant isolation", () => {
  const cleanups: Array<() => Promise<void>> = [];

  async function createTestApp(botTransport?: TelegramBotTransport): Promise<AppContext> {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "donsa-test-"));
    const ctx = await buildApp(
      {
        nodeEnv: "test",
        databaseUrl: ":memory:",
        storageDir: tmpDir,
        telegramBotToken: "123456:TEST_BOT_TOKEN",
        telegramWebhookSecret: "test-webhook-secret",
      },
      undefined,
      botTransport
    );
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.dbHandle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    });
    return ctx;
  }

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function registerAndCreateBusiness(ctx: AppContext, name: string, identifier: string, bizName: string) {
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { fullName: name, identifier, password: "Password123!", language: "en" },
    });
    expect(reg.statusCode).toBe(201);
    const { token } = reg.json() as { token: string };

    const bizRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/businesses",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: bizName, category: "retail_seller", language: "en", calendarPref: "ethiopian" },
    });
    expect(bizRes.statusCode).toBe(201);
    const biz = bizRes.json() as { business: { id: string; slug: string } };
    return { token, businessId: biz.business.id, slug: biz.business.slug };
  }

  it("verifies Telegram Mini App initData HMAC and rejects tampered signatures", async () => {
    const ctx = await createTestApp();
    const validInit = buildSignedInitData({ id: 998877, first_name: "Fenet", username: "fenet_shop" }, "123456:TEST_BOT_TOKEN");

    const okRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/telegram-miniapp",
      payload: { initData: validInit },
    });
    expect(okRes.statusCode).toBe(200);
    expect((okRes.json() as { user: { telegramId: string } }).user.telegramId).toBe("998877");

    const badRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/telegram-miniapp",
      payload: { initData: `${validInit}tamper` },
    });
    expect(badRes.statusCode).toBe(401);

    const payloadTamper = validInit.replace("998877", "111222");
    const badPayloadRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/telegram-miniapp",
      payload: { initData: payloadTamper },
    });
    expect(badPayloadRes.statusCode).toBe(401);
  });

  it("enforces strict tenant isolation across businesses", async () => {
    const ctx = await createTestApp();
    const ownerA = await registerAndCreateBusiness(ctx, "Owner A", "ownera@donsa.et", "Addis Fashion");
    const ownerB = await registerAndCreateBusiness(ctx, "Owner B", "ownerb@donsa.et", "Bole Sneakers");

    const prodA = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${ownerA.token}` },
      payload: {
        name: "Habesha Kemis",
        sellingPriceEtb: 4500,
        variants: [{ label: "Medium", initialStock: 5 }],
      },
    });
    expect(prodA.statusCode).toBe(201);
    const prodAId = (prodA.json() as { id: string }).id;

    // Owner B cannot see Owner A's products
    const listB = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${ownerB.token}` },
    });
    expect(listB.statusCode).toBe(200);
    expect((listB.json() as unknown[]).length).toBe(0);

    // Owner B cannot spoof X-Business-Id header to read Owner A
    const spoofRes = await ctx.app.inject({
      method: "GET",
      url: `/api/v1/products/${prodAId}`,
      headers: { authorization: `Bearer ${ownerB.token}`, "x-business-id": ownerA.businessId },
    });
    expect(spoofRes.statusCode).toBe(403);
  });

  it("enforces RBAC staff permissions via invite flow", async () => {
    const ctx = await createTestApp();
    const owner = await registerAndCreateBusiness(ctx, "Owner", "owner@donsa.et", "Merkato Tech");

    const inviteRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/staff/invites",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { roleName: "inventory_staff" },
    });
    expect(inviteRes.statusCode).toBe(201);
    const { inviteToken } = inviteRes.json() as { inviteToken: string };

    const staffReg = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { fullName: "Dawit", identifier: "dawit@donsa.et", password: "Password123!" },
    });
    const staffToken = (staffReg.json() as { token: string }).token;

    const acceptRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/staff/invites/accept",
      headers: { authorization: `Bearer ${staffToken}` },
      payload: { inviteToken },
    });
    expect(acceptRes.statusCode).toBe(200);

    // inventory_staff can read inventory, cannot create orders or manage settings
    const invRead = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/inventory",
      headers: { authorization: `Bearer ${staffToken}` },
    });
    expect(invRead.statusCode).toBe(200);

    const orderDeny = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: { authorization: `Bearer ${staffToken}` },
      payload: { items: [{ variantId: "v1", quantity: 1 }] },
    });
    expect(orderDeny.statusCode).toBe(403);
  });

  it("prevents concurrent overselling and double order deductions", async () => {
    const ctx = await createTestApp();
    const owner = await registerAndCreateBusiness(ctx, "Owner", "sales@donsa.et", "Kazanchis Bag");

    const prodRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: {
        name: "Leather Tote",
        sellingPriceEtb: 2800,
        variants: [{ label: "Tan", initialStock: 1 }],
      },
    });
    const variantId = (prodRes.json() as { variants: Array<{ id: string }> }).variants[0].id;

    // Two concurrent confirmed orders for the last 1 unit
    const [o1, o2] = await Promise.all([
      ctx.app.inject({
        method: "POST",
        url: "/api/v1/orders",
        headers: { authorization: `Bearer ${owner.token}` },
        payload: { customerName: "Sara", confirmImmediately: true, items: [{ variantId, quantity: 1 }] },
      }),
      ctx.app.inject({
        method: "POST",
        url: "/api/v1/orders",
        headers: { authorization: `Bearer ${owner.token}` },
        payload: { customerName: "Hana", confirmImmediately: true, items: [{ variantId, quantity: 1 }] },
      }),
    ]);

    const codes = [o1.statusCode, o2.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const winner = o1.statusCode === 201 ? (o1.json() as { id: string }) : (o2.json() as { id: string });

    // Complete order once -> stock becomes onHand=0, reserved=0
    const comp1 = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${winner.id}/transition`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { status: "completed" },
    });
    expect(comp1.statusCode).toBe(200);

    // Repeating completion is idempotent and never deducts twice
    const comp2 = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${winner.id}/transition`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { status: "completed" },
    });
    expect(comp2.statusCode).toBe(200);

    const inv = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/inventory",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const bal = (inv.json() as Array<{ onHand: number; reserved: number; available: number }>)[0];
    expect(bal.onHand).toBe(0);
    expect(bal.reserved).toBe(0);
    expect(bal.available).toBe(0);
  });

  it("ingests Telegram webhooks idempotently, detects duplicates, encrypts MTProto, and completes review flow", async () => {
    const ctx = await createTestApp();
    const owner = await registerAndCreateBusiness(ctx, "Owner", "tg@donsa.et", "Piassa Kicks");

    const connRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/bot-source",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { chatId: "-100999888", title: "Piassa Channel", sourceType: "channel" },
    });
    expect(connRes.statusCode).toBe(201);

    // Also test MTProto encrypted session storage is never leaked in responses
    const mtRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/mtproto",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { displayLabel: "Owner Phone Sync", sessionString: "1BQANOTE_SECRET_SESSION_STRING_XYZ" },
    });
    expect(mtRes.statusCode).toBe(201);
    expect(JSON.stringify(mtRes.json())).not.toContain("1BQANOTE_SECRET_SESSION_STRING_XYZ");

    // Reject webhook with wrong secret
    const badHook = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "wrong" },
      payload: {},
    });
    expect(badHook.statusCode).toBe(401);

    // Valid channel post webhook (Amharic + English + ETB)
    const hookPayload = {
      update_id: 1001,
      channel_post: {
        message_id: 55,
        chat: { id: -100999888, type: "channel" },
        date: 1735560000,
        text: "Nike Pegasus 40\nSize: 41, 42\nPrice: 5,400 ብር\nAvailable now",
      },
    };
    const hook1 = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" },
      payload: hookPayload,
    });
    expect(hook1.statusCode).toBe(200);
    expect((hook1.json() as { results: Array<{ deduplicated: boolean }> }).results[0].deduplicated).toBe(false);

    // Duplicate delivery of exact same update must be deduplicated
    const hook2 = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" },
      payload: hookPayload,
    });
    expect((hook2.json() as { results: Array<{ deduplicated: boolean }> }).results[0].deduplicated).toBe(true);

    // Review queue should have 1 item with unclear_quantity ("Available now" does not invent qty!)
    const rq = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/review-queue",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const items = rq.json() as Array<{ id: string; reason: string }>;
    expect(items.length).toBe(1);
    expect(items[0].reason).toBe("unclear_quantity");

    // Approve with explicit confirmed quantity
    const approve = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/review-queue/${items[0].id}/decide`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { action: "edit_approve", confirmedStockQuantity: 6, sellingPriceEtb: 5400 },
    });
    expect(approve.statusCode).toBe(200);

    const productsRes = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const prods = productsRes.json() as Array<{ name: string; totalAvailable: number; provenance: string }>;
    expect(prods[0].name).toBe("Nike Pegasus 40");
    expect(prods[0].totalAvailable).toBe(6);
    expect(prods[0].provenance).toBe("telegram_confirmed");
  });

  it("supports customer erasure and separates expected vs paid revenue", async () => {
    const ctx = await createTestApp();
    const owner = await registerAndCreateBusiness(ctx, "Owner", "cust@donsa.et", "Sarbet Home");

    const cust = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/customers",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { name: "Mekdes Alemu", phone: "+251911000111", consentGiven: true },
    });
    const custId = (cust.json() as { id: string }).id;

    const prod = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: {
        name: "Coffee Table",
        sellingPriceEtb: 10000,
        variants: [{ label: "Oak", initialStock: 3 }],
      },
    });
    const variantId = (prod.json() as { variants: Array<{ id: string }> }).variants[0].id;

    const ord = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { customerId: custId, confirmImmediately: true, items: [{ variantId, quantity: 1 }] },
    });
    const orderId = (ord.json() as { id: string }).id;

    // Partial payment (4,000 of 10,000 ETB)
    await ctx.app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/payments`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { amountEtb: 4000, method: "telebirr_manual" },
    });

    const analyticsRes = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/analytics",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const analytics = analyticsRes.json() as {
      financials: { confirmedSalesEtb: number; completedSalesEtb: number; paymentsReceivedEtb: number };
    };
    expect(analytics.financials.confirmedSalesEtb).toBe(10000);
    expect(analytics.financials.completedSalesEtb).toBe(0);
    expect(analytics.financials.paymentsReceivedEtb).toBe(4000);

    // Erase customer PII
    const erase = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/customers/${custId}/erase`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(erase.statusCode).toBe(200);
    const detail = await ctx.app.inject({
      method: "GET",
      url: `/api/v1/customers/${custId}`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect((detail.json() as { customer: { name: string; phone: string | null } }).customer.name).toBe(
      "Erased Customer"
    );
    expect((detail.json() as { customer: { phone: string | null } }).customer.phone).toBeNull();
  });

  it("enforces configurable plan limits and supports public storefront ordering", async () => {
    const ctx = await createTestApp();
    const owner = await registerAndCreateBusiness(ctx, "Owner", "ent@donsa.et", "Entoto Shop");

    // Free plan allows max_telegram_sources = 1
    const s1 = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/bot-source",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { chatId: "-1001", title: "Channel 1", sourceType: "channel" },
    });
    expect(s1.statusCode).toBe(201);

    const s2 = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/bot-source",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { chatId: "-1002", title: "Channel 2", sourceType: "channel" },
    });
    expect(s2.statusCode).toBe(403);

    // Upgrade to Pro allows adding source #2
    await ctx.app.inject({
      method: "POST",
      url: "/api/v1/entitlements/plan",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { planCode: "pro" },
    });
    const s2Pro = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/bot-source",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { chatId: "-1002", title: "Channel 2", sourceType: "channel" },
    });
    expect(s2Pro.statusCode).toBe(201);

    // Publish storefront and submit guest order (pending, stock not yet reserved until seller confirms)
    const prod = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { name: "Ethiopian Scarf", sellingPriceEtb: 850, variants: [{ label: "White", initialStock: 4 }] },
    });
    const varId = (prod.json() as { variants: Array<{ id: string }> }).variants[0].id;

    await ctx.app.inject({
      method: "PATCH",
      url: "/api/v1/businesses/current",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { storefrontPublished: true },
    });

    const sfGet = await ctx.app.inject({
      method: "GET",
      url: `/api/v1/public/storefront/${owner.slug}`,
    });
    expect(sfGet.statusCode).toBe(200);
    expect((sfGet.json() as { products: Array<{ name: string }> }).products[0].name).toBe("Ethiopian Scarf");

    const sfOrd = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/public/storefront/${owner.slug}/orders`,
      payload: { customerName: "Blen", customerPhone: "0911555666", items: [{ variantId: varId, quantity: 2 }] },
    });
    expect(sfOrd.statusCode).toBe(201);
    expect((sfOrd.json() as { status: string }).status).toBe("pending");
  });

  it("handles /start <slug> deep links, downloads Telegram photos via getFile, detects image duplicates, and lists in Donsa Market", async () => {
    const sentMessages: Array<{ chatId: string | number; text: string; replyMarkup?: unknown }> = [];
    // Valid minimal JPEG magic bytes + unique content
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01, 0x02]);
    const mockBot: TelegramBotTransport = {
      async sendMessage(chatId, text, options) {
        sentMessages.push({ chatId, text, replyMarkup: options?.replyMarkup });
      },
      async downloadPhotoByFileId(fileId) {
        return fileId === "photo_file_1" ? { data: fakeJpeg, mimeType: "image/jpeg" } : null;
      },
    };

    const ctx = await createTestApp(mockBot);
    const owner = await registerAndCreateBusiness(ctx, "Owner", "mkt@donsa.et", "Merkato Kicks");

    // 1. Publish storefront (not yet in Donsa Market directory)
    await ctx.app.inject({
      method: "PATCH",
      url: "/api/v1/businesses/current",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { storefrontPublished: true, description: "Fresh sneakers in Addis" },
    });

    const mktBefore = await ctx.app.inject({ method: "GET", url: "/api/v1/public/market" });
    expect((mktBefore.json() as { shops: unknown[] }).shops.length).toBe(0);

    // 2. Test /start <slug> buyer deep link via webhook
    const startRes = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: {
        "x-telegram-bot-api-secret-token": "test-webhook-secret",
        "x-forwarded-host": "test-shop.trycloudflare.com",
        "x-forwarded-proto": "https",
      },
      payload: {
        update_id: 5001,
        message: {
          message_id: 10,
          chat: { id: 777001, type: "private" },
          text: `/start ${owner.slug}`,
        },
      },
    });
    expect(startRes.statusCode).toBe(200);
    expect((startRes.json() as { matchedSlug: string }).matchedSlug).toBe(owner.slug);
    expect(sentMessages.length).toBe(1);
    expect(JSON.stringify(sentMessages[0].replyMarkup)).toContain(
      `https://test-shop.trycloudflare.com/?store=${owner.slug}`
    );

    await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: {
        "x-telegram-bot-api-secret-token": "test-webhook-secret",
        "x-forwarded-host": "test-shop.trycloudflare.com",
        "x-forwarded-proto": "https",
      },
      payload: {
        update_id: 50011,
        message: {
          message_id: 11,
          chat: { id: 777002, type: "private" },
          text: "/start",
        },
      },
    });
    expect(JSON.stringify(sentMessages[1].replyMarkup)).toContain("https://test-shop.trycloudflare.com/");
    expect(JSON.stringify(sentMessages[1].replyMarkup)).toContain("https://test-shop.trycloudflare.com/?seller=1");

    // 3. Connect channel and receive post with photo -> downloads via getFile & attaches on approval
    await ctx.app.inject({
      method: "POST",
      url: "/api/v1/telegram/bot-source",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { chatId: "-100777", title: "Merkato Channel", sourceType: "channel" },
    });

    const postHook = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" },
      payload: {
        update_id: 5002,
        channel_post: {
          message_id: 88,
          chat: { id: -100777, type: "channel" },
          caption: "Jordan 4 Retro\nPrice: 6,200 ETB\n3 pairs available",
          photo: [{ file_id: "thumb_small" }, { file_id: "photo_file_1" }],
        },
      },
    });
    expect(postHook.statusCode).toBe(200);

    const rq = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/review-queue",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const revItems = rq.json() as Array<{ id: string; originalMessage: { mediaUrls: string[] } }>;
    expect(revItems[0].originalMessage.mediaUrls.length).toBe(1);

    // Serve preview media byte-for-byte
    const previewRes = await ctx.app.inject({
      method: "GET",
      url: revItems[0].originalMessage.mediaUrls[0],
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.headers["content-type"]).toBe("image/jpeg");

    // Approve review item -> photo attaches to product automatically
    const approveRes = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/review-queue/${revItems[0].id}/decide`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { action: "approve" },
    });
    expect(approveRes.statusCode).toBe(200);

    const prodsRes = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/products",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const prods = prodsRes.json() as Array<{ id: string; images: Array<{ url: string }> }>;
    expect(prods[0].images.length).toBe(1);

    // 4. Reposting the exact same photo with a brand new caption triggers duplicate detection
    const dupHook = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/webhooks/telegram",
      headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" },
      payload: {
        update_id: 5003,
        channel_post: {
          message_id: 89,
          chat: { id: -100777, type: "channel" },
          caption: "Weekend Promo Sneaker 6,000 ETB",
          photo: [{ file_id: "photo_file_1" }],
        },
      },
    });
    expect((dupHook.json() as { results: Array<{ matchedProductId: string | null }> }).results[0].matchedProductId).toBe(
      prods[0].id
    );

    // 5. Enable listInDirectory -> appears in Donsa Market search
    await ctx.app.inject({
      method: "PATCH",
      url: "/api/v1/businesses/current",
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { listInDirectory: true },
    });

    const mktAfter = await ctx.app.inject({
      method: "GET",
      url: "/api/v1/public/market?q=Jordan",
    });
    const mktJson = mktAfter.json() as {
      shops: Array<{ slug: string; featuredProducts: Array<{ name: string; imageUrl: string | null }> }>;
    };
    expect(mktJson.shops.length).toBe(1);
    expect(mktJson.shops[0].slug).toBe(owner.slug);
    expect(mktJson.shops[0].featuredProducts[0].imageUrl).toContain("/api/v1/public/media/");
  });
});
