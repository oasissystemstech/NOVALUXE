import {
  Order,
  PosCartItem,
  PosCurrency,
  PosPaymentMethod,
  Product,
  ProductVariant
} from '../types';

export const SUPPORTED_POS_CURRENCIES: PosCurrency[] = ['USD', 'LRD'];

export const SUPPORTED_LRD_ROUNDING_STEPS = [1, 5, 10, 50, 100] as const;

export const SUPPORTED_POS_PAYMENT_METHODS: PosPaymentMethod[] = [
  'Cash',
  'Mobile Money',
  'Card / POS Terminal',
  'Bank Transfer'
];

export const EXTERNAL_PAYMENT_METHODS = new Set<PosPaymentMethod>([
  'Mobile Money',
  'Card / POS Terminal',
  'Bank Transfer'
]);

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeLrdRoundingStep(step?: number | null): number {
  const numeric = Number(step);
  if (Number.isInteger(numeric) && (numeric === 1 || numeric === 5 || numeric === 10 || numeric === 50 || numeric === 100)) {
    return numeric;
  }
  return 5;
}

export function roundLrdAmount(amount: number, lrdRoundingStep: number = 5): number {
  if (!Number.isFinite(amount)) return 0;
  const step = normalizeLrdRoundingStep(lrdRoundingStep);
  return roundCurrency(Math.round(amount / step) * step);
}

export function formatPosAmount(amount: number, currency: PosCurrency | string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'LRD') {
    return `L$${safe.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function getEffectiveProductStock(product: Product): number {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return Math.max(
      0,
      product.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stockQuantity || 0)), 0)
    );
  }
  return Math.max(0, Number(product.stockQuantity || 0));
}

export function getAvailableStock(product: Product, variant: ProductVariant | null): number {
  if (!product.isAvailable) return 0;
  if (variant) {
    return Math.max(0, Number(variant.stockQuantity || 0));
  }
  return getEffectiveProductStock(product);
}

export function getUnitPriceUsd(product: Product, variant: ProductVariant | null): number {
  return roundCurrency(Math.max(0, (product.price || 0) + (variant?.priceAdjustment || 0)));
}

/**
 * Converts a USD price into the active transaction currency.
 * Returns null if LRD is selected without a valid administrator-configured exchange rate
 * (never falls back to an undocumented or hardcoded rate).
 */
export function convertUsdToPosCurrency(
  amountUsd: number,
  currency: PosCurrency,
  exchangeRateLrd: number | null | undefined,
  lrdRoundingStep: number = 5
): number | null {
  if (currency === 'USD') {
    return roundCurrency(amountUsd);
  }
  if (
    typeof exchangeRateLrd !== 'number' ||
    !Number.isFinite(exchangeRateLrd) ||
    exchangeRateLrd <= 0
  ) {
    return null;
  }
  return roundLrdAmount(amountUsd * exchangeRateLrd, lrdRoundingStep);
}

export interface PosCartTotals {
  currency: PosCurrency;
  exchangeRateValid: boolean;
  lrdRoundingStep: number;
  subtotal: number;
  discount: number;
  finalTotal: number;
  changeDue: number;
  tenderedSufficient: boolean;
  itemCount: number;
}

export function calculatePosCartTotals(params: {
  items: PosCartItem[];
  currency: PosCurrency;
  exchangeRateLrd: number | null | undefined;
  lrdRoundingStep?: number;
  discountAmount: number;
  paymentMethod: PosPaymentMethod;
  amountTendered: number;
}): PosCartTotals {
  const { items, currency, exchangeRateLrd, discountAmount, paymentMethod, amountTendered } = params;
  const roundingStep = normalizeLrdRoundingStep(params.lrdRoundingStep);

  if (
    currency === 'LRD' &&
    (typeof exchangeRateLrd !== 'number' || !Number.isFinite(exchangeRateLrd) || exchangeRateLrd <= 0)
  ) {
    return {
      currency,
      exchangeRateValid: false,
      lrdRoundingStep: roundingStep,
      subtotal: 0,
      discount: 0,
      finalTotal: 0,
      changeDue: 0,
      tenderedSufficient: false,
      itemCount: items.reduce((sum, i) => sum + i.quantity, 0)
    };
  }

  let subtotal = 0;
  let itemCount = 0;

  for (const item of items) {
    const unitUsd = getUnitPriceUsd(item.product, item.selectedVariant);
    const unitConverted =
      convertUsdToPosCurrency(unitUsd, currency, exchangeRateLrd, roundingStep) ?? 0;
    const lineTotal = roundCurrency(unitConverted * item.quantity);
    subtotal = roundCurrency(subtotal + lineTotal);
    itemCount += item.quantity;
  }

  const rawDiscount = Math.max(0, roundCurrency(discountAmount || 0));
  const safeDiscount = Math.min(
    subtotal,
    currency === 'LRD' ? roundLrdAmount(rawDiscount, roundingStep) : rawDiscount
  );
  const rawTotal = Math.max(0, roundCurrency(subtotal - safeDiscount));
  const finalTotal = currency === 'LRD' ? roundLrdAmount(rawTotal, roundingStep) : rawTotal;
  const safeTendered = Math.max(0, roundCurrency(amountTendered || 0));

  if (paymentMethod === 'Cash') {
    const sufficient = safeTendered >= finalTotal;
    return {
      currency,
      exchangeRateValid: true,
      lrdRoundingStep: roundingStep,
      subtotal,
      discount: safeDiscount,
      finalTotal,
      changeDue: sufficient ? roundCurrency(safeTendered - finalTotal) : 0,
      tenderedSufficient: sufficient,
      itemCount
    };
  }

  // External payment methods: change due is zero; amount received records exact or submitted reference amount
  return {
    currency,
    exchangeRateValid: true,
    lrdRoundingStep: roundingStep,
    subtotal,
    discount: safeDiscount,
    finalTotal,
    changeDue: 0,
    tenderedSufficient: true,
    itemCount
  };
}

const EXCLUDED_REVENUE_STATUSES = new Set(['Cancelled', 'Voided', 'Refunded']);

export function isRevenueCountableOrder(order: Pick<Order, 'orderStatus' | 'paymentStatus'>): boolean {
  return order.paymentStatus === 'Paid' && !EXCLUDED_REVENUE_STATUSES.has(order.orderStatus);
}

export interface PaidRevenueBreakdown {
  paidOrderCount: number;
  pendingVerificationCount: number;
  excludedCancelledOrVoidedCount: number;
  usdPaidTotal: number;
  lrdPaidTotal: number;
  combinedUsdEquivalent: number;
}

export function getOrderUsdEquivalent(order: Order): number {
  if (order.currency !== 'LRD') {
    return roundCurrency(Number(order.totalAmount || 0));
  }
  if (typeof order.baseTotalUsd === 'number' && Number.isFinite(order.baseTotalUsd) && order.baseTotalUsd > 0) {
    return roundCurrency(order.baseTotalUsd);
  }
  if (
    typeof order.exchangeRateLrd === 'number' &&
    Number.isFinite(order.exchangeRateLrd) &&
    order.exchangeRateLrd > 0
  ) {
    return roundCurrency(Number(order.totalAmount || 0) / order.exchangeRateLrd);
  }
  return 0;
}

export function calculatePaidRevenueBreakdown(orders: Order[]): PaidRevenueBreakdown {
  let paidOrderCount = 0;
  let pendingVerificationCount = 0;
  let excludedCancelledOrVoidedCount = 0;
  let usdPaidTotal = 0;
  let lrdPaidTotal = 0;
  let combinedUsdEquivalent = 0;

  for (const order of orders) {
    if (EXCLUDED_REVENUE_STATUSES.has(order.orderStatus)) {
      excludedCancelledOrVoidedCount += 1;
      continue;
    }

    if (order.paymentStatus !== 'Paid') {
      pendingVerificationCount += 1;
      continue;
    }

    paidOrderCount += 1;
    const total = Number(order.totalAmount || 0);
    if (order.currency === 'LRD') {
      lrdPaidTotal = roundCurrency(lrdPaidTotal + total);
    } else {
      usdPaidTotal = roundCurrency(usdPaidTotal + total);
    }
    combinedUsdEquivalent = roundCurrency(combinedUsdEquivalent + getOrderUsdEquivalent(order));
  }

  return {
    paidOrderCount,
    pendingVerificationCount,
    excludedCancelledOrVoidedCount,
    usdPaidTotal,
    lrdPaidTotal,
    combinedUsdEquivalent
  };
}

export interface CustomerDirectoryEntry {
  key: string;
  name: string;
  phone: string;
  email?: string;
  location: string;
  orderCount: number;
  paidOrderCount: number;
  usdSpent: number;
  lrdSpent: number;
}

export function buildCustomerDirectory(orders: Order[]): CustomerDirectoryEntry[] {
  const map = new Map<string, CustomerDirectoryEntry>();

  for (const o of orders) {
    const rawPhone = (o.customerPhone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    const rawEmail = (o.customerEmail || '').trim().toLowerCase();

    // Walk-in counter sales without a valid phone or email must NOT merge into one empty-phone record
    let key = '';
    if (digits.length >= 6) {
      key = `phone:${digits}`;
    } else if (rawEmail) {
      key = `email:${rawEmail}`;
    } else {
      continue;
    }

    const isPaid = isRevenueCountableOrder(o);
    const amount = isPaid ? Number(o.totalAmount || 0) : 0;
    const isLrd = o.currency === 'LRD';

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        name: (o.customerName || '').trim() || 'Customer',
        phone: rawPhone || '—',
        email: o.customerEmail || undefined,
        location: o.deliveryLocation,
        orderCount: 1,
        paidOrderCount: isPaid ? 1 : 0,
        usdSpent: !isLrd ? roundCurrency(amount) : 0,
        lrdSpent: isLrd ? roundCurrency(amount) : 0
      });
    } else {
      existing.orderCount += 1;
      if (isPaid) {
        existing.paidOrderCount += 1;
        if (isLrd) {
          existing.lrdSpent = roundCurrency(existing.lrdSpent + amount);
        } else {
          existing.usdSpent = roundCurrency(existing.usdSpent + amount);
        }
      }
    }
  }

  return Array.from(map.values());
}

export interface BarcodeLookupMatch {
  product: Product;
  variant: ProductVariant | null;
  matchedBy: 'variant_barcode' | 'product_barcode' | 'variant_sku' | 'product_sku';
}

export function findProductByScanCode(
  products: Product[],
  rawCode: string
): BarcodeLookupMatch | null {
  const code = rawCode.trim().toLowerCase();
  if (!code) return null;

  // 1. Exact variant barcode
  for (const p of products) {
    if (Array.isArray(p.variants)) {
      for (const v of p.variants) {
        if (v.barcode && v.barcode.trim().toLowerCase() === code) {
          return { product: p, variant: v, matchedBy: 'variant_barcode' };
        }
      }
    }
  }

  // 2. Exact product barcode
  for (const p of products) {
    if (p.barcode && p.barcode.trim().toLowerCase() === code) {
      const defaultVariant =
        p.variants && p.variants.length > 0
          ? p.variants.find(v => v.stockQuantity > 0) || p.variants[0]
          : null;
      return { product: p, variant: defaultVariant, matchedBy: 'product_barcode' };
    }
  }

  // 3. Exact variant SKU
  for (const p of products) {
    if (Array.isArray(p.variants)) {
      for (const v of p.variants) {
        if (v.sku && v.sku.trim().toLowerCase() === code) {
          return { product: p, variant: v, matchedBy: 'variant_sku' };
        }
      }
    }
  }

  // 4. Exact product SKU
  for (const p of products) {
    if (p.sku && p.sku.trim().toLowerCase() === code) {
      const defaultVariant =
        p.variants && p.variants.length > 0
          ? p.variants.find(v => v.stockQuantity > 0) || p.variants[0]
          : null;
      return { product: p, variant: defaultVariant, matchedBy: 'product_sku' };
    }
  }

  return null;
}

export function filterPosProducts(
  products: Product[],
  options: {
    searchQuery: string;
    categoryId: string;
    inStockOnly?: boolean;
  }
): Product[] {
  const q = options.searchQuery.trim().toLowerCase();
  return products.filter(p => {
    if (options.categoryId && options.categoryId !== 'all' && p.categoryId !== options.categoryId) {
      return false;
    }
    if (options.inStockOnly && (!p.isAvailable || getEffectiveProductStock(p) <= 0)) {
      return false;
    }
    if (!q) return true;

    const matchName = p.name.toLowerCase().includes(q);
    const matchSku = (p.sku || '').toLowerCase().includes(q);
    const matchBarcode = (p.barcode || '').toLowerCase().includes(q);
    const matchBrand = (p.brand || '').toLowerCase().includes(q);
    const matchVariant = Array.isArray(p.variants)
      ? p.variants.some(
          v =>
            v.variantValue.toLowerCase().includes(q) ||
            (v.sku || '').toLowerCase().includes(q) ||
            (v.barcode || '').toLowerCase().includes(q)
        )
      : false;

    return matchName || matchSku || matchBarcode || matchBrand || matchVariant;
  });
}

export function generatePosClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function formatDemoReceiptNumber(counter: number): string {
  const safeCounter = Number.isFinite(counter) && counter >= 1 ? Math.floor(counter) : 1;
  return `DEMO-POS-${String(safeCounter).padStart(4, '0')}`;
}

export function getDemoStockKey(productId: string, variantId?: string | null): string {
  return `${productId}:${variantId || 'base'}`;
}

export function getDemoAvailableStock(
  product: Product,
  variant: ProductVariant | null,
  demoStockDeductions: Record<string, number>
): number {
  if (!product.isAvailable) return 0;
  if (variant) {
    const deducted = demoStockDeductions[getDemoStockKey(product.id, variant.id)] || 0;
    return Math.max(0, Number(variant.stockQuantity || 0) - deducted);
  }
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return Math.max(
      0,
      product.variants.reduce((sum, v) => {
        const deducted = demoStockDeductions[getDemoStockKey(product.id, v.id)] || 0;
        return sum + Math.max(0, Number(v.stockQuantity || 0) - deducted);
      }, 0)
    );
  }
  const deducted = demoStockDeductions[getDemoStockKey(product.id, null)] || 0;
  return Math.max(0, Number(product.stockQuantity || 0) - deducted);
}

export function buildDemoPosReceipt(params: {
  counter: number;
  items: PosCartItem[];
  currency: PosCurrency;
  exchangeRateLrd: number | null | undefined;
  totals: PosCartTotals;
  paymentMethod: PosPaymentMethod;
  amountTendered: number;
  discountReason?: string;
  paymentReference?: string;
  customerName?: string;
  customerPhone?: string;
  customerNotes?: string;
  staffUserId?: string;
  staffEmail?: string;
  staffName?: string;
}): Order {
  const nowIso = new Date().toISOString();
  const receiptId = `demo-order-${params.counter}-${Date.now()}`;
  const orderReference = formatDemoReceiptNumber(params.counter);
  const effectiveRate =
    params.currency === 'LRD' &&
    typeof params.exchangeRateLrd === 'number' &&
    Number.isFinite(params.exchangeRateLrd) &&
    params.exchangeRateLrd > 0
      ? params.exchangeRateLrd
      : null;

  const orderItems = params.items.map((item, idx) => {
    const unitUsd = getUnitPriceUsd(item.product, item.selectedVariant);
    const unitConverted =
      convertUsdToPosCurrency(
        unitUsd,
        params.currency,
        effectiveRate,
        params.totals.lrdRoundingStep
      ) ?? unitUsd;
    const lineSubtotal = roundCurrency(unitConverted * item.quantity);

    return {
      id: `demo-item-${params.counter}-${idx}`,
      orderId: receiptId,
      productId: item.product.id,
      variantId: item.selectedVariant?.id,
      productName: item.product.name,
      selectedVariant: item.selectedVariant
        ? `${item.selectedVariant.variantName}: ${item.selectedVariant.variantValue}`
        : undefined,
      skuSnapshot: item.selectedVariant?.sku || item.product.sku,
      barcodeSnapshot: item.selectedVariant?.barcode || item.product.barcode,
      quantity: item.quantity,
      unitPrice: unitConverted,
      subtotal: lineSubtotal,
      imageUrl: item.product.images?.[0]
    };
  });

  const baseSubtotalUsd = roundCurrency(
    params.items.reduce(
      (sum, item) => sum + getUnitPriceUsd(item.product, item.selectedVariant) * item.quantity,
      0
    )
  );
  const baseDiscountUsd =
    params.currency === 'LRD' && effectiveRate
      ? roundCurrency(params.totals.discount / effectiveRate)
      : params.totals.discount;
  const baseTotalUsd =
    params.currency === 'LRD' && effectiveRate
      ? roundCurrency(params.totals.finalTotal / effectiveRate)
      : params.totals.finalTotal;

  const tendered =
    params.paymentMethod === 'Cash'
      ? roundCurrency(params.amountTendered)
      : params.amountTendered > 0
        ? roundCurrency(params.amountTendered)
        : params.totals.finalTotal;

  return {
    id: receiptId,
    orderReference,
    customerName: params.customerName?.trim() || 'Walk-in Demo Customer',
    customerPhone: params.customerPhone?.trim() || '',
    deliveryLocation: 'In-Store Counter (DEMO)',
    deliveryAddress: 'NOVALUXE Counter — Simulated Demo Mode',
    deliveryMethod: 'In-Store',
    deliveryFee: 0,
    subtotal: params.totals.subtotal,
    totalAmount: params.totals.finalTotal,
    currency: params.currency,
    orderStatus: 'Completed',
    paymentStatus: params.paymentMethod === 'Cash' ? 'Paid' : 'Pending Verification',
    salesChannel: 'pos',
    staffUserId: params.staffUserId,
    staffEmail: params.staffEmail,
    staffName: params.staffName,
    paymentMethod: params.paymentMethod,
    paymentReference: params.paymentReference?.trim() || undefined,
    discountAmount: params.totals.discount,
    discountReason: params.discountReason?.trim() || undefined,
    exchangeRateLrd: effectiveRate,
    lrdRoundingStep: params.currency === 'LRD' ? params.totals.lrdRoundingStep : undefined,
    baseSubtotalUsd,
    baseDiscountUsd,
    baseTotalUsd,
    amountTendered: tendered,
    changeDue: params.totals.changeDue,
    customerNotes: params.customerNotes?.trim() || undefined,
    items: orderItems,
    createdAt: nowIso,
    updatedAt: nowIso
  };
}
