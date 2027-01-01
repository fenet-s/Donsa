import { useEffect, useState } from "react";
import { formatEatDateTime, getDictionary, type CalendarPreference, type Language } from "@donsa/shared";
import { apiRequest } from "../lib/api";
import { Card, StatusBadge } from "../components/UiPrimitives";
import { Check, Edit3, GitMerge, Info, Link2, RefreshCw, Send, Shield, Upload, X } from "lucide-react";

interface TelegramState {
  botUsername: string;
  capabilities: { botApi: string; mtproto: string };
  connections: Array<{
    id: string;
    connectionType: string;
    displayLabel: string;
    status: string;
    lastSyncAt: string | null;
    lastError: string | null;
    sources: Array<{
      id: string;
      chatId: string;
      title: string;
      sourceType: string;
      autoMonitor: boolean;
      lastSyncAt: string | null;
    }>;
  }>;
  importJobs: Array<{
    id: string;
    mode: string;
    status: string;
    totalEstimated: number;
    processedCount: number;
    createdReviewsCount: number;
    skippedDuplicateCount: number;
    createdAt: string;
  }>;
}

const SAMPLE_ETHIOPIAN_POSTS = [
  {
    chatId: "",
    messageId: "9001",
    text: "Adidas Samba OG White/Black\nSize: 39, 40, 41, 42\nPrice: 4,800 ETB\nAvailable in Bole shop",
    hasMedia: true,
  },
  {
    chatId: "",
    messageId: "9002",
    text: "የሴቶች ቦርሳ (Leather Crossbody Bag)\nColor: Brown, Black\nዋጋ: 2,350 ብር\nOnly 4 pcs left",
    hasMedia: true,
  },
  {
    chatId: "",
    messageId: "9003",
    text: "አልቋል ❌ (AirPods Pro Copy)",
    hasMedia: false,
  },
  {
    chatId: "",
    messageId: "9004",
    text: "I want to order 2 Black hoodies Size L please, deliver to Kazanchis",
    senderName: "Dawit",
    sourceType: "group" as const,
  },
];

export function TelegramConnectionsPage({
  lang,
  calendar,
  onChanged,
}: {
  lang: Language;
  calendar: CalendarPreference;
  onChanged: () => void;
}) {
  const dict = getDictionary(lang);
  const [data, setData] = useState<TelegramState | null>(null);
  const [chatId, setChatId] = useState("-1001234567890");
  const [title, setTitle] = useState("");
  const [sourceType, setSourceType] = useState<"channel" | "group">("channel");
  const [mtLabel, setMtLabel] = useState("");
  const [mtSession, setMtSession] = useState("");
  const [selectedSourceId, setSelectedSourceId] = useState("");
  const [importJson, setImportJson] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const res = await apiRequest<TelegramState>("/telegram/connections");
    setData(res);
    const allSources = res.connections.flatMap((c) => c.sources);
    if (!selectedSourceId && allSources[0]) {
      setSelectedSourceId(allSources[0].id);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleConnectBot(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/telegram/bot-source", {
        method: "POST",
        body: JSON.stringify({ chatId, title, sourceType }),
      });
      setTitle("");
      setMsg("Bot source connected.");
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to connect source");
    }
  }

  async function handleConnectMtproto(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/telegram/mtproto", {
        method: "POST",
        body: JSON.stringify({ displayLabel: mtLabel, sessionString: mtSession }),
      });
      setMtLabel("");
      setMtSession("");
      setMsg("MTProto session encrypted and saved.");
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save MTProto session");
    }
  }

  async function handleRunImport(customMessages?: typeof SAMPLE_ETHIOPIAN_POSTS) {
    setErr(null);
    setMsg(null);
    const allSources = data?.connections.flatMap((c) => c.sources) ?? [];
    const target = allSources.find((s) => s.id === selectedSourceId) ?? allSources[0];
    if (!target) {
      setErr("Connect a Telegram channel or group first.");
      return;
    }

    try {
      const parsed = customMessages
        ? customMessages.map((m, idx) => ({
            ...m,
            chatId: target.chatId,
            messageId: `${m.messageId}_${Date.now()}_${idx}`,
          }))
        : (JSON.parse(importJson) as Array<{ chatId: string; messageId: string; text: string }>);

      const res = await apiRequest<{ importJobId: string; totalEstimated: number }>(
        `/telegram/sources/${target.id}/import`,
        {
          method: "POST",
          body: JSON.stringify({ mode: "json_export", messages: parsed }),
        }
      );
      setMsg(`Imported ${res.totalEstimated} messages into extraction pipeline (Job ${res.importJobId}).`);
      setImportJson("");
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Import failed (check JSON format)");
    }
  }

  async function handleDisconnect(id: string) {
    await apiRequest(`/telegram/connections/${id}`, { method: "DELETE" });
    await load();
    onChanged();
  }

  const allSources = data?.connections.flatMap((c) => c.sources) ?? [];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#D6A54B]/50 bg-[#FAF2DF] p-4 text-xs text-[#222A26] flex items-start gap-2.5">
        <Info className="h-4 w-4 text-[#123D32] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div><strong>Bot API:</strong> {data?.capabilities.botApi}</div>
          <div><strong>MTProto:</strong> {data?.capabilities.mtproto}</div>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-[#E6F2EA] border border-[#28785A]/30 p-3 text-xs font-semibold text-[#123D32]">{msg}</div>}
      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-800">{err}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Connect Channel or Group (Bot API)" subtitle={`Add @${data?.botUsername ?? "DonsaAppBot"} as admin, then link chat ID`}>
          <form onSubmit={handleConnectBot} className="space-y-3">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Source name (e.g. Addis Sneakers Official)"
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="-1001234567890"
                className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
              />
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as "channel" | "group")}
                className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
              >
                <option value="channel">Channel</option>
                <option value="group">Group</option>
              </select>
            </div>
            <button
              type="submit"
              className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4] hover:bg-[#28785A] inline-flex items-center gap-1.5"
            >
              <Link2 className="h-4 w-4" /> Connect Source
            </button>
          </form>
        </Card>

        <Card title="MTProto Authorized History Sync (Optional)" subtitle="Encrypted AES-256-GCM session storage; never stores Telegram passwords">
          <form onSubmit={handleConnectMtproto} className="space-y-3">
            <input
              required
              value={mtLabel}
              onChange={(e) => setMtLabel(e.target.value)}
              placeholder="Session label (e.g. Owner Primary Account)"
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              required
              type="password"
              value={mtSession}
              onChange={(e) => setMtSession(e.target.value)}
              placeholder="Paste authorized MTProto session string"
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-11 rounded-xl bg-[#28785A] px-4 text-xs font-semibold text-[#F8F8F4] hover:bg-[#123D32] inline-flex items-center gap-1.5"
            >
              <Shield className="h-4 w-4" /> Encrypt & Save Session
            </button>
          </form>
        </Card>
      </div>

      {/* Historical Import & Demo Pipeline */}
      <Card
        title="Historical Import & Pipeline Runner"
        subtitle="Import Telegram Desktop JSON messages or run sample Amharic/English/Oromo shop posts into Review Queue"
        action={
          <button
            type="button"
            onClick={() => void handleRunImport(SAMPLE_ETHIOPIAN_POSTS)}
            className="min-h-11 rounded-xl bg-[#D6A54B] px-4 text-xs font-bold text-[#111614] hover:brightness-95 inline-flex items-center gap-1.5"
          >
            <Send className="h-4 w-4" /> Test Sample Telegram Batch
          </button>
        }
      >
        <div className="space-y-3">
          {allSources.length > 0 && (
            <select
              value={selectedSourceId}
              onChange={(e) => setSelectedSourceId(e.target.value)}
              className="w-full sm:w-80 min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            >
              {allSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.chatId})
                </option>
              ))}
            </select>
          )}
          <textarea
            rows={3}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            placeholder='Paste JSON array: [{"chatId":"-100123","messageId":"1","text":"Leather Shoes 3,500 ETB"}]'
            className="w-full rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] p-3 text-xs font-mono"
          />
          <button
            type="button"
            disabled={!importJson.trim()}
            onClick={() => void handleRunImport()}
            className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4] disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Upload className="h-4 w-4" /> Import JSON Batch
          </button>
        </div>
      </Card>

      {/* Connections & Import Jobs */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Connected Sources" action={<button type="button" onClick={() => void load()} className="text-xs font-semibold text-[#28785A] inline-flex items-center gap-1"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>}>
          {!data || data.connections.length === 0 ? (
            <p className="text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="space-y-3">
              {data.connections.map((conn) => (
                <div key={conn.id} className="rounded-xl border border-[#E4E2D8] bg-[#F8F8F4] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-[#123D32]">{conn.displayLabel}</div>
                      <div className="text-xs text-[#222A26]/65">
                        {conn.lastSyncAt ? `Last sync: ${formatEatDateTime(conn.lastSyncAt, lang, calendar)}` : "Awaiting sync"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={conn.status} />
                      {conn.status !== "disconnected" && (
                        <button
                          type="button"
                          onClick={() => void handleDisconnect(conn.id)}
                          className="text-xs text-red-700 font-semibold hover:underline"
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                  </div>
                  {conn.sources.map((s) => (
                    <div key={s.id} className="rounded-lg bg-white px-3 py-2 text-xs flex items-center justify-between border border-[#E4E2D8]">
                      <span><strong>{s.title}</strong> · {s.sourceType} ({s.chatId})</span>
                      <StatusBadge status={s.autoMonitor ? "active" : "ignored"} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={dict.nav.imports}>
          {!data || data.importJobs.length === 0 ? (
            <p className="text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="divide-y divide-[#ECEAE0]">
              {data.importJobs.map((job) => (
                <div key={job.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#123D32]">{job.mode} · {job.processedCount}/{job.totalEstimated}</div>
                    <div className="text-[#222A26]/65">
                      Reviews: {job.createdReviewsCount} · Duplicates skipped: {job.skippedDuplicateCount}
                    </div>
                  </div>
                  <StatusBadge status={job.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

interface ReviewItemDto {
  id: string;
  itemType: string;
  reason: string;
  confidence: number;
  status: string;
  matchedProductId: string | null;
  suggestedPayload: {
    classification: string;
    reviewReasons: string[];
    products: Array<{
      title: string | null;
      description: string | null;
      priceEtb: number | null;
      explicitQuantity: number | null;
      availabilitySignal: string | null;
    }>;
  };
  source: { title: string; sourceType: string } | null;
  originalMessage: { rawText: string; telegramDateUtc: string; mediaUrls?: string[] } | null;
  matchedProduct: { id: string; name: string; sellingPriceEtb: number } | null;
}

export function ReviewQueuePage({
  lang,
  calendar,
  onChanged,
}: {
  lang: Language;
  calendar: CalendarPreference;
  onChanged: () => void;
}) {
  const dict = getDictionary(lang);
  const [items, setItems] = useState<ReviewItemDto[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editQty, setEditQty] = useState("0");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const [rq, prods] = await Promise.all([
      apiRequest<ReviewItemDto[]>("/review-queue?status=pending"),
      apiRequest<Array<{ id: string; name: string }>>("/products"),
    ]);
    setItems(rq);
    setProducts(prods);
  }

  useEffect(() => {
    void load();
  }, []);

  async function decide(
    id: string,
    action: "approve" | "edit_approve" | "merge" | "reject" | "ignore",
    extra?: Record<string, unknown>
  ) {
    setErr(null);
    try {
      await apiRequest(`/review-queue/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      });
      setEditingId(null);
      await load();
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not resolve review item");
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E4E2D8] bg-white p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#123D32]">{dict.review.title}</h2>
          <p className="text-xs text-[#222A26]/70">{dict.inventory.neverInventRule}</p>
        </div>
        <span className="rounded-full bg-[#FAF2DF] border border-[#D6A54B]/60 px-3 py-1 text-xs font-bold text-[#123D32]">
          {items.length} pending
        </span>
      </div>

      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{err}</div>}

      {items.length === 0 ? (
        <Card>
          <p className="text-sm text-[#222A26]/70 py-6 text-center">{dict.review.empty}</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const prod = item.suggestedPayload.products?.[0];
            const isEditing = editingId === item.id;

            return (
              <Card key={item.id}>
                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Original Message */}
                  <div className="rounded-xl bg-[#F8F8F4] border border-[#E4E2D8] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#222A26]/65">
                      <span className="font-semibold text-[#123D32]">
                        {dict.review.sourceMessage} · {item.source?.title ?? "Telegram"}
                      </span>
                      {item.originalMessage && (
                        <span>{formatEatDateTime(item.originalMessage.telegramDateUtc, lang, calendar)}</span>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-sm text-[#222A26] leading-relaxed">
                      {item.originalMessage?.rawText || "(Media only post)"}
                    </pre>
                    {item.originalMessage?.mediaUrls && item.originalMessage.mediaUrls.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {item.originalMessage.mediaUrls.map((url) => (
                          <img
                            key={url}
                            src={url}
                            alt="Telegram post media"
                            className="h-32 w-full rounded-lg object-cover border border-[#E4E2D8]"
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Extracted Info & Controls */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.itemType} />
                      <span className="rounded-full bg-[#FAF2DF] px-2.5 py-0.5 text-xs font-semibold text-[#7D5A18]">
                        {item.reason.replace(/_/g, " ")}
                      </span>
                      <span className="text-xs font-semibold text-[#28785A]">
                        {dict.review.confidence}: {Math.round(item.confidence * 100)}%
                      </span>
                    </div>

                    {item.matchedProduct && (
                      <div className="rounded-xl bg-[#FAF2DF] border border-[#D6A54B]/50 px-3 py-2 text-xs">
                        Matched existing product: <strong>{item.matchedProduct.name}</strong> ({item.matchedProduct.sellingPriceEtb} ETB)
                      </div>
                    )}

                    {!isEditing ? (
                      <div className="grid grid-cols-2 gap-2 text-xs bg-[#F8F8F4] rounded-xl p-3 border border-[#E4E2D8]">
                        <div>
                          <span className="text-[#222A26]/60">Product:</span>
                          <div className="font-semibold text-sm">{prod?.title ?? "Needs name"}</div>
                        </div>
                        <div>
                          <span className="text-[#222A26]/60">Price:</span>
                          <div className="font-semibold text-sm">
                            {prod?.priceEtb !== null && prod?.priceEtb !== undefined ? `${prod.priceEtb} ETB` : "Unresolved"}
                          </div>
                        </div>
                        <div>
                          <span className="text-[#222A26]/60">Explicit Qty:</span>
                          <div className="font-semibold">
                            {prod?.explicitQuantity !== null && prod?.explicitQuantity !== undefined
                              ? prod.explicitQuantity
                              : "Unclear (requires confirmation)"}
                          </div>
                        </div>
                        <div>
                          <span className="text-[#222A26]/60">Signal:</span>
                          <div className="font-semibold">{prod?.availabilitySignal ?? "—"}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-xl bg-[#F8F8F4] p-3 border border-[#D6A54B]">
                        <input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Confirmed product name"
                          className="w-full min-h-10 rounded-lg border border-[#D8D5C8] bg-white px-3 text-sm"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            placeholder="Price ETB"
                            className="w-full min-h-10 rounded-lg border border-[#D8D5C8] bg-white px-3 text-sm"
                          />
                          <input
                            type="number"
                            min={0}
                            value={editQty}
                            onChange={(e) => setEditQty(e.target.value)}
                            placeholder="Confirmed stock qty"
                            className="w-full min-h-10 rounded-lg border border-[#D8D5C8] bg-white px-3 text-sm"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {!isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void decide(item.id, "approve")}
                            className="min-h-11 rounded-xl bg-[#28785A] px-3.5 text-xs font-semibold text-white inline-flex items-center gap-1"
                          >
                            <Check className="h-3.5 w-3.5" /> {dict.common.approve}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditName(prod?.title ?? "");
                              setEditPrice(prod?.priceEtb ? String(prod.priceEtb) : "");
                              setEditQty(prod?.explicitQuantity !== null && prod?.explicitQuantity !== undefined ? String(prod.explicitQuantity) : "0");
                            }}
                            className="min-h-11 rounded-xl bg-[#D6A54B] px-3.5 text-xs font-bold text-[#111614] inline-flex items-center gap-1"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> {dict.review.editAndApprove}
                          </button>
                          {products.length > 0 && (
                            <div className="inline-flex items-center gap-1">
                              <select
                                value={mergeTargetId || item.matchedProductId || products[0]?.id || ""}
                                onChange={(e) => setMergeTargetId(e.target.value)}
                                className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-2 text-xs"
                              >
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  void decide(item.id, "merge", {
                                    targetProductId: mergeTargetId || item.matchedProductId || products[0]?.id,
                                  })
                                }
                                className="min-h-11 rounded-xl border border-[#123D32] px-3 text-xs font-semibold text-[#123D32] inline-flex items-center gap-1"
                              >
                                <GitMerge className="h-3.5 w-3.5" /> {dict.common.merge}
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => void decide(item.id, "reject")}
                            className="min-h-11 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 inline-flex items-center gap-1"
                          >
                            <X className="h-3.5 w-3.5" /> {dict.common.reject}
                          </button>
                          <button
                            type="button"
                            onClick={() => void decide(item.id, "ignore")}
                            className="min-h-11 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-600"
                          >
                            {dict.common.ignore}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void decide(item.id, "edit_approve", {
                                productName: editName,
                                sellingPriceEtb: Number(editPrice) || 0,
                                confirmedStockQuantity: Number(editQty) || 0,
                              })
                            }
                            className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4]"
                          >
                            Save & Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-11 rounded-xl border border-[#D8D5C8] px-3 text-xs font-semibold"
                          >
                            {dict.common.cancel}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
