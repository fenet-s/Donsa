import { useEffect, useState } from "react";
import {
  ALLOWED_ORDER_TRANSITIONS,
  formatEatDateTime,
  getDictionary,
  type CalendarPreference,
  type Language,
  type OrderStatus,
} from "@donsa/shared";
import { apiRequest } from "../lib/api";
import { Card, StatusBadge } from "../components/UiPrimitives";
import { Banknote, Download, Plus, Trash2 } from "lucide-react";

interface OrderDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: string;
  totalEtb: number;
  paidEtb: number;
  source: string;
  createdAt: string;
  customer: { id: string; name: string; phone: string | null } | null;
  items: Array<{ id: string; productNameSnapshot: string; variantLabelSnapshot: string; quantity: number; lineTotalEtb: number }>;
}

export function OrdersPage({
  lang,
  calendar,
  onChanged,
}: {
  lang: Language;
  calendar: CalendarPreference;
  onChanged: () => void;
}) {
  const dict = getDictionary(lang);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [variants, setVariants] = useState<Array<{ variantId: string; productName: string; variantLabel: string; available: number }>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [confirmImmediately, setConfirmImmediately] = useState(true);
  const [payingOrder, setPayingOrder] = useState<OrderDto | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "telebirr_manual" | "bank_transfer">("cash");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const [ords, inv] = await Promise.all([
      apiRequest<OrderDto[]>("/orders"),
      apiRequest<Array<{ variantId: string; productName: string; variantLabel: string; available: number }>>("/inventory"),
    ]);
    setOrders(ords);
    setVariants(inv);
    if (!variantId && inv[0]) setVariantId(inv[0].variantId);
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiRequest("/orders", {
        method: "POST",
        body: JSON.stringify({
          customerName,
          customerPhone: customerPhone || undefined,
          confirmImmediately,
          items: [{ variantId, quantity: Number(quantity) || 1 }],
        }),
      });
      setCustomerName("");
      setCustomerPhone("");
      setShowCreate(false);
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not create order");
    }
  }

  async function transition(orderId: string, status: OrderStatus) {
    setErr(null);
    try {
      await apiRequest(`/orders/${orderId}/transition`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Status transition failed");
    }
  }

  async function handlePayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingOrder) return;
    setErr(null);
    try {
      await apiRequest(`/orders/${payingOrder.id}/payments`, {
        method: "POST",
        body: JSON.stringify({ amountEtb: Number(payAmount), method: payMethod }),
      });
      setPayingOrder(null);
      setPayAmount("");
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to record payment");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#123D32]">{dict.orders.title}</h2>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4] inline-flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" /> {dict.orders.newOrder}
        </button>
      </div>

      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{err}</div>}

      {showCreate && (
        <Card title={dict.orders.newOrder}>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
            <input
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <select
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            >
              {variants.map((v) => (
                <option key={v.variantId} value={v.variantId}>
                  {v.productName} ({v.variantLabel}) — {v.available} avail
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Qty"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={confirmImmediately}
                onChange={(e) => setConfirmImmediately(e.target.checked)}
              />
              Confirm & reserve stock immediately
            </label>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] px-5 text-xs font-semibold text-white">
                Create Order
              </button>
              <button type="button" onClick={() => setShowCreate(false)} className="min-h-11 rounded-xl border border-[#D8D5C8] px-4 text-xs font-semibold">
                {dict.common.cancel}
              </button>
            </div>
          </form>
        </Card>
      )}

      {payingOrder && (
        <Card title={`Record Payment for ${payingOrder.orderNumber}`}>
          <form onSubmit={handlePayment} className="grid gap-3 sm:grid-cols-3">
            <input
              required
              type="number"
              min={1}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder={`Amount (Remaining: ${payingOrder.totalEtb - payingOrder.paidEtb} ETB)`}
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="telebirr_manual">Telebirr (Manual verify)</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
            <div className="flex gap-2">
              <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] px-4 text-xs font-semibold text-white">
                Save Payment
              </button>
              <button type="button" onClick={() => setPayingOrder(null)} className="min-h-11 rounded-xl border border-[#D8D5C8] px-3 text-xs font-semibold">
                {dict.common.cancel}
              </button>
            </div>
          </form>
        </Card>
      )}

      {orders.length === 0 ? (
        <Card><p className="py-6 text-center text-sm text-[#222A26]/65">{dict.common.noData}</p></Card>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => {
            const nextStates = ALLOWED_ORDER_TRANSITIONS[o.status] ?? [];
            return (
              <Card key={o.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#123D32]">{o.orderNumber}</span>
                      <StatusBadge status={o.status} />
                      <StatusBadge status={o.paymentStatus} />
                    </div>
                    <div className="mt-1 text-xs text-[#222A26]/65">
                      {o.customer?.name ?? "Walk-in / Guest"} · {formatEatDateTime(o.createdAt, lang, calendar)}
                    </div>
                    <div className="mt-2 space-y-1 text-xs">
                      {o.items.map((it) => (
                        <div key={it.id}>
                          {it.quantity}× {it.productNameSnapshot} ({it.variantLabelSnapshot}) — {it.lineTotalEtb.toLocaleString()} {dict.common.etb}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="text-right space-y-2">
                    <div className="text-lg font-bold text-[#123D32]">{o.totalEtb.toLocaleString()} {dict.common.etb}</div>
                    <div className="text-xs text-[#28785A]">Paid: {o.paidEtb.toLocaleString()} {dict.common.etb}</div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {o.paymentStatus !== "paid" && o.status !== "cancelled" && o.status !== "rejected" && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingOrder(o);
                            setPayAmount(String(Math.max(0, o.totalEtb - o.paidEtb)));
                          }}
                          className="min-h-9 rounded-lg bg-[#D6A54B] px-2.5 text-xs font-bold text-[#111614] inline-flex items-center gap-1"
                        >
                          <Banknote className="h-3.5 w-3.5" /> Pay
                        </button>
                      )}
                      {nextStates.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void transition(o.id, st)}
                          className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold capitalize ${
                            st === "cancelled" || st === "rejected"
                              ? "border border-red-200 text-red-700"
                              : "bg-[#123D32] text-[#F8F8F4]"
                          }`}
                        >
                          {st.replace(/_/g, " ")}
                        </button>
                      ))}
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

interface CustomerDto {
  id: string;
  name: string;
  phone: string | null;
  telegramUsername: string | null;
  status: string;
  totalOrdersCount: number;
  totalSpentEtb: number;
}

export function CustomersPage({ lang }: { lang: Language }) {
  const dict = getDictionary(lang);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [exportedJson, setExportedJson] = useState<string | null>(null);

  async function load() {
    const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    setCustomers(await apiRequest<CustomerDto[]>(`/customers${q}`));
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest("/customers", {
      method: "POST",
      body: JSON.stringify({ name, phone: phone || undefined, consentGiven: true }),
    });
    setName("");
    setPhone("");
    await load();
  }

  async function handleExport(id: string) {
    const data = await apiRequest(`/customers/${id}/export`);
    setExportedJson(JSON.stringify(data, null, 2));
  }

  async function handleErase(id: string) {
    await apiRequest(`/customers/${id}/erase`, { method: "POST" });
    await load();
  }

  return (
    <div className="space-y-4">
      <Card title="Add Customer">
        <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Customer name"
            className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone (+251...)"
            className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
          />
          <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] text-xs font-semibold text-white">
            Save Customer
          </button>
        </form>
      </Card>

      <Card
        title={dict.nav.customers}
        action={
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void load()}
            placeholder="Search name or phone..."
            className="min-h-10 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-xs"
          />
        }
      >
        {customers.length === 0 ? (
          <p className="py-4 text-xs text-[#222A26]/65">{dict.common.noData}</p>
        ) : (
          <div className="divide-y divide-[#ECEAE0]">
            {customers.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-semibold text-[#123D32] flex items-center gap-2">
                    {c.name} <StatusBadge status={c.status} />
                  </div>
                  <div className="text-xs text-[#222A26]/65">
                    {c.phone || "No phone"} · Orders: {c.totalOrdersCount} · Spent: {c.totalSpentEtb.toLocaleString()} {dict.common.etb}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExport(c.id)}
                    className="min-h-9 rounded-lg border border-[#D8D5C8] px-2.5 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Download className="h-3.5 w-3.5" /> Export
                  </button>
                  {c.status === "active" && (
                    <button
                      type="button"
                      onClick={() => void handleErase(c.id)}
                      className="min-h-9 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-700 inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Erase PII
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {exportedJson && (
        <Card title="Customer Data Export" action={<button type="button" onClick={() => setExportedJson(null)} className="text-xs font-semibold">Close</button>}>
          <pre className="max-h-60 overflow-auto rounded-xl bg-[#111614] p-3 text-xs text-[#F8F8F4]">{exportedJson}</pre>
        </Card>
      )}
    </div>
  );
}
