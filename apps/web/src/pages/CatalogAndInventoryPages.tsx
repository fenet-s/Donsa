import { useEffect, useState } from "react";
import { formatEatDateTime, getDictionary, type CalendarPreference, type Language } from "@donsa/shared";
import { apiRequest } from "../lib/api";
import { compressImageForUpload } from "../lib/imageCompress";
import { Card, StatusBadge } from "../components/UiPrimitives";
import { ImagePlus, Plus, Search } from "lucide-react";

interface ProductDto {
  id: string;
  name: string;
  description: string;
  category: string;
  sku: string | null;
  sellingPriceEtb: number;
  costPriceEtb: number | null;
  status: string;
  provenance: string;
  totalAvailable: number;
  images: Array<{ id: string; url: string }>;
  variants: Array<{
    id: string;
    label: string;
    size: string | null;
    color: string | null;
    onHand: number;
    reserved: number;
    available: number;
    lowStockThreshold: number;
  }>;
}

export function CatalogPage({
  lang,
  onChanged,
}: {
  lang: Language;
  onChanged: () => void;
}) {
  const dict = getDictionary(lang);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Fashion");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [variantLabel, setVariantLabel] = useState("Standard");
  const [initialStock, setInitialStock] = useState("5");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const q = new URLSearchParams();
    if (statusFilter !== "all") q.set("status", statusFilter);
    if (search.trim()) q.set("search", search.trim());
    const rows = await apiRequest<ProductDto[]>(`/products?${q.toString()}`);
    setProducts(rows);
  }

  useEffect(() => {
    void load();
  }, [statusFilter]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiRequest("/products", {
        method: "POST",
        body: JSON.stringify({
          name,
          category,
          sellingPriceEtb: Number(price) || 0,
          costPriceEtb: cost ? Number(cost) : undefined,
          status: "active",
          variants: [{ label: variantLabel || "Default", initialStock: Number(initialStock) || 0 }],
        }),
      });
      setName("");
      setPrice("");
      setCost("");
      setShowCreate(false);
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to create product");
    }
  }

  async function handleUploadImage(productId: string, file: File) {
    setErr(null);
    try {
      const compressed = await compressImageForUpload(file);
      const fd = new FormData();
      fd.append("file", compressed, "photo.jpg");
      await apiRequest(`/products/${productId}/images`, { method: "POST", body: fd });
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Image upload failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 min-w-[220px] items-center gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-[#222A26]/50 absolute left-3 top-3.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void load()}
              placeholder={`${dict.common.search} ${dict.nav.products.toLowerCase()}...`}
              className="w-full min-h-11 rounded-xl border border-[#D8D5C8] bg-white pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-11 rounded-xl border border-[#D8D5C8] bg-white px-3 text-sm"
          >
            <option value="all">{dict.common.all}</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="out_of_stock">Out of Stock</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="min-h-11 rounded-xl bg-[#123D32] px-4 text-xs font-semibold text-[#F8F8F4] hover:bg-[#28785A] inline-flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" /> {dict.dashboard.quickAddProduct}
        </button>
      </div>

      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{err}</div>}

      {showCreate && (
        <Card title="New Product">
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Product name"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              required
              type="number"
              min={0}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Selling price (ETB)"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              type="number"
              min={0}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="Cost price (optional ETB)"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              value={variantLabel}
              onChange={(e) => setVariantLabel(e.target.value)}
              placeholder="Variant (e.g. Size 41 / Black)"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              type="number"
              min={0}
              value={initialStock}
              onChange={(e) => setInitialStock(e.target.value)}
              placeholder="Initial stock"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] px-5 text-xs font-semibold text-white">
                {dict.common.save}
              </button>
              <button type="button" onClick={() => setShowCreate(false)} className="min-h-11 rounded-xl border border-[#D8D5C8] px-4 text-xs font-semibold">
                {dict.common.cancel}
              </button>
            </div>
          </form>
        </Card>
      )}

      {products.length === 0 ? (
        <Card>
          <p className="py-6 text-center text-sm text-[#222A26]/65">{dict.common.noData}</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => (
            <Card key={p.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[#123D32]">{p.name}</h3>
                  <div className="text-xs text-[#222A26]/65">{p.category} · {p.provenance.replace(/_/g, " ")}</div>
                </div>
                <StatusBadge status={p.status} />
              </div>

              {p.images[0] && (
                <img
                  src={p.images[0].url}
                  alt={p.name}
                  className="mt-3 h-36 w-full rounded-xl object-cover border border-[#E4E2D8]"
                />
              )}

              <div className="mt-3 flex items-baseline justify-between">
                <div className="text-lg font-bold text-[#123D32]">
                  {p.sellingPriceEtb.toLocaleString()} {dict.common.etb}
                </div>
                <div className="text-xs font-semibold text-[#28785A]">
                  Available: {p.totalAvailable}
                </div>
              </div>

              <div className="mt-3 space-y-1.5">
                {p.variants.map((v) => (
                  <div key={v.id} className="flex items-center justify-between rounded-lg bg-[#F8F8F4] px-2.5 py-1.5 text-xs">
                    <span>{v.label}</span>
                    <span className="font-semibold">
                      {v.available} avail ({v.onHand} on hand / {v.reserved} rsv)
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3 pt-3 border-t border-[#ECEAE0] flex items-center justify-between">
                <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold text-[#28785A] hover:underline">
                  <ImagePlus className="h-4 w-4" />
                  Upload compressed photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(p.id, f);
                    }}
                  />
                </label>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

interface InventoryRow {
  variantId: string;
  productName: string;
  variantLabel: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
}

interface InvTx {
  id: string;
  variantId: string;
  movementType: string;
  quantityDelta: number;
  reservedDelta: number;
  balanceAfterOnHand: number;
  balanceAfterReserved: number;
  note: string | null;
  createdAt: string;
}

export function InventoryPage({
  lang,
  calendar,
  onChanged,
}: {
  lang: Language;
  calendar: CalendarPreference;
  onChanged: () => void;
}) {
  const dict = getDictionary(lang);
  const [subTab, setSubTab] = useState<"balances" | "history">("balances");
  const [filter, setFilter] = useState<"all" | "low" | "out">("all");
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [txs, setTxs] = useState<InvTx[]>([]);
  const [adjusting, setAdjusting] = useState<InventoryRow | null>(null);
  const [movementType, setMovementType] = useState<"restock" | "adjustment" | "damage" | "return">("restock");
  const [delta, setDelta] = useState("5");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const [inv, history] = await Promise.all([
      apiRequest<InventoryRow[]>(`/inventory?filter=${filter}`),
      apiRequest<InvTx[]>("/inventory/transactions"),
    ]);
    setRows(inv);
    setTxs(history);
  }

  useEffect(() => {
    void load();
  }, [filter]);

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjusting) return;
    setErr(null);
    try {
      await apiRequest("/inventory/adjust", {
        method: "POST",
        body: JSON.stringify({
          variantId: adjusting.variantId,
          movementType,
          quantityDelta: Number(delta),
          note: note || undefined,
        }),
      });
      setAdjusting(null);
      setNote("");
      await load();
      onChanged();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Adjustment failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl bg-white p-1 border border-[#E4E2D8]">
          <button
            type="button"
            onClick={() => setSubTab("balances")}
            className={`min-h-10 rounded-lg px-4 text-xs font-semibold ${
              subTab === "balances" ? "bg-[#123D32] text-white" : "text-[#222A26]/70"
            }`}
          >
            {dict.nav.inventory}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`min-h-10 rounded-lg px-4 text-xs font-semibold ${
              subTab === "history" ? "bg-[#123D32] text-white" : "text-[#222A26]/70"
            }`}
          >
            {dict.nav.stockHistory}
          </button>
        </div>

        {subTab === "balances" && (
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as "all" | "low" | "out")}
            className="min-h-11 rounded-xl border border-[#D8D5C8] bg-white px-3 text-sm"
          >
            <option value="all">{dict.common.all}</option>
            <option value="low">{dict.dashboard.lowStock}</option>
            <option value="out">{dict.dashboard.outOfStock}</option>
          </select>
        )}
      </div>

      {err && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{err}</div>}

      {adjusting && (
        <Card title={`Adjust Stock: ${adjusting.productName} (${adjusting.variantLabel})`}>
          <form onSubmit={handleAdjust} className="grid gap-3 sm:grid-cols-3">
            <select
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as typeof movementType)}
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            >
              <option value="restock">Restock (+)</option>
              <option value="return">Customer Return (+)</option>
              <option value="damage">Damage / Loss (-)</option>
              <option value="adjustment">Manual Adjustment (+/-)</option>
            </select>
            <input
              required
              type="number"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
              placeholder="Quantity delta"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason / supplier note"
              className="min-h-11 rounded-xl border border-[#D8D5C8] bg-[#F8F8F4] px-3 text-sm"
            />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" className="min-h-11 rounded-xl bg-[#28785A] px-5 text-xs font-semibold text-white">
                Record Transaction
              </button>
              <button type="button" onClick={() => setAdjusting(null)} className="min-h-11 rounded-xl border border-[#D8D5C8] px-4 text-xs font-semibold">
                {dict.common.cancel}
              </button>
            </div>
          </form>
        </Card>
      )}

      {subTab === "balances" ? (
        <Card title="Variant Stock Balances" subtitle={dict.inventory.neverInventRule}>
          {rows.length === 0 ? (
            <p className="py-4 text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E2D8] text-xs uppercase text-[#123D32]">
                  <tr>
                    <th className="py-2.5 pr-3">Product / Variant</th>
                    <th className="py-2.5 pr-3">{dict.inventory.onHand}</th>
                    <th className="py-2.5 pr-3">{dict.inventory.reserved}</th>
                    <th className="py-2.5 pr-3">{dict.inventory.available}</th>
                    <th className="py-2.5 pr-3">{dict.common.status}</th>
                    <th className="py-2.5">{dict.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE0]">
                  {rows.map((r) => (
                    <tr key={r.variantId}>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-[#123D32]">{r.productName}</div>
                        <div className="text-xs text-[#222A26]/65">{r.variantLabel}</div>
                      </td>
                      <td className="py-3 pr-3 font-medium">{r.onHand}</td>
                      <td className="py-3 pr-3 text-[#7D5A18]">{r.reserved}</td>
                      <td className="py-3 pr-3 font-bold text-[#28785A]">{r.available}</td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={r.isOutOfStock ? "out_of_stock" : r.isLowStock ? "pending" : "active"} />
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => setAdjusting(r)}
                          className="min-h-9 rounded-lg bg-[#F8F8F4] border border-[#D8D5C8] px-3 text-xs font-semibold hover:border-[#D6A54B]"
                        >
                          {dict.inventory.adjustStock}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card title={dict.inventory.movementHistory}>
          {txs.length === 0 ? (
            <p className="py-4 text-xs text-[#222A26]/65">{dict.common.noData}</p>
          ) : (
            <div className="divide-y divide-[#ECEAE0]">
              {txs.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#123D32] capitalize">
                      {t.movementType} · {t.note || t.variantId}
                    </div>
                    <div className="text-[#222A26]/60">{formatEatDateTime(t.createdAt, lang, calendar)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">
                      Delta: {t.quantityDelta >= 0 ? `+${t.quantityDelta}` : t.quantityDelta} (Rsv {t.reservedDelta >= 0 ? `+${t.reservedDelta}` : t.reservedDelta})
                    </div>
                    <div className="text-[#222A26]/65">
                      Balance: {t.balanceAfterOnHand} on hand · {t.balanceAfterReserved} rsv
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
