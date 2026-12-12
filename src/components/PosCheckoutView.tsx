import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Search,
  Barcode,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Printer,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  DollarSign,
  Banknote,
  Smartphone,
  CreditCard,
  Building2,
  X,
  Receipt,
  Clock,
  Tag,
  ShieldAlert,
  UserCheck,
  Settings as SettingsIcon,
  Ban,
  FlaskConical,
  RotateCcw
} from 'lucide-react';
import { ProductImage } from './ProductImage';
import {
  ExchangeRateInfo,
  Order,
  PosCartItem,
  PosCurrency,
  PosPaymentMethod,
  Product,
  ProductVariant
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { store } from '../lib/store';
import { handleImageError } from '../lib/imageUtils';
import {
  buildDemoPosReceipt,
  calculatePosCartTotals,
  convertUsdToPosCurrency,
  filterPosProducts,
  findProductByScanCode,
  formatDemoReceiptNumber,
  formatPosAmount,
  generatePosClientRequestId,
  getAvailableStock,
  getDemoAvailableStock,
  getDemoStockKey,
  getEffectiveProductStock,
  getUnitPriceUsd,
  roundCurrency,
  SUPPORTED_POS_PAYMENT_METHODS
} from '../lib/posUtils';

interface PosCheckoutViewProps {
  onOpenSettingsTab?: () => void;
  onOrderCompleted?: () => void;
}

export const PosCheckoutView: React.FC<PosCheckoutViewProps> = ({
  onOpenSettingsTab,
  onOrderCompleted
}) => {
  const { adminUser } = useAuth();
  const { products, categories, settings, refreshAllFromSupabase, refreshProducts } = useSettings();
  const isSuperAdmin = adminUser?.role === 'super_admin';
  const canSuperviseSales =
    adminUser?.role === 'super_admin' ||
    adminUser?.role === 'admin' ||
    adminUser?.role === 'manager';

  // Product browsing & search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'catalog' | 'cart'>('catalog');
  const [scannerReady, setScannerReady] = useState(true);
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Cart & transaction state
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [currency, setCurrency] = useState<PosCurrency>('USD');
  const [exchangeRateInfo, setExchangeRateInfo] = useState<ExchangeRateInfo>(() => {
    const rate = Number(settings.usdToLrdRate);
    return Number.isFinite(rate) && rate > 0
      ? {
          configured: true,
          rate,
          lrdRoundingStep: Number(settings.lrdRoundingStep || 5)
        }
      : {
          configured: false,
          rate: null,
          lrdRoundingStep: 5
        };
  });
  const [isLoadingRate, setIsLoadingRate] = useState(true);

  const [discountInput, setDiscountInput] = useState<string>('');
  const [discountReason, setDiscountReason] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('Cash');
  const [amountTenderedInput, setAmountTenderedInput] = useState<string>('');
  const [paymentReference, setPaymentReference] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');

  // Duplicate submission idempotency key per active cart submission attempt
  const [clientRequestId, setClientRequestId] = useState<string>(() => generatePosClientRequestId());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Variant picker modal
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);

  // Printable Receipt & Recent POS Sales history & Void/Verification state
  const [completedReceipt, setCompletedReceipt] = useState<Order | null>(null);
  const [recentPosSales, setRecentPosSales] = useState<Order[]>(() =>
    store.getOrders().filter(o => o.salesChannel === 'pos').slice(0, 20)
  );
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [voidModalTarget, setVoidModalTarget] = useState<{
    order: Order;
    action: 'void' | 'refund';
  } | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [isProcessingVoid, setIsProcessingVoid] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);

  // Isolated Client Demonstration Mode state (strictly in-memory, never persisted or sent to live APIs)
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [demoSales, setDemoSales] = useState<Order[]>([]);
  const [demoReceiptCounter, setDemoReceiptCounter] = useState<number>(1);
  const [demoStockDeductions, setDemoStockDeductions] = useState<Record<string, number>>({});
  const [completedDemoReceipt, setCompletedDemoReceipt] = useState<Order | null>(null);
  const [isDemoConfirmOpen, setIsDemoConfirmOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scanBufferRef = useRef<{ value: string; lastTime: number }>({ value: '', lastTime: 0 });

  const loadExchangeRateAndSales = useCallback(async () => {
    setIsLoadingRate(true);
    try {
      const [rateResult, salesResult] = await Promise.allSettled([
        store.fetchActiveExchangeRateAsync(),
        store.fetchRecentPosSalesAsync()
      ]);
      if (rateResult.status === 'fulfilled') {
        setExchangeRateInfo(rateResult.value);
      }
      if (salesResult.status === 'fulfilled' && salesResult.value.length > 0) {
        setRecentPosSales(salesResult.value);
      }
    } catch {
      // Non-fatal startup sync error; local/configured fallbacks remain active
    } finally {
      setIsLoadingRate(false);
    }
  }, []);

  useEffect(() => {
    loadExchangeRateAndSales().catch(() => {});
    refreshAllFromSupabase().catch(() => {});
  }, [loadExchangeRateAndSales, refreshAllFromSupabase]);

  // Keep local rate synced when Business Settings changes
  useEffect(() => {
    const rate = Number(settings.usdToLrdRate);
    if (Number.isFinite(rate) && rate > 0) {
      setExchangeRateInfo(prev => ({
        ...prev,
        configured: true,
        rate,
        lrdRoundingStep: Number(settings.lrdRoundingStep || prev.lrdRoundingStep || 5)
      }));
    }
  }, [settings.usdToLrdRate, settings.lrdRoundingStep]);

  const showScanFeedback = useCallback((type: 'success' | 'error', message: string) => {
    setScanFeedback({ type, message });
    setTimeout(() => {
      setScanFeedback(prev => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  const getModeAvailableStock = useCallback(
    (product: Product, variant: ProductVariant | null): number => {
      if (isDemoMode) {
        return getDemoAvailableStock(product, variant, demoStockDeductions);
      }
      return getAvailableStock(product, variant);
    },
    [isDemoMode, demoStockDeductions]
  );

  const getModeEffectiveProductStock = useCallback(
    (product: Product): number => {
      if (isDemoMode) {
        return getDemoAvailableStock(product, null, demoStockDeductions);
      }
      return getEffectiveProductStock(product);
    },
    [isDemoMode, demoStockDeductions]
  );

  const addProductToCart = useCallback(
    (product: Product, variant: ProductVariant | null = null, qtyToAdd = 1): boolean => {
      const available = getModeAvailableStock(product, variant);
      if (!product.isAvailable || available <= 0) {
        showScanFeedback('error', `"${product.name}" is currently out of stock.`);
        return false;
      }

      let exceededStock = false;

      setCart(prev => {
        const idx = prev.findIndex(
          item =>
            item.product.id === product.id &&
            (item.selectedVariant?.id || null) === (variant?.id || null)
        );
        if (idx >= 0) {
          const currentQty = prev[idx].quantity;
          if (currentQty + qtyToAdd > available) {
            exceededStock = true;
            return prev;
          }
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            product,
            selectedVariant: variant,
            quantity: currentQty + qtyToAdd
          };
          return next;
        }

        if (qtyToAdd > available) {
          exceededStock = true;
          return prev;
        }

        return [...prev, { product, selectedVariant: variant, quantity: qtyToAdd }];
      });

      if (exceededStock) {
        showScanFeedback(
          'error',
          `Maximum available stock (${available}) reached for "${product.name}".`
        );
        return false;
      }

      setCheckoutError(null);
      setClientRequestId(generatePosClientRequestId());
      return true;
    },
    [getModeAvailableStock, showScanFeedback]
  );

  const handleBarcodeOrSkuSubmit = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;
      const match = findProductByScanCode(products, code);
      if (!match) {
        showScanFeedback('error', `No product found matching barcode or SKU "${code}".`);
        return;
      }
      const added = addProductToCart(match.product, match.variant, 1);
      if (added) {
        showScanFeedback(
          'success',
          `Added ${match.product.name}${match.variant ? ` (${match.variant.variantValue})` : ''}`
        );
        setSearchQuery('');
      }
    },
    [products, addProductToCart, showScanFeedback]
  );

  // Global HID USB/Bluetooth Barcode Scanner Key-Wedge Listener
  useEffect(() => {
    if (!scannerReady) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Ignore global capture when typing inside cart/checkout fields
      if (isInputFocused) return;

      const now = Date.now();
      if (now - scanBufferRef.current.lastTime > 120) {
        scanBufferRef.current.value = '';
      }
      scanBufferRef.current.lastTime = now;

      if (e.key === 'Enter') {
        const scanned = scanBufferRef.current.value.trim();
        scanBufferRef.current.value = '';
        if (scanned.length >= 3) {
          e.preventDefault();
          handleBarcodeOrSkuSubmit(scanned);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanBufferRef.current.value += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [scannerReady, handleBarcodeOrSkuSubmit]);

  const updateCartItemQuantity = (productId: string, variantId: string | null, nextQty: number) => {
    setCheckoutError(null);
    setClientRequestId(generatePosClientRequestId());

    if (nextQty <= 0) {
      setCart(prev =>
        prev.filter(
          item =>
            !(item.product.id === productId && (item.selectedVariant?.id || null) === variantId)
        )
      );
      return;
    }

    setCart(prev =>
      prev.map(item => {
        if (item.product.id === productId && (item.selectedVariant?.id || null) === variantId) {
          const maxStock = getModeAvailableStock(item.product, item.selectedVariant);
          if (nextQty > maxStock) {
            showScanFeedback(
              'error',
              `Only ${maxStock} unit(s) available in stock for "${item.product.name}".`
            );
            return { ...item, quantity: maxStock };
          }
          return { ...item, quantity: nextQty };
        }
        return item;
      })
    );
  };

  const removeCartItem = (productId: string, variantId: string | null) => {
    setCheckoutError(null);
    setClientRequestId(generatePosClientRequestId());
    setCart(prev =>
      prev.filter(
        item =>
          !(item.product.id === productId && (item.selectedVariant?.id || null) === variantId)
      )
    );
  };

  const clearCart = () => {
    setCart([]);
    setDiscountInput('');
    setDiscountReason('');
    setAmountTenderedInput('');
    setPaymentReference('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerNotes('');
    setCheckoutError(null);
    setClientRequestId(generatePosClientRequestId());
  };

  const filteredProducts = useMemo(() => {
    const baseMatches = filterPosProducts(products, {
      searchQuery,
      categoryId: selectedCategoryId,
      inStockOnly: isDemoMode ? false : inStockOnly
    });
    if (isDemoMode && inStockOnly) {
      return baseMatches.filter(p => p.isAvailable && getModeEffectiveProductStock(p) > 0);
    }
    return baseMatches;
  }, [products, searchQuery, selectedCategoryId, inStockOnly, isDemoMode, getModeEffectiveProductStock]);

  const activeRate = exchangeRateInfo.configured ? exchangeRateInfo.rate : null;
  const activeRoundingStep = exchangeRateInfo.lrdRoundingStep || 5;

  const discountNumber = useMemo(() => {
    const parsed = parseFloat(discountInput);
    return Number.isFinite(parsed) && parsed > 0 ? roundCurrency(parsed) : 0;
  }, [discountInput]);

  const amountTenderedNumber = useMemo(() => {
    const parsed = parseFloat(amountTenderedInput);
    return Number.isFinite(parsed) && parsed >= 0 ? roundCurrency(parsed) : 0;
  }, [amountTenderedInput]);

  const totals = useMemo(
    () =>
      calculatePosCartTotals({
        items: cart,
        currency,
        exchangeRateLrd: activeRate,
        lrdRoundingStep: activeRoundingStep,
        discountAmount: discountNumber,
        paymentMethod,
        amountTendered: amountTenderedNumber
      }),
    [cart, currency, activeRate, activeRoundingStep, discountNumber, paymentMethod, amountTenderedNumber]
  );

  const handleCardProductClick = (product: Product) => {
    const effectiveStock = getModeEffectiveProductStock(product);
    if (!product.isAvailable || effectiveStock <= 0) return;
    if (product.variants && product.variants.length > 0) {
      setVariantModalProduct(product);
      return;
    }
    addProductToCart(product, null, 1);
  };

  const handleSubmitVoidOrRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidModalTarget || isProcessingVoid) return;
    const reason = voidReasonInput.trim();
    if (reason.length < 3) {
      setVoidError('Please enter a clear reason (at least 3 characters).');
      return;
    }

    // Strict Demo Mode isolation: update only in-memory demoSales & demoStockDeductions
    if (isDemoMode) {
      const nextStatus = voidModalTarget.action === 'refund' ? 'Refunded' : 'Voided';
      const nowIso = new Date().toISOString();
      const updatedDemoOrder: Order = {
        ...voidModalTarget.order,
        orderStatus: nextStatus,
        voidReason: reason,
        voidedAt: nowIso,
        stockRestoredAt: nowIso,
        updatedAt: nowIso
      };

      setDemoStockDeductions(prev => {
        const next = { ...prev };
        for (const item of voidModalTarget.order.items) {
          const key = getDemoStockKey(item.productId, item.variantId || null);
          next[key] = Math.max(0, (next[key] || 0) - item.quantity);
        }
        return next;
      });
      setDemoSales(prev =>
        prev.map(s => (s.orderReference === updatedDemoOrder.orderReference ? updatedDemoOrder : s))
      );
      if (completedDemoReceipt?.orderReference === updatedDemoOrder.orderReference) {
        setCompletedDemoReceipt(updatedDemoOrder);
      }
      setVoidModalTarget(null);
      setVoidReasonInput('');
      setVoidError(null);
      return;
    }

    setVoidError(null);
    setIsProcessingVoid(true);
    try {
      const updatedOrder = await store.voidPosSaleAsync({
        orderReference: voidModalTarget.order.orderReference,
        action: voidModalTarget.action,
        reason
      });

      const refreshedSales = await store.fetchRecentPosSalesAsync().catch(() => []);
      if (refreshedSales.length > 0) {
        setRecentPosSales(refreshedSales);
      } else if (updatedOrder) {
        setRecentPosSales(prev =>
          prev.map(s => (s.orderReference === updatedOrder.orderReference ? updatedOrder : s))
        );
      }

      if (updatedOrder && completedReceipt?.orderReference === updatedOrder.orderReference) {
        setCompletedReceipt(updatedOrder);
      }

      await refreshAllFromSupabase().catch(() => {});
      refreshProducts();
      onOrderCompleted?.();
      setVoidModalTarget(null);
      setVoidReasonInput('');
    } catch (err: any) {
      setVoidError(err?.message || 'Unable to process POS void/refund.');
    } finally {
      setIsProcessingVoid(false);
    }
  };

  const handleVerifyPosPayment = async (order: Order) => {
    if (!canSuperviseSales || isVerifyingPayment) return;

    // Strict Demo Mode isolation: simulate verification in memory only
    if (isDemoMode) {
      const nowIso = new Date().toISOString();
      const updatedDemoOrder: Order = {
        ...order,
        paymentStatus: 'Paid',
        paymentVerifiedAt: nowIso,
        paymentVerifiedByEmail: adminUser?.email || 'demo-supervisor',
        updatedAt: nowIso
      };
      setDemoSales(prev =>
        prev.map(s => (s.orderReference === updatedDemoOrder.orderReference ? updatedDemoOrder : s))
      );
      if (completedDemoReceipt?.orderReference === updatedDemoOrder.orderReference) {
        setCompletedDemoReceipt(updatedDemoOrder);
      }
      return;
    }

    setIsVerifyingPayment(true);
    setVoidError(null);
    try {
      const updated = await store.verifyOrderPaymentAsync({
        orderReference: order.orderReference,
        paymentReference: order.paymentReference,
        salesChannel: 'pos'
      });
      if (updated) {
        if (completedReceipt?.orderReference === updated.orderReference) {
          setCompletedReceipt(updated);
        }
        setRecentPosSales(prev =>
          prev.map(s => (s.orderReference === updated.orderReference ? updated : s))
        );
      }
      onOrderCompleted?.();
    } catch (err: any) {
      setVoidError(err?.message || 'Unable to verify POS payment.');
    } finally {
      setIsVerifyingPayment(false);
    }
  };

  const handleSwitchCurrency = (nextCurrency: PosCurrency) => {
    setCurrency(nextCurrency);
    setDiscountInput('');
    setAmountTenderedInput('');
    setCheckoutError(null);
    setClientRequestId(generatePosClientRequestId());
  };

  const resetDemoSession = (options?: { exitDemo?: boolean }) => {
    clearCart();
    setDemoSales([]);
    setDemoReceiptCounter(1);
    setDemoStockDeductions({});
    setCompletedDemoReceipt(null);
    setIsDemoConfirmOpen(false);
    setVoidModalTarget(null);
    setVoidReasonInput('');
    setVoidError(null);
    setScanFeedback(null);
    setIsHistoryOpen(false);
    if (options?.exitDemo) {
      setIsDemoMode(false);
    }
  };

  const handleToggleDemoMode = () => {
    setVariantModalProduct(null);
    setCompletedReceipt(null);
    if (isDemoMode) {
      resetDemoSession({ exitDemo: true });
    } else {
      clearCart();
      setScanFeedback(null);
      setVoidModalTarget(null);
      setVoidError(null);
      setIsHistoryOpen(false);
      setIsDemoMode(true);
    }
  };

  const executeSimulatedDemoSale = () => {
    if (!isDemoMode || isSubmitting || cart.length === 0) return;

    const demoReceipt = buildDemoPosReceipt({
      counter: demoReceiptCounter,
      items: cart,
      currency,
      exchangeRateLrd: activeRate,
      totals,
      paymentMethod,
      amountTendered:
        paymentMethod === 'Cash'
          ? amountTenderedNumber
          : amountTenderedNumber > 0
            ? amountTenderedNumber
            : totals.finalTotal,
      discountReason,
      paymentReference,
      customerName,
      customerPhone,
      customerNotes,
      staffUserId: adminUser?.id,
      staffEmail: adminUser?.email,
      staffName: adminUser?.fullName || adminUser?.email || 'Demo Presenter'
    });

    setDemoStockDeductions(prev => {
      const next = { ...prev };
      for (const item of cart) {
        const key = getDemoStockKey(item.product.id, item.selectedVariant?.id || null);
        next[key] = (next[key] || 0) + item.quantity;
      }
      return next;
    });

    setDemoSales(prev => [demoReceipt, ...prev].slice(0, 50));
    setDemoReceiptCounter(prev => prev + 1);
    setCompletedDemoReceipt(demoReceipt);
    setIsDemoConfirmOpen(false);
    clearCart();
  };

  const handleCompleteSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setCheckoutError(null);

    if (cart.length === 0) {
      setCheckoutError('Add at least one product before completing the sale.');
      return;
    }

    if (currency === 'LRD' && (!activeRate || activeRate <= 0)) {
      setCheckoutError(
        'Cannot complete LRD sale: no official USD to LRD exchange rate is configured in Business Settings.'
      );
      return;
    }

    if (discountNumber > totals.subtotal) {
      setCheckoutError('Discount cannot exceed the cart subtotal.');
      return;
    }

    if (paymentMethod === 'Cash' && amountTenderedNumber < totals.finalTotal) {
      setCheckoutError(
        `Cash received (${formatPosAmount(amountTenderedNumber, currency)}) is less than the final total (${formatPosAmount(totals.finalTotal, currency)}).`
      );
      return;
    }

    // Bypass production checkout entirely when Demo Mode is active
    if (isDemoMode) {
      setIsDemoConfirmOpen(true);
      return;
    }

    const requestIdToUse = clientRequestId;
    setIsSubmitting(true);

    try {
      const { receipt } = await store.submitPosSaleAsync({
        items: cart.map(item => ({
          productId: item.product.id,
          variantId: item.selectedVariant?.id || null,
          quantity: item.quantity
        })),
        currency,
        paymentMethod,
        amountTendered:
          paymentMethod === 'Cash'
            ? amountTenderedNumber
            : amountTenderedNumber > 0
              ? amountTenderedNumber
              : totals.finalTotal,
        discountAmount: totals.discount,
        discountReason: discountReason.trim() || undefined,
        paymentReference: paymentReference.trim() || undefined,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerNotes: customerNotes.trim() || undefined,
        clientRequestId: requestIdToUse
      });

      setCompletedReceipt(receipt);
      setRecentPosSales(prev => [
        receipt,
        ...prev.filter(s => s.orderReference !== receipt.orderReference)
      ].slice(0, 30));

      // Clear active cart & refresh shared storefront/POS inventory immediately
      clearCart();
      await refreshAllFromSupabase().catch(() => {});
      refreshProducts();
      onOrderCompleted?.();
    } catch (err: any) {
      setCheckoutError(err?.message || 'Unable to process POS sale. Please verify stock and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const quickTenderAmounts =
    currency === 'USD'
      ? [
          { label: 'Exact', value: totals.finalTotal },
          { label: '$20', value: 20 },
          { label: '$50', value: 50 },
          { label: '$100', value: 100 }
        ]
      : [
          { label: 'Exact', value: totals.finalTotal },
          { label: 'L$1,000', value: 1000 },
          { label: 'L$2,000', value: 2000 },
          { label: 'L$5,000', value: 5000 }
        ];

  const getPaymentIcon = (method: PosPaymentMethod) => {
    switch (method) {
      case 'Cash':
        return Banknote;
      case 'Mobile Money':
        return Smartphone;
      case 'Card / POS Terminal':
        return CreditCard;
      case 'Bank Transfer':
        return Building2;
    }
  };

  const activeReceipt = isDemoMode ? completedDemoReceipt : completedReceipt;
  const activeSalesHistory = isDemoMode ? demoSales : recentPosSales;

  return (
    <div className="space-y-4">
      {/* Top POS Header Strip */}
      <div
        className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-[#120D1B] border rounded-2xl p-4 shadow-xs dark:shadow-none ${
          isDemoMode
            ? 'border-amber-400 dark:border-amber-500/70'
            : 'border-[#E4DDD0] dark:border-[#261B36]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                Physical POS Checkout
              </h1>
              {isDemoMode ? (
                <span className="text-[10px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 border border-amber-400 dark:border-amber-600">
                  DEMO MODE · SIMULATED
                </span>
              ) : (
                <span className="text-[10px] uppercase tracking-wider font-semibold px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-[#2A1B45] text-[#8B42C9] dark:text-[#C084FC] border border-purple-200 dark:border-[#482E70]">
                  Live Shared Stock
                </span>
              )}
            </div>
            <p className="text-xs text-[#746B78] dark:text-[#9C8EB2]">
              {isDemoMode
                ? 'Client demonstration mode · Simulated retail flow — zero production orders or stock changes'
                : 'In-store Monrovia counter register · Connected to live online catalogue'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Demo Mode Toggle */}
          <button
            type="button"
            onClick={handleToggleDemoMode}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              isDemoMode
                ? 'bg-amber-500 hover:bg-amber-600 border-amber-600 text-white shadow-sm'
                : 'bg-amber-50 dark:bg-[#22190C] border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-[#2F2210]'
            }`}
            title="Toggle safe client demonstration POS mode (bypasses production checkout)"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>{isDemoMode ? 'Demo Mode: ON' : 'Try Demo Mode'}</span>
          </button>

          {/* Cashier attribution */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF8F4] dark:bg-[#171022] border border-[#E4DDD0] dark:border-[#2D1E42] text-xs">
            <UserCheck className="w-3.5 h-3.5 text-[#8B42C9] dark:text-[#A855F7]" />
            <span className="text-[#524858] dark:text-[#C5B9D8]">
              Cashier: <strong className="text-[#211B25] dark:text-[#F3EFEA]">{adminUser?.fullName || adminUser?.email || 'Staff'}</strong>
            </span>
          </div>

          {/* Exchange rate badge */}
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs ${
              exchangeRateInfo.configured && exchangeRateInfo.rate
                ? 'bg-amber-50 dark:bg-[#1D160B] border-amber-200 dark:border-amber-800/40 text-[#9E751C] dark:text-[#F5D061]'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/40 text-red-700 dark:text-red-300'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5" />
            {isLoadingRate ? (
              <span>Loading FX rate...</span>
            ) : exchangeRateInfo.configured && exchangeRateInfo.rate ? (
              <span className="font-semibold tabular-nums">
                1 USD = {exchangeRateInfo.rate.toLocaleString()} LRD
              </span>
            ) : (
              <span className="font-semibold">LRD Rate Not Set</span>
            )}
          </div>

          {/* Scanner status toggle */}
          <button
            type="button"
            onClick={() => setScannerReady(v => !v)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              scannerReady
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300'
                : 'bg-[#FAF8F4] dark:bg-[#171022] border-[#E4DDD0] dark:border-[#34244C] text-[#746B78] dark:text-[#9C8EB2]'
            }`}
            title="Toggle global USB/Bluetooth barcode scanner listener"
          >
            <Barcode className="w-3.5 h-3.5" />
            <span>{scannerReady ? 'Scanner Ready' : 'Scanner Paused'}</span>
          </button>

          {/* Recent POS Receipts / Demo Receipts */}
          <button
            type="button"
            onClick={() => setIsHistoryOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] text-xs font-semibold text-[#211B25] dark:text-[#E2D4B7] hover:bg-[#F2EBDD] dark:hover:bg-[#251A38] flex items-center gap-1.5 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#8B42C9] dark:text-[#F5D061]" />
            <span>
              {isDemoMode
                ? `Demo Receipts (${activeSalesHistory.length})`
                : `Receipts (${activeSalesHistory.length})`}
            </span>
          </button>

          {/* Refresh live stock */}
          <button
            type="button"
            onClick={() => {
              refreshAllFromSupabase().catch(() => {});
              loadExchangeRateAndSales().catch(() => {});
            }}
            className="p-2 rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] text-[#524858] dark:text-[#C5B9D8] hover:text-[#8B42C9] dark:hover:text-[#F5D061] cursor-pointer"
            title="Refresh live catalogue stock & rate"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Prominent Demo Mode Workspace Banner */}
      {isDemoMode && (
        <div className="rounded-2xl border-2 border-amber-400 dark:border-amber-500/70 bg-amber-50/90 dark:bg-[#241A0B] p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs">
              <p className="font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                DEMO MODE ACTIVE — SIMULATED POS PRESENTATION
              </p>
              <p className="text-amber-800 dark:text-amber-300/90 leading-relaxed">
                Transactions completed here are <strong>100% simulated in memory</strong> (next receipt:{' '}
                <span className="font-mono font-bold">{formatDemoReceiptNumber(demoReceiptCounter)}</span>
                ). Production checkout API, live orders, revenue totals, and database inventory are never modified.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => resetDemoSession({ exitDemo: false })}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#16100A] border border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-[#2D200E] flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear / Reset Demo</span>
            </button>
            <button
              type="button"
              onClick={() => resetDemoSession({ exitDemo: true })}
              className="px-3 py-1.5 rounded-xl bg-amber-900 dark:bg-amber-500 text-white dark:text-[#120D05] text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Exit Demo Mode
            </button>
          </div>
        </div>
      )}

      {/* Scan feedback banner */}
      {scanFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            scanFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/50 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-700/50 text-red-700 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {scanFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium">{scanFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setScanFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tablet / Mobile View Switcher */}
      <div className="grid grid-cols-2 gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePanel('catalog')}
          className={`py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border cursor-pointer ${
            mobilePanel === 'catalog'
              ? 'bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] text-white dark:text-[#0A0710] border-transparent shadow-md'
              : 'bg-white dark:bg-[#120D1B] border-[#E4DDD0] dark:border-[#261B36] text-[#524858] dark:text-[#C5B9D8]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>Products ({filteredProducts.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('cart')}
          className={`py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border cursor-pointer ${
            mobilePanel === 'cart'
              ? 'bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] text-white dark:text-[#0A0710] border-transparent shadow-md'
              : 'bg-white dark:bg-[#120D1B] border-[#E4DDD0] dark:border-[#261B36] text-[#524858] dark:text-[#C5B9D8]'
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          <span>
            Cart ({totals.itemCount}) · {totals.exchangeRateValid ? formatPosAmount(totals.finalTotal, currency) : currency}
          </span>
        </button>
      </div>

      {/* Main 3-Column Desktop POS Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Search, Barcode Scan & Category Navigation */}
        <div
          className={`lg:col-span-3 space-y-4 ${
            mobilePanel === 'cart' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="bg-white dark:bg-[#120D1B] border border-[#E4DDD0] dark:border-[#261B36] rounded-2xl p-4 space-y-3 shadow-xs dark:shadow-none">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#746B78] dark:text-[#9C8EB2] block">
              Search or Scan Barcode
            </label>
            <form
              onSubmit={e => {
                e.preventDefault();
                handleBarcodeOrSkuSubmit(searchQuery);
              }}
              className="relative"
            >
              <Search className="w-4 h-4 text-[#746B78] dark:text-[#8C829B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Name, SKU, or scan barcode..."
                className="w-full pl-9 pr-9 py-2.5 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs text-[#211B25] dark:text-[#F3EFEA] placeholder-[#9B91A1] dark:placeholder-[#6D5D82] focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
            <p className="text-[10px] text-[#746B78] dark:text-[#8C829B] leading-relaxed">
              Press <kbd className="px-1.5 py-0.5 rounded bg-[#F2EBDD] dark:bg-[#221735] font-mono">Enter</kbd> after typing SKU/barcode or scan directly with a handheld barcode scanner.
            </p>

            <label className="flex items-center justify-between pt-2 border-t border-[#E4DDD0] dark:border-[#241933] text-xs text-[#524858] dark:text-[#C5B9D8] cursor-pointer">
              <span>Hide Out-of-Stock Items</span>
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={e => setInStockOnly(e.target.checked)}
                className="rounded text-[#8B42C9] dark:text-[#A855F7]"
              />
            </label>
          </div>

          {/* Categories Rail */}
          <div className="bg-white dark:bg-[#120D1B] border border-[#E4DDD0] dark:border-[#261B36] rounded-2xl p-4 space-y-2.5 shadow-xs dark:shadow-none">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746B78] dark:text-[#9C8EB2]">
              Categories
            </div>
            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`shrink-0 flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#F2EBDD] dark:bg-[#25183B] text-[#8B42C9] dark:text-[#F5D061] font-semibold border border-[#8B42C9]/30 dark:border-[#482E70]'
                    : 'text-[#524858] dark:text-[#C5B9D8] hover:bg-[#FAF8F4] dark:hover:bg-[#181124]'
                }`}
              >
                <span>All Products</span>
                <span className="text-[10px] ml-2 opacity-80">{products.length}</span>
              </button>
              {categories.map(cat => {
                const count = products.filter(p => p.categoryId === cat.id).length;
                const active = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`shrink-0 flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F2EBDD] dark:bg-[#25183B] text-[#8B42C9] dark:text-[#F5D061] font-semibold border border-[#8B42C9]/30 dark:border-[#482E70]'
                        : 'text-[#524858] dark:text-[#C5B9D8] hover:bg-[#FAF8F4] dark:hover:bg-[#181124]'
                    }`}
                  >
                    <span className="truncate">{cat.name}</span>
                    <span className="text-[10px] ml-2 opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* CENTER: Product Selection Grid */}
        <div
          className={`lg:col-span-5 space-y-3 ${
            mobilePanel === 'cart' ? 'hidden lg:block' : 'block'
          }`}
        >
          {filteredProducts.length === 0 ? (
            <div className="bg-white dark:bg-[#120D1B] border border-[#E4DDD0] dark:border-[#261B36] rounded-2xl p-10 text-center space-y-2">
              <Search className="w-8 h-8 text-[#8B42C9] dark:text-[#A855F7] mx-auto opacity-60" />
              <p className="text-sm font-serif font-semibold text-[#211B25] dark:text-[#F3EFEA]">
                No matching products found
              </p>
              <p className="text-xs text-[#746B78] dark:text-[#9C8EB2]">
                Try clearing your search query or switching categories.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-h-[calc(100vh-220px)] overflow-y-auto pr-0.5">
              {filteredProducts.map(product => {
                const hasVariants = Boolean(product.variants && product.variants.length > 0);
                const effectiveStock = getModeEffectiveProductStock(product);
                const outOfStock = !product.isAvailable || effectiveStock <= 0;
                const unitUsd = getUnitPriceUsd(product, null);
                const convertedPrice = convertUsdToPosCurrency(unitUsd, currency, activeRate, activeRoundingStep);

                // Count total units of this product already in cart (for single-SKU indicator)
                const inCartQty = cart
                  .filter(item => item.product.id === product.id)
                  .reduce((sum, i) => sum + i.quantity, 0);

                return (
                  <div
                    key={product.id}
                    className={`bg-white dark:bg-[#120D1B] border rounded-2xl p-3 flex flex-col justify-between transition-all ${
                      outOfStock
                        ? 'border-[#E4DDD0]/60 dark:border-[#221735] opacity-60'
                        : inCartQty > 0
                          ? 'border-[#8B42C9]/60 dark:border-[#A855F7]/70 shadow-sm'
                          : 'border-[#E4DDD0] dark:border-[#261B36] hover:border-[#C99A35]/60 dark:hover:border-[#F5D061]/50'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="relative rounded-xl overflow-hidden bg-[#F2EBDD] dark:bg-[#181124] border border-[#E4DDD0] dark:border-[#2D1E42]">
                        <div className="product-image-container h-36 sm:h-40">
                          <ProductImage
                            src={product.images[0]}
                            alt={product.name}
                          />
                        </div>
                        <span
                          className={`absolute top-2 right-2 z-20 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            outOfStock
                              ? 'bg-red-100 dark:bg-red-950/90 text-red-700 dark:text-red-300'
                              : effectiveStock <= 5
                                ? 'bg-amber-100 dark:bg-amber-950/90 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-100 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {outOfStock ? 'Out of Stock' : `${effectiveStock} in stock`}
                        </span>
                        {inCartQty > 0 && (
                          <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#8B42C9] dark:bg-[#A855F7] text-white">
                            {inCartQty} in cart
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-[#211B25] dark:text-[#F3EFEA] line-clamp-2 leading-snug">
                          {product.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#746B78] dark:text-[#9C8EB2] font-mono">
                          {product.sku && <span>{product.sku}</span>}
                          {product.barcode && (
                            <span className="px-1.5 py-0.2 rounded bg-[#FAF8F4] dark:bg-[#1C142B] border border-[#E4DDD0] dark:border-[#34244C]">
                              {product.barcode}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 mt-2 border-t border-[#E4DDD0]/70 dark:border-[#241933] flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-serif font-bold text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                          {convertedPrice !== null
                            ? formatPosAmount(convertedPrice, currency)
                            : 'Rate Needed'}
                        </p>
                        {currency === 'LRD' && (
                          <p className="text-[10px] text-[#746B78] dark:text-[#8C829B] tabular-nums">
                            Base: {formatPosAmount(unitUsd, 'USD')}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={
                          outOfStock || (!hasVariants && inCartQty >= effectiveStock)
                        }
                        onClick={() => handleCardProductClick(product)}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] text-white dark:text-[#0A0710] font-semibold text-[11px] flex items-center gap-1 shadow-xs hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{hasVariants ? 'Select' : 'Add'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT: Shopping Cart & Payment Summary */}
        <div
          className={`lg:col-span-4 ${
            mobilePanel === 'catalog' ? 'hidden lg:block' : 'block'
          }`}
        >
          <form
            onSubmit={handleCompleteSale}
            className="bg-white dark:bg-[#120D1B] border border-[#E4DDD0] dark:border-[#261B36] rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs dark:shadow-none sticky top-20"
          >
            {/* Header + Currency Toggle */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4DDD0] dark:border-[#241933]">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-[#8B42C9] dark:text-[#F5D061]" />
                <h2 className="text-base font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                  Current Sale
                </h2>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-[10px] text-red-600 dark:text-red-400 hover:underline ml-1 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Currency Switcher: USD vs LRD */}
              <div className="inline-flex rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] p-0.5 border border-[#E4DDD0] dark:border-[#34244C]">
                {(['USD', 'LRD'] as PosCurrency[]).map(curr => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => handleSwitchCurrency(curr)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      currency === curr
                        ? 'bg-[#8B42C9] dark:bg-[#A855F7] text-white'
                        : 'text-[#524858] dark:text-[#9C8EB2] hover:text-[#211B25] dark:hover:text-[#F3EFEA]'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>

            {/* Unconfigured Exchange Rate Guard */}
            {currency === 'LRD' && !totals.exchangeRateValid && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700/60 text-red-700 dark:text-red-200 text-xs space-y-1.5">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    No official USD → LRD exchange rate is configured. LRD checkout is locked until a Super Admin sets the active rate.
                  </span>
                </div>
                {isSuperAdmin && onOpenSettingsTab && (
                  <button
                    type="button"
                    onClick={onOpenSettingsTab}
                    className="inline-flex items-center gap-1 font-semibold underline text-[11px] cursor-pointer"
                  >
                    <SettingsIcon className="w-3 h-3" />
                    <span>Configure Exchange Rate in Business Settings →</span>
                  </button>
                )}
              </div>
            )}

            {/* Cart Items List */}
            {cart.length === 0 ? (
              <div className="py-8 text-center space-y-1.5 border border-dashed border-[#E4DDD0] dark:border-[#2E2044] rounded-xl bg-[#FAF8F4]/50 dark:bg-[#0D0914]">
                <Barcode className="w-6 h-6 text-[#8B42C9] dark:text-[#A855F7] mx-auto opacity-50" />
                <p className="text-xs font-medium text-[#524858] dark:text-[#C5B9D8]">
                  POS cart is empty
                </p>
                <p className="text-[11px] text-[#746B78] dark:text-[#8C829B]">
                  Scan a barcode or tap a product to begin checkout.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E4DDD0] dark:divide-[#241933] max-h-56 overflow-y-auto pr-1">
                {cart.map(item => {
                  const variantId = item.selectedVariant?.id || null;
                  const maxStock = getModeAvailableStock(item.product, item.selectedVariant);
                  const unitUsd = getUnitPriceUsd(item.product, item.selectedVariant);
                  const unitConverted = convertUsdToPosCurrency(unitUsd, currency, activeRate, activeRoundingStep);
                  const lineTotal =
                    unitConverted !== null ? roundCurrency(unitConverted * item.quantity) : null;

                  return (
                    <div
                      key={`${item.product.id}-${variantId || 'base'}`}
                      className="py-2.5 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-[#211B25] dark:text-[#F3EFEA] truncate">
                          {item.product.name}
                        </p>
                        {item.selectedVariant && (
                          <p className="text-[10px] text-[#8B42C9] dark:text-[#C084FC]">
                            {item.selectedVariant.variantName}: {item.selectedVariant.variantValue}
                          </p>
                        )}
                        <p className="text-[10px] text-[#746B78] dark:text-[#8C829B] tabular-nums">
                          {unitConverted !== null
                            ? `${formatPosAmount(unitConverted, currency)} each`
                            : 'Rate unset'}{' '}
                          · Stock: {maxStock}
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <div className="flex items-center gap-1 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-lg px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateCartItemQuantity(item.product.id, variantId, item.quantity - 1)
                            }
                            className="p-0.5 text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-6 text-center font-semibold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={item.quantity >= maxStock}
                            onClick={() =>
                              updateCartItemQuantity(item.product.id, variantId, item.quantity + 1)
                            }
                            className="p-0.5 text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] disabled:opacity-30 cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCartItem(item.product.id, variantId)}
                            className="p-0.5 ml-1 text-red-500 hover:text-red-600 cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="font-semibold text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                          {lineTotal !== null ? formatPosAmount(lineTotal, currency) : '—'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Approved Discount */}
            <div className="pt-2 border-t border-[#E4DDD0] dark:border-[#241933] space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-[#746B78] dark:text-[#9C8EB2] flex items-center gap-1">
                    <Tag className="w-3 h-3" />
                    <span>Discount ({currency})</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountInput}
                    onChange={e => {
                      setDiscountInput(e.target.value);
                      setClientRequestId(generatePosClientRequestId());
                    }}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs tabular-nums focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-[#746B78] dark:text-[#9C8EB2] block">
                    Discount Note
                  </label>
                  <input
                    type="text"
                    value={discountReason}
                    onChange={e => setDiscountReason(e.target.value)}
                    placeholder="VIP / Promo reason"
                    className="w-full px-3 py-1.5 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                  />
                </div>
              </div>

              {/* Optional Walk-In Customer Info */}
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  placeholder="Customer name (optional)"
                  className="w-full px-3 py-1.5 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                />
                <input
                  type="text"
                  value={customerPhone}
                  onChange={e => setCustomerPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="w-full px-3 py-1.5 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                />
              </div>
            </div>

            {/* Financial Totals */}
            <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#171022] border border-[#E4DDD0] dark:border-[#2D1E42] space-y-1.5 text-xs">
              <div className="flex justify-between text-[#524858] dark:text-[#C5B9D8]">
                <span>Subtotal ({totals.itemCount} items)</span>
                <span className="tabular-nums font-medium">
                  {totals.exchangeRateValid ? formatPosAmount(totals.subtotal, currency) : '—'}
                </span>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Approved Discount</span>
                  <span className="tabular-nums font-medium">
                    -{formatPosAmount(totals.discount, currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1.5 border-t border-[#E4DDD0] dark:border-[#2D1E42]">
                <span className="font-semibold text-[#211B25] dark:text-[#F3EFEA]">
                  Final Total ({currency})
                </span>
                <span className="text-xl font-serif font-bold text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                  {totals.exchangeRateValid ? formatPosAmount(totals.finalTotal, currency) : '—'}
                </span>
              </div>
              {currency === 'LRD' && activeRate && (
                <p className="text-[10px] text-[#746B78] dark:text-[#8C829B] text-right tabular-nums">
                  FX Rate Snapshot: 1 USD = {activeRate.toLocaleString()} LRD · Nearest L${activeRoundingStep}
                </p>
              )}
            </div>

            {/* Payment Method */}
            <div className="space-y-2">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-[#746B78] dark:text-[#9C8EB2] block">
                Payment Method
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SUPPORTED_POS_PAYMENT_METHODS.map(method => {
                  const Icon = getPaymentIcon(method);
                  const active = paymentMethod === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(method);
                        setCheckoutError(null);
                        setClientRequestId(generatePosClientRequestId());
                      }}
                      className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#F2EBDD] dark:bg-[#25183B] border-[#8B42C9] dark:border-[#F5D061] text-[#8B42C9] dark:text-[#F5D061]'
                          : 'bg-[#FAF8F4] dark:bg-[#1A1227] border-[#E4DDD0] dark:border-[#34244C] text-[#524858] dark:text-[#C5B9D8]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{method}</span>
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'Cash' ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#524858] dark:text-[#C5B9D8]">
                      Cash Received ({currency})
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {quickTenderAmounts.map(preset => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setAmountTenderedInput(preset.value.toFixed(2));
                            setClientRequestId(generatePosClientRequestId());
                          }}
                          className="px-2 py-0.5 rounded bg-[#F2EBDD] dark:bg-[#25183B] text-[10px] font-semibold text-[#8B42C9] dark:text-[#F5D061] hover:opacity-85 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={amountTenderedInput}
                    onChange={e => {
                      setAmountTenderedInput(e.target.value);
                      setClientRequestId(generatePosClientRequestId());
                    }}
                    placeholder={`Enter cash amount in ${currency}`}
                    className="w-full px-3 py-2 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-sm font-semibold tabular-nums focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                  />
                  <div className="flex items-center justify-between text-xs px-1">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">Change Due:</span>
                    <span
                      className={`font-bold tabular-nums ${
                        totals.tenderedSufficient
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {totals.tenderedSufficient
                        ? formatPosAmount(totals.changeDue, currency)
                        : cart.length > 0
                          ? `Short ${formatPosAmount(Math.max(0, totals.finalTotal - amountTenderedNumber), currency)}`
                          : formatPosAmount(0, currency)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Recorded as <strong>Pending Verification</strong> until confirmed by your {paymentMethod} provider or statement.
                    </span>
                  </div>
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={e => setPaymentReference(e.target.value)}
                    placeholder={`${paymentMethod} Transaction / Auth Reference`}
                    className="w-full px-3 py-2 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs focus:outline-none focus:border-[#8B42C9] dark:focus:border-[#A855F7]"
                  />
                </div>
              )}
            </div>

            {checkoutError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700/60 text-red-700 dark:text-red-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={
                isSubmitting ||
                cart.length === 0 ||
                !totals.exchangeRateValid ||
                (paymentMethod === 'Cash' && !totals.tenderedSufficient)
              }
              className={`w-full py-3 px-4 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                isDemoMode
                  ? 'bg-gradient-to-r from-amber-500 to-purple-600 text-white'
                  : 'bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] text-white dark:text-[#0A0710]'
              }`}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Recording POS Sale...</span>
                </>
              ) : (
                <>
                  {isDemoMode ? <FlaskConical className="w-4 h-4" /> : <Receipt className="w-4 h-4" />}
                  <span>
                    {isDemoMode ? 'Simulate Demo Sale · ' : 'Complete Sale · '}
                    {totals.exchangeRateValid ? formatPosAmount(totals.finalTotal, currency) : currency}
                  </span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* VARIANT PICKER MODAL */}
      {variantModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setVariantModalProduct(null)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-[#120D1B] rounded-2xl border border-[#E4DDD0] dark:border-[#3B2D54] p-5 space-y-4 z-10 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E4DDD0] dark:border-[#241933] pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-[#8B42C9] dark:text-[#A855F7] font-semibold">
                  Select Option
                </p>
                <h3 className="text-base font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                  {variantModalProduct.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setVariantModalProduct(null)}
                className="text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(variantModalProduct.variants || []).map(v => {
                const avail = getModeAvailableStock(variantModalProduct, v);
                const priceUsd = getUnitPriceUsd(variantModalProduct, v);
                const priceConverted = convertUsdToPosCurrency(priceUsd, currency, activeRate, activeRoundingStep);

                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={avail <= 0}
                    onClick={() => {
                      addProductToCart(variantModalProduct, v, 1);
                      setVariantModalProduct(null);
                    }}
                    className="w-full p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#171022] border border-[#E4DDD0] dark:border-[#2D1E42] hover:border-[#8B42C9] dark:hover:border-[#F5D061] flex items-center justify-between text-left text-xs disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <div>
                      <p className="font-semibold text-[#211B25] dark:text-[#F3EFEA]">
                        {v.variantName}: {v.variantValue}
                      </p>
                      <p className="text-[10px] text-[#746B78] dark:text-[#9C8EB2]">
                        {avail > 0 ? `${avail} in stock` : 'Out of stock'}
                        {v.barcode ? ` · Barcode: ${v.barcode}` : ''}
                      </p>
                    </div>
                    <span className="font-serif font-bold text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                      {priceConverted !== null
                        ? formatPosAmount(priceConverted, currency)
                        : formatPosAmount(priceUsd, 'USD')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* PRE-CHECKOUT DEMO CONFIRMATION WARNING MODAL */}
      {isDemoMode && isDemoConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setIsDemoConfirmOpen(false)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-[#120D1B] rounded-3xl border-2 border-amber-400 dark:border-amber-500 p-6 space-y-4 z-10 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-2 border-b border-[#E4DDD0] dark:border-[#241933] pb-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 text-[10px] font-bold uppercase tracking-wider border border-amber-300 dark:border-amber-600">
                  <FlaskConical className="w-3 h-3" />
                  DEMO TRANSACTION — NOT A REAL SALE
                </span>
                <h3 className="text-base font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                  Confirm Simulated Demo Sale
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDemoConfirmOpen(false)}
                className="text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 text-amber-900 dark:text-amber-200 leading-relaxed">
              This will generate demo receipt{' '}
              <strong className="font-mono">{formatDemoReceiptNumber(demoReceiptCounter)}</strong> strictly
              in browser memory. It will <strong>not</strong> call the production checkout endpoint, record
              live revenue, or alter live Supabase inventory.
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#171022] border border-[#E4DDD0] dark:border-[#2D1E42] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#746B78] dark:text-[#9C8EB2]">Customer</span>
                <span className="font-semibold">{customerName.trim() || 'Walk-in Demo Customer'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#746B78] dark:text-[#9C8EB2]">Items</span>
                <span className="font-semibold">{totals.itemCount} unit(s)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#746B78] dark:text-[#9C8EB2]">Payment Method</span>
                <span className="font-semibold">{paymentMethod}</span>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount</span>
                  <span className="tabular-nums">-{formatPosAmount(totals.discount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-[#E4DDD0] dark:border-[#2D1E42] font-bold text-sm">
                <span>Simulated Total</span>
                <span className="font-serif text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                  {formatPosAmount(totals.finalTotal, currency)}
                </span>
              </div>
              {paymentMethod === 'Cash' && totals.changeDue > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Simulated Change Due</span>
                  <span className="tabular-nums">{formatPosAmount(totals.changeDue, currency)}</span>
                </div>
              )}
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsDemoConfirmOpen(false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeSimulatedDemoSale}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-purple-600 text-white font-bold shadow-md cursor-pointer"
              >
                Generate Demo Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTABLE RECEIPT MODAL (LIVE OR ISOLATED DEMO) */}
      {activeReceipt && (() => {
        const isDemoReceipt =
          isDemoMode || Boolean(activeReceipt.orderReference?.startsWith('DEMO-POS-'));
        const closeReceiptModal = () => {
          if (isDemoMode) {
            setCompletedDemoReceipt(null);
          } else {
            setCompletedReceipt(null);
          }
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-black/80 backdrop-blur-sm no-print"
              onClick={closeReceiptModal}
            />
            <div className="relative w-full max-w-md bg-white dark:bg-[#120D1B] rounded-3xl border border-[#E4DDD0] dark:border-[#3B2D54] p-6 space-y-4 max-h-[90vh] overflow-y-auto z-10 shadow-2xl">
              <div className="flex items-center justify-between no-print">
                <div
                  className={`flex items-center gap-2 ${
                    activeReceipt.orderStatus === 'Voided' || activeReceipt.orderStatus === 'Refunded'
                      ? 'text-red-600 dark:text-red-400'
                      : isDemoReceipt
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {activeReceipt.orderStatus === 'Voided' || activeReceipt.orderStatus === 'Refunded' ? (
                    <Ban className="w-5 h-5" />
                  ) : isDemoReceipt ? (
                    <FlaskConical className="w-5 h-5" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5" />
                  )}
                  <span className="text-sm font-semibold">
                    {activeReceipt.orderStatus === 'Voided'
                      ? isDemoReceipt
                        ? 'Demo Sale Voided'
                        : 'POS Sale Voided'
                      : activeReceipt.orderStatus === 'Refunded'
                        ? isDemoReceipt
                          ? 'Demo Sale Refunded'
                          : 'POS Sale Refunded'
                        : isDemoReceipt
                          ? 'Demo Sale Completed (Simulated)'
                          : 'POS Sale Recorded'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closeReceiptModal}
                  className="text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {voidError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700/60 text-red-700 dark:text-red-200 text-xs flex items-start gap-2 no-print">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{voidError}</span>
                </div>
              )}

              {/* Receipt Document (targeted for @media print) */}
              <div
                id="novaluxe-pos-receipt"
                className="bg-[#FAF8F4] dark:bg-[#0D0914] border border-[#E4DDD0] dark:border-[#2D1E42] rounded-2xl p-5 space-y-4 text-xs text-[#211B25] dark:text-[#F3EFEA]"
              >
                {isDemoReceipt && (
                  <div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/70 border-2 border-dashed border-amber-500 text-amber-950 dark:text-amber-100 text-center space-y-0.5">
                    <p className="font-extrabold uppercase tracking-wider text-[11px]">
                      DEMO TRANSACTION — NOT A REAL SALE
                    </p>
                    <p className="text-[10px]">
                      Simulated Demonstration Receipt · No Live Payment or Stock Deduction
                    </p>
                  </div>
                )}

                {(activeReceipt.orderStatus === 'Voided' || activeReceipt.orderStatus === 'Refunded') && (
                  <div className="p-2.5 rounded-xl bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-red-800/60 text-red-800 dark:text-red-200 text-center space-y-0.5">
                    <p className="font-bold uppercase tracking-wider text-[11px]">
                      {activeReceipt.orderStatus} RECEIPT —{' '}
                      {isDemoReceipt ? 'DEMO STOCK RESTORED' : 'STOCK RESTORED'}
                    </p>
                    {activeReceipt.voidReason && (
                      <p className="text-[10px]">Reason: {activeReceipt.voidReason}</p>
                    )}
                  </div>
                )}

                <div className="text-center space-y-1 border-b border-dashed border-[#D4CBB8] dark:border-[#34244C] pb-3">
                  <h3 className="text-lg font-serif font-bold tracking-wide">
                    {settings.businessName || 'NOVALUXE by Sennel'}
                  </h3>
                  <p className="text-[11px] text-[#746B78] dark:text-[#9C8EB2]">
                    {settings.location}
                  </p>
                  <p className="text-[11px] text-[#746B78] dark:text-[#9C8EB2]">
                    {settings.phoneNumbers?.join(' · ') || settings.whatsapp}
                  </p>
                </div>

                <div className="space-y-1 text-[11px] border-b border-dashed border-[#D4CBB8] dark:border-[#34244C] pb-3">
                  <div className="flex justify-between">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">
                      {isDemoReceipt ? 'Demo Receipt No:' : 'Receipt No:'}
                    </span>
                    <span className="font-mono font-bold text-[#9E751C] dark:text-[#F5D061]">
                      {activeReceipt.orderReference}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">Date:</span>
                    <span>{new Date(activeReceipt.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">Cashier:</span>
                    <span>{activeReceipt.staffName || activeReceipt.staffEmail || 'Store Staff'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">Customer:</span>
                    <span>
                      {activeReceipt.customerName}
                      {activeReceipt.customerPhone ? ` (${activeReceipt.customerPhone})` : ''}
                    </span>
                  </div>
                </div>

                {/* Line Items */}
                <div className="space-y-2 border-b border-dashed border-[#D4CBB8] dark:border-[#34244C] pb-3">
                  {activeReceipt.items.map((item, idx) => (
                    <div key={item.id || idx} className="flex justify-between gap-2 text-[11px]">
                      <div>
                        <p className="font-semibold">{item.productName}</p>
                        {item.selectedVariant && (
                          <p className="text-[10px] text-[#746B78] dark:text-[#9C8EB2]">
                            {item.selectedVariant}
                          </p>
                        )}
                        <p className="text-[10px] text-[#746B78] dark:text-[#9C8EB2] tabular-nums">
                          {item.quantity} × {formatPosAmount(item.unitPrice, activeReceipt.currency)}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums shrink-0">
                        {formatPosAmount(item.subtotal, activeReceipt.currency)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Totals & Payment */}
                <div className="space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#746B78] dark:text-[#9C8EB2]">Subtotal</span>
                    <span className="tabular-nums">
                      {formatPosAmount(activeReceipt.subtotal, activeReceipt.currency)}
                    </span>
                  </div>
                  {Number(activeReceipt.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>
                        Discount
                        {activeReceipt.discountReason ? ` (${activeReceipt.discountReason})` : ''}
                      </span>
                      <span className="tabular-nums">
                        -{formatPosAmount(Number(activeReceipt.discountAmount), activeReceipt.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold pt-1 border-t border-[#E4DDD0] dark:border-[#2D1E42]">
                    <span>Total ({activeReceipt.currency})</span>
                    <span className="font-serif text-[#9E751C] dark:text-[#F5D061] tabular-nums">
                      {formatPosAmount(activeReceipt.totalAmount, activeReceipt.currency)}
                    </span>
                  </div>

                  {activeReceipt.exchangeRateLrd && (
                    <div className="flex justify-between text-[10px] text-[#746B78] dark:text-[#9C8EB2]">
                      <span>Exchange Rate Snapshot</span>
                      <span className="tabular-nums">
                        1 USD = {Number(activeReceipt.exchangeRateLrd).toLocaleString()} LRD
                        {activeReceipt.lrdRoundingStep ? ` (L$${activeReceipt.lrdRoundingStep})` : ''}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-dashed border-[#D4CBB8] dark:border-[#34244C] space-y-1">
                    <div className="flex justify-between">
                      <span className="text-[#746B78] dark:text-[#9C8EB2]">Payment Method</span>
                      <span className="font-semibold">{activeReceipt.paymentMethod || 'Cash'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#746B78] dark:text-[#9C8EB2]">Payment Status</span>
                      <span
                        className={`font-semibold ${
                          activeReceipt.paymentStatus === 'Paid'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {activeReceipt.paymentStatus}
                        {isDemoReceipt ? ' (Demo)' : ''}
                      </span>
                    </div>
                    {activeReceipt.paymentReference && (
                      <div className="flex justify-between">
                        <span className="text-[#746B78] dark:text-[#9C8EB2]">Reference</span>
                        <span className="font-mono">{activeReceipt.paymentReference}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[#746B78] dark:text-[#9C8EB2]">Amount Received</span>
                      <span className="tabular-nums">
                        {formatPosAmount(
                          Number(activeReceipt.amountTendered ?? activeReceipt.totalAmount),
                          activeReceipt.currency
                        )}
                      </span>
                    </div>
                    {Number(activeReceipt.changeDue || 0) > 0 && (
                      <div className="flex justify-between font-semibold">
                        <span>Change Due</span>
                        <span className="tabular-nums">
                          {formatPosAmount(Number(activeReceipt.changeDue), activeReceipt.currency)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-center text-[10px] text-[#746B78] dark:text-[#9C8EB2] pt-2 border-t border-dashed border-[#D4CBB8] dark:border-[#34244C]">
                  {isDemoReceipt
                    ? 'DEMO TRANSACTION — NOT A REAL SALE · NOVALUXE Client Preview'
                    : 'Thank you for shopping with NOVALUXE by Sennel!'}
                </p>
              </div>

              {canSuperviseSales &&
                activeReceipt.orderStatus !== 'Voided' &&
                activeReceipt.orderStatus !== 'Refunded' &&
                activeReceipt.orderStatus !== 'Cancelled' && (
                  <div className="flex flex-wrap gap-2 no-print pt-1">
                    {activeReceipt.paymentStatus !== 'Paid' && (
                      <button
                        type="button"
                        disabled={isVerifyingPayment}
                        onClick={() => handleVerifyPosPayment(activeReceipt)}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {isVerifyingPayment
                            ? 'Verifying...'
                            : isDemoReceipt
                              ? 'Simulate Payment Verify'
                              : 'Verify External Payment'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setVoidError(null);
                        setVoidReasonInput('');
                        setVoidModalTarget({ order: activeReceipt, action: 'void' });
                      }}
                      className="py-2 px-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 text-red-700 dark:text-red-300 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{isDemoReceipt ? 'Demo Void' : 'Void Sale'}</span>
                    </button>
                    {activeReceipt.paymentStatus === 'Paid' && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidError(null);
                          setVoidReasonInput('');
                          setVoidModalTarget({ order: activeReceipt, action: 'refund' });
                        }}
                        className="py-2 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300 font-semibold text-[11px] cursor-pointer"
                      >
                        {isDemoReceipt ? 'Demo Refund' : 'Issue Refund'}
                      </button>
                    )}
                  </div>
                )}

              <div className="flex gap-2.5 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] text-white dark:text-[#0A0710] font-semibold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={closeReceiptModal}
                  className="py-2.5 px-4 rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] text-xs font-semibold cursor-pointer"
                >
                  {isDemoReceipt ? 'New Demo Sale' : 'New Sale'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SUPERVISOR VOID / REFUND REASON MODAL */}
      {voidModalTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setVoidModalTarget(null)}
          />
          <form
            onSubmit={handleSubmitVoidOrRefund}
            className="relative w-full max-w-md bg-white dark:bg-[#120D1B] rounded-3xl border border-red-300 dark:border-red-800/60 p-6 space-y-4 z-10 shadow-2xl text-xs"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E4DDD0] dark:border-[#241933] pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider font-bold text-red-600 dark:text-red-400">
                  {isDemoMode ? 'Demo Simulation Stock Restoration' : 'Audited POS Stock Restoration'}
                </p>
                <h3 className="text-base font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                  {voidModalTarget.action === 'refund' ? 'Issue Refund' : 'Void POS Receipt'} ·{' '}
                  {voidModalTarget.order.orderReference}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setVoidModalTarget(null)}
                className="text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-[#524858] dark:text-[#C5B9D8] leading-relaxed">
              {isDemoMode ? (
                <>
                  This simulated action marks demo receipt{' '}
                  <strong>{voidModalTarget.order.orderReference}</strong> as{' '}
                  <strong>{voidModalTarget.action === 'refund' ? 'Refunded' : 'Voided'}</strong> and
                  restores demo session item counts in memory only.
                </>
              ) : (
                <>
                  This action marks receipt <strong>{voidModalTarget.order.orderReference}</strong> as{' '}
                  <strong>{voidModalTarget.action === 'refund' ? 'Refunded' : 'Voided'}</strong>,
                  atomically restores item quantities to live inventory, and writes an immutable audit trail entry.
                </>
              )}
            </p>

            <div className="space-y-1.5">
              <label className="font-semibold text-[#524858] dark:text-[#C5B9D8] block">
                Mandatory Audit Reason *
              </label>
              <textarea
                rows={3}
                required
                minLength={3}
                maxLength={300}
                value={voidReasonInput}
                onChange={e => setVoidReasonInput(e.target.value)}
                placeholder="e.g., Customer returned sealed item, incorrect ring-up..."
                className="w-full px-3 py-2 bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] rounded-xl text-xs focus:outline-none focus:border-red-500"
              />
            </div>

            {voidError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700/60 text-red-700 dark:text-red-200 text-xs">
                {voidError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4DDD0] dark:border-[#241933]">
              <button
                type="button"
                onClick={() => setVoidModalTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessingVoid || voidReasonInput.trim().length < 3}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {isProcessingVoid
                  ? 'Restoring Stock...'
                  : voidModalTarget.action === 'refund'
                    ? 'Confirm Refund & Restore Stock'
                    : 'Confirm Void & Restore Stock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RECENT POS SALES MODAL (LIVE OR ISOLATED DEMO) */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setIsHistoryOpen(false)}
          />
          <div className="relative w-full max-w-2xl bg-white dark:bg-[#120D1B] rounded-3xl border border-[#E4DDD0] dark:border-[#3B2D54] p-6 space-y-4 max-h-[85vh] overflow-y-auto z-10 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[#E4DDD0] dark:border-[#241933] pb-3">
              <div>
                <h3 className="text-lg font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
                  {isDemoMode ? 'Demo POS Receipts (Simulated Only)' : 'Recent Physical POS Receipts'}
                </h3>
                {isDemoMode && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Isolated demo session history — excluded from real POS receipts and revenue totals.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isDemoMode && activeSalesHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => resetDemoSession({ exitDemo: false })}
                    className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Demo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsHistoryOpen(false)}
                  className="text-[#746B78] hover:text-[#211B25] dark:hover:text-[#F3EFEA] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {activeSalesHistory.length === 0 ? (
              <p className="text-xs text-[#746B78] dark:text-[#9C8EB2] py-8 text-center">
                {isDemoMode
                  ? 'No simulated demo sales completed yet in this session.'
                  : 'No physical POS sales recorded yet.'}
              </p>
            ) : (
              <div className="divide-y divide-[#E4DDD0] dark:divide-[#241933]">
                {activeSalesHistory.map(sale => {
                  const isVoidedOrRefunded =
                    sale.orderStatus === 'Voided' || sale.orderStatus === 'Refunded';
                  return (
                    <div
                      key={sale.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-mono font-bold text-[#9E751C] dark:text-[#F5D061]">
                            {sale.orderReference}
                          </p>
                          {isDemoMode && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-bold uppercase">
                              DEMO
                            </span>
                          )}
                          {isVoidedOrRefunded && (
                            <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] font-bold uppercase">
                              {sale.orderStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-[#524858] dark:text-[#C5B9D8]">
                          {sale.customerName} · {sale.paymentMethod || 'Cash'} ·{' '}
                          <span
                            className={
                              sale.paymentStatus === 'Paid'
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-amber-600 dark:text-amber-400 font-semibold'
                            }
                          >
                            {sale.paymentStatus}
                          </span>
                        </p>
                        <p className="text-[10px] text-[#746B78] dark:text-[#8C829B]">
                          {new Date(sale.createdAt).toLocaleString()} · Cashier:{' '}
                          {sale.staffName || sale.staffEmail || 'Staff'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-serif font-bold text-sm tabular-nums ${
                            isVoidedOrRefunded ? 'line-through opacity-55' : ''
                          }`}
                        >
                          {formatPosAmount(sale.totalAmount, sale.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsHistoryOpen(false);
                            setVoidError(null);
                            if (isDemoMode) {
                              setCompletedDemoReceipt(sale);
                            } else {
                              setCompletedReceipt(sale);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#FAF8F4] dark:bg-[#1A1227] border border-[#E4DDD0] dark:border-[#34244C] text-[11px] font-semibold hover:bg-[#F2EBDD] dark:hover:bg-[#251A38] flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Receipt</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
