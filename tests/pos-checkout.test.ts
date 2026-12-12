import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'http';
import {
  buildCustomerDirectory,
  calculatePaidRevenueBreakdown,
  calculatePosCartTotals,
  convertUsdToPosCurrency,
  filterPosProducts,
  findProductByScanCode,
  formatPosAmount,
  getAvailableStock,
  getEffectiveProductStock,
  getUnitPriceUsd,
  roundLrdAmount
} from '../src/lib/posUtils.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  CATALOG_ADMIN_ROLES,
  requireIndividualStaffAuth,
  verifyAdminRequest
} from '../api/_lib/adminAuth.js';
import { processPosCheckout } from '../api/pos/checkout.js';
import { processPosExchangeRate } from '../api/pos/exchange-rate.js';
import { processPosVoid } from '../api/pos/void.js';
import { processAdminPersist } from '../api/admin/persist.js';
import { processSignedStorageRequest } from '../api/admin/storage-sign.js';
import { processAdminLogin } from '../api/admin/login.js';
import type { Order, Product } from '../src/types/index.js';

const TEST_RATE_LIMIT_SALT = 'novaluxe-pos-test-rate-limit-salt-2026!';
const TEST_ENV: Record<string, string | undefined> = {
  RATE_LIMIT_SALT: TEST_RATE_LIMIT_SALT,
  SUPABASE_URL: 'https://test-project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-00000000000000000000',
  VITE_SUPABASE_ANON_KEY: 'test-anon-key-00000000000000000000'
};

// Structurally valid 3-segment Supabase Auth JWT test tokens (validated via mocked /auth/v1/user)
const FAKE_CASHIER_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWNhc2hpZXItMSJ9.sig-cashier';
const FAKE_MANAGER_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLW1hbmFnZXItMSJ9.sig-manager';
const FAKE_CLERK_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWNsZXJrLTEifQ.sig-clerk';
const FAKE_SUPER_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLXN1cGVyLTEifQ.sig-super';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Avalon Eclat Luxury Radiance Serum',
    slug: 'avalon-eclat-serum',
    description: 'Vitamin C radiance serum',
    price: 25.0,
    currency: 'USD',
    categoryId: 'cat-skincare',
    sku: 'NVL-SER-01',
    barcode: '6001234567890',
    stockQuantity: 10,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: false,
    isBestSeller: true,
    brand: 'Avalon',
    images: ['/images/products/avalon_eclat.jpg'],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    name: 'Supreme White 24K Gold Body Lotion',
    slug: 'supreme-white-24k',
    description: 'Nourishing body lotion',
    price: 30.0,
    currency: 'USD',
    categoryId: 'cat-body',
    sku: 'NVL-LOT-02',
    barcode: '6009998887776',
    stockQuantity: 8, // intentionally stale vs variants sum (0 + 4 = 4)
    isAvailable: true,
    isFeatured: false,
    isNewArrival: true,
    isBestSeller: false,
    brand: 'Supreme White',
    images: ['/images/products/supreme_white.jpg'],
    variants: [
      {
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        productId: '22222222-2222-2222-2222-222222222222',
        variantName: 'Size',
        variantValue: '250ml',
        priceAdjustment: -5.0,
        stockQuantity: 0,
        sku: 'NVL-LOT-02-250',
        barcode: '6009998887771'
      },
      {
        id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        productId: '22222222-2222-2222-2222-222222222222',
        variantName: 'Size',
        variantValue: '500ml',
        priceAdjustment: 10.0,
        stockQuantity: 4,
        sku: 'NVL-LOT-02-500',
        barcode: '6009998887772'
      }
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Out of Stock Cleanser',
    slug: 'out-of-stock-cleanser',
    description: 'Sold out item',
    price: 15.0,
    currency: 'USD',
    categoryId: 'cat-skincare',
    sku: 'NVL-CLN-03',
    barcode: '6001112223334',
    stockQuantity: 0,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    images: ['/images/products/avalon_eclat.jpg'],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
];

function createMockReq(options: {
  method: string;
  body?: any;
  authToken?: string;
}): IncomingMessage & { body?: any } {
  return {
    method: options.method,
    headers: options.authToken ? { authorization: `Bearer ${options.authToken}` } : {},
    body: options.body
  } as unknown as IncomingMessage & { body?: any };
}

function makeJwtAuthRouter(
  staffProfiles: Record<string, { id: string; email: string; role: string; is_active: boolean; full_name?: string }>,
  onOtherFetch?: (url: string, init?: RequestInit) => Promise<Response> | Response
): typeof globalThis.fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const authHdr = String((init?.headers as any)?.Authorization || (init?.headers as any)?.authorization || '');
    const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7) : '';

    if (url.endsWith('/auth/v1/user')) {
      const profile = staffProfiles[bearer];
      if (!profile) {
        return new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          id: profile.id,
          email: profile.email,
          user_metadata: { full_name: profile.full_name || profile.email }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/rest/v1/admin_profiles')) {
      const profile = staffProfiles[bearer];
      if (!profile) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify([
          {
            role: profile.role,
            email: profile.email,
            full_name: profile.full_name || profile.email,
            is_active: profile.is_active
          }
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (onOtherFetch) {
      return await onOtherFetch(url, init);
    }

    return new Response(JSON.stringify({ error: `Unmocked URL: ${url}` }), { status: 500 });
  }) as typeof globalThis.fetch;
}

const DEFAULT_STAFF: Record<string, { id: string; email: string; role: string; is_active: boolean; full_name: string }> = {
  [FAKE_CASHIER_JWT]: {
    id: '00000000-0000-0000-0000-00000000c001',
    email: 'cashier1@novaluxe.com',
    role: 'cashier',
    is_active: true,
    full_name: 'Monrovia Cashier'
  },
  [FAKE_MANAGER_JWT]: {
    id: '00000000-0000-0000-0000-00000000b001',
    email: 'manager@novaluxe.com',
    role: 'manager',
    is_active: true,
    full_name: 'Floor Manager'
  },
  [FAKE_CLERK_JWT]: {
    id: '00000000-0000-0000-0000-00000000d001',
    email: 'clerk@novaluxe.com',
    role: 'inventory_clerk',
    is_active: true,
    full_name: 'Stock Clerk'
  },
  [FAKE_SUPER_JWT]: {
    id: '00000000-0000-0000-0000-00000000a001',
    email: 'sennel@novaluxe.com',
    role: 'super_admin',
    is_active: true,
    full_name: 'Sennel Super Admin'
  }
};

test('Product search and barcode/SKU matching resolve parent & variant codes accurately', () => {
  const byName = filterPosProducts(SAMPLE_PRODUCTS, {
    searchQuery: 'avalon',
    categoryId: 'all'
  });
  assert.equal(byName.length, 1);
  assert.equal(byName[0].sku, 'NVL-SER-01');

  const byVariantBarcode = filterPosProducts(SAMPLE_PRODUCTS, {
    searchQuery: '6009998887772',
    categoryId: 'cat-body'
  });
  assert.equal(byVariantBarcode.length, 1);
  assert.equal(byVariantBarcode[0].id, '22222222-2222-2222-2222-222222222222');

  const inStockOnly = filterPosProducts(SAMPLE_PRODUCTS, {
    searchQuery: '',
    categoryId: 'cat-skincare',
    inStockOnly: true
  });
  assert.equal(inStockOnly.length, 1);

  const scanVariant = findProductByScanCode(SAMPLE_PRODUCTS, ' 6009998887772 ');
  assert.ok(scanVariant);
  assert.equal(scanVariant.matchedBy, 'variant_barcode');
  assert.equal(scanVariant.variant?.variantValue, '500ml');

  const scanProductSku = findProductByScanCode(SAMPLE_PRODUCTS, 'nvl-ser-01');
  assert.ok(scanProductSku);
  assert.equal(scanProductSku.matchedBy, 'product_sku');
  assert.equal(scanProductSku.variant, null);

  const scanParentWithVariants = findProductByScanCode(SAMPLE_PRODUCTS, '6009998887776');
  assert.ok(scanParentWithVariants);
  assert.equal(scanParentWithVariants.variant?.variantValue, '500ml');
});

test('Variant stocks are authoritative over stale parent stockQuantity', () => {
  const lotion = SAMPLE_PRODUCTS[1];
  const variant250 = lotion.variants![0];
  const variant500 = lotion.variants![1];

  // Lotion has stale parent stockQuantity=8, but variants are 0 + 4 = 4
  assert.equal(getEffectiveProductStock(lotion), 4);
  assert.equal(getAvailableStock(lotion, null), 4);
  assert.equal(getAvailableStock(SAMPLE_PRODUCTS[0], null), 10);
  assert.equal(getAvailableStock(lotion, variant250), 0);
  assert.equal(getAvailableStock(lotion, variant500), 4);
  assert.equal(getAvailableStock({ ...SAMPLE_PRODUCTS[0], isAvailable: false }, null), 0);

  assert.equal(getUnitPriceUsd(lotion, variant500), 40.0);
  assert.equal(getUnitPriceUsd(lotion, variant250), 25.0);
});

test('Configurable LRD rounding steps (1, 5, 10, 50, 100) align conversion and cart totals', () => {
  // 25 USD * 190.5 LRD = 4762.5 LRD
  assert.equal(roundLrdAmount(4762.5, 5), 4765);
  assert.equal(roundLrdAmount(4762.5, 10), 4760);
  assert.equal(roundLrdAmount(4762.5, 50), 4750);
  assert.equal(roundLrdAmount(4762.5, 100), 4800);
  assert.equal(convertUsdToPosCurrency(25, 'LRD', 190.5, 100), 4800);

  // Refuses conversion when exchangeRateLrd is unset
  assert.equal(convertUsdToPosCurrency(25, 'LRD', null, 5), null);
  assert.equal(convertUsdToPosCurrency(25, 'LRD', 0, 5), null);

  const cart = [{ product: SAMPLE_PRODUCTS[0], selectedVariant: null, quantity: 1 }]; // $25
  const lrdTotalsStep100 = calculatePosCartTotals({
    items: cart,
    currency: 'LRD',
    exchangeRateLrd: 190.5,
    lrdRoundingStep: 100,
    discountAmount: 0,
    paymentMethod: 'Cash',
    amountTendered: 5000
  });
  assert.equal(lrdTotalsStep100.exchangeRateValid, true);
  assert.equal(lrdTotalsStep100.lrdRoundingStep, 100);
  assert.equal(lrdTotalsStep100.finalTotal, 4800);
  assert.equal(lrdTotalsStep100.changeDue, 200);
});

test('Paid-only revenue & customer directory exclude unpaid, cancelled, voided, refunded, and anonymous walk-ins', () => {
  const sampleOrders: Order[] = [
    {
      id: 'o1',
      orderReference: 'NVL-01',
      salesChannel: 'online',
      customerName: 'Alice Doe',
      customerPhone: '+231770000111',
      deliveryLocation: 'Congo Town',
      deliveryAddress: '12th St',
      deliveryMethod: 'Delivery',
      deliveryFee: 0,
      subtotal: 100,
      totalAmount: 100,
      baseTotalUsd: 100,
      currency: 'USD',
      orderStatus: 'Completed',
      paymentStatus: 'Paid',
      items: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'o2',
      orderReference: 'NVL-POS-02',
      salesChannel: 'pos',
      customerName: 'Walk-in Customer',
      customerPhone: '',
      deliveryLocation: 'In-Store POS',
      deliveryAddress: 'Counter',
      deliveryMethod: 'Pickup',
      deliveryFee: 0,
      subtotal: 19000,
      totalAmount: 19000,
      baseTotalUsd: 100,
      exchangeRateLrd: 190,
      currency: 'LRD',
      orderStatus: 'Completed',
      paymentStatus: 'Paid',
      items: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'o3',
      orderReference: 'NVL-POS-03',
      salesChannel: 'pos',
      customerName: 'Alice Doe',
      customerPhone: '+231770000111',
      deliveryLocation: 'In-Store POS',
      deliveryAddress: 'Counter',
      deliveryMethod: 'Pickup',
      deliveryFee: 0,
      subtotal: 50,
      totalAmount: 50,
      baseTotalUsd: 50,
      currency: 'USD',
      orderStatus: 'Confirmed',
      paymentStatus: 'Pending Verification', // excluded from paid spend/revenue
      items: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'o4',
      orderReference: 'NVL-POS-04',
      salesChannel: 'pos',
      customerName: 'Walk-in Customer',
      customerPhone: '',
      deliveryLocation: 'In-Store POS',
      deliveryAddress: 'Counter',
      deliveryMethod: 'Pickup',
      deliveryFee: 0,
      subtotal: 75,
      totalAmount: 75,
      baseTotalUsd: 75,
      currency: 'USD',
      orderStatus: 'Voided', // excluded from revenue
      paymentStatus: 'Paid',
      items: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    }
  ];

  const rev = calculatePaidRevenueBreakdown(sampleOrders);
  assert.equal(rev.paidOrderCount, 2);
  assert.equal(rev.pendingVerificationCount, 1);
  assert.equal(rev.excludedCancelledOrVoidedCount, 1);
  assert.equal(rev.usdPaidTotal, 100);
  assert.equal(rev.lrdPaidTotal, 19000);
  assert.equal(rev.combinedUsdEquivalent, 200);

  const customers = buildCustomerDirectory(sampleOrders);
  assert.equal(customers.length, 1); // Two empty-phone walk-ins excluded
  assert.equal(customers[0].name, 'Alice Doe');
  assert.equal(customers[0].orderCount, 2);
  assert.equal(customers[0].paidOrderCount, 1);
  assert.equal(customers[0].usdSpent, 100);
  assert.equal(customers[0].lrdSpent, 0);
});

test('Staff verification fails closed on deactivated staff or missing is_active migration', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 1. Deactivated user -> denied
    globalThis.fetch = makeJwtAuthRouter({
      [FAKE_CASHIER_JWT]: {
        id: '00000000-0000-0000-0000-00000000c001',
        email: 'deactivated@novaluxe.com',
        role: 'cashier',
        is_active: false
      }
    });
    const deactivatedResult = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV
    );
    assert.equal(deactivatedResult.authorized, false);
    assert.match(String(deactivatedResult.reason), /deactivated/i);

    // 2. Missing is_active column (PostgreSQL 42703) -> fail closed with configError (no fallback)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'u-1', email: 'a@b.com' }), { status: 200 });
      }
      if (url.includes('/rest/v1/admin_profiles')) {
        return new Response(JSON.stringify({ code: '42703', message: 'column admin_profiles.is_active does not exist' }), {
          status: 400
        });
      }
      return new Response('{}', { status: 500 });
    }) as typeof globalThis.fetch;
    const missingColResult = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV
    );
    assert.equal(missingColResult.authorized, false);
    assert.equal(missingColResult.configError, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POS Checkout enforces individual Supabase Auth JWT, masks cashier customer PII on GET, and passes real staff userId', async () => {
  const originalFetch = globalThis.fetch;
  const invalidToken = 'malformed-non-jwt-token';

  try {
    // 1. Rejects non-JWT / legacy tokens with 401/403 on POST
    const tokenRejected = await processPosCheckout(
      createMockReq({
        method: 'POST',
        authToken: invalidToken,
        body: {
          items: [{ productId: SAMPLE_PRODUCTS[0].id, quantity: 1 }],
          currency: 'USD',
          paymentMethod: 'Cash',
          amountTendered: 25,
          clientRequestId: 'pos-req-token-rejected-1'
        }
      }),
      TEST_ENV
    );
    assert.ok(tokenRejected.status === 401 || tokenRejected.status === 403);

    // 2. Successful individual cashier JWT forwards real staff.userId and verifies payload
    let capturedRpcBody: any = null;
    const mockFetch = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string, init?: RequestInit) => {
      if (url.endsWith('/rest/v1/rpc/create_pos_sale')) {
        capturedRpcBody = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            id: '99999999-9999-9999-9999-999999999999',
            orderReference: 'NVL-POS-2026-000101',
            currency: 'LRD',
            paymentMethod: 'Mobile Money',
            paymentStatus: 'Pending Verification',
            totalAmount: 4750,
            lrdRoundingStep: 5,
            idempotentReplay: false
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/orders?sales_channel=eq.pos')) {
        return new Response(
          JSON.stringify([
            {
              id: 'ord-1',
              order_reference: 'NVL-POS-1',
              customer_name: 'Jane Doe',
              customer_phone: '+231770001122',
              customer_email: 'jane@example.com',
              customer_address: 'Secret Street',
              customer_notes: 'Private note'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = mockFetch;

    const mmRes = await processPosCheckout(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CASHIER_JWT,
        body: {
          items: [{ productId: SAMPLE_PRODUCTS[0].id, quantity: 1 }],
          currency: 'LRD',
          paymentMethod: 'Mobile Money',
          paymentReference: 'OM-778899',
          amountTendered: 4750,
          discountAmount: 0,
          clientRequestId: 'pos-req-mobile-123456'
        }
      }),
      TEST_ENV,
      mockFetch as any
    );
    assert.equal(mmRes.status, 200);
    assert.equal(mmRes.body.receipt.paymentStatus, 'Pending Verification');
    assert.equal(capturedRpcBody.p_staff_user_id, DEFAULT_STAFF[FAKE_CASHIER_JWT].id);
    assert.equal(capturedRpcBody.p_client_request_id, 'pos-req-mobile-123456');

    // 3. GET /api/pos/checkout strips customer PII for cashiers
    const cashierGet = await processPosCheckout(
      createMockReq({ method: 'GET', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV,
      mockFetch as any
    );
    assert.equal(cashierGet.status, 200);
    assert.equal(cashierGet.body.sales[0].customer_phone, null);
    assert.equal(cashierGet.body.sales[0].customer_email, null);
    assert.equal(cashierGet.body.sales[0].customer_address, null);
    assert.equal(cashierGet.body.sales[0].customer_notes, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POS Exchange Rate enforces individual super_admin JWT on POST and never uses hardcoded rate', async () => {
  const originalFetch = globalThis.fetch;
  const invalidToken = 'malformed-non-jwt-token';

  try {
    const emptyFetch = makeJwtAuthRouter(DEFAULT_STAFF, async () =>
      new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
    globalThis.fetch = emptyFetch;

    // GET when unset returns configured: false, rate: null
    const getUnset = await processPosExchangeRate(
      createMockReq({ method: 'GET', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV,
      emptyFetch as any
    );
    assert.equal(getUnset.status, 200);
    assert.equal(getUnset.body.configured, false);
    assert.equal(getUnset.body.rate, null);

    // Non-JWT token rejected on POST (401/403)
    const tokenRejected = await processPosExchangeRate(
      createMockReq({ method: 'POST', authToken: invalidToken, body: { rate: 190, lrdRoundingStep: 5 } }),
      TEST_ENV,
      emptyFetch as any
    );
    assert.ok(tokenRejected.status === 401 || tokenRejected.status === 403);

    // Manager JWT cannot change rate (403)
    const managerForbidden = await processPosExchangeRate(
      createMockReq({ method: 'POST', authToken: FAKE_MANAGER_JWT, body: { rate: 190, lrdRoundingStep: 5 } }),
      TEST_ENV,
      emptyFetch as any
    );
    assert.equal(managerForbidden.status, 403);

    // Individual Super Admin JWT succeeds with real updatedBy UUID
    let capturedRateRpc: any = null;
    const rateUpdateFetch = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string, init?: RequestInit) => {
      if (url.endsWith('/rest/v1/rpc/set_active_exchange_rate')) {
        capturedRateRpc = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({ rate: 192.5, lrdRoundingStep: 10, updatedByEmail: 'sennel@novaluxe.com' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });
    globalThis.fetch = rateUpdateFetch;

    const okUpdate = await processPosExchangeRate(
      createMockReq({
        method: 'POST',
        authToken: FAKE_SUPER_JWT,
        body: { rate: 192.5, lrdRoundingStep: 10, notes: 'Daily CBL rate' }
      }),
      TEST_ENV,
      rateUpdateFetch as any
    );
    assert.equal(okUpdate.status, 200);
    assert.equal(okUpdate.body.lrdRoundingStep, 10);
    assert.equal(capturedRateRpc.p_updated_by, DEFAULT_STAFF[FAKE_SUPER_JWT].id);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POS Void/Refund & Payment Verification enforce supervisor roles and mandatory reasons', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let voidRpcPayload: any = null;
    const voidFetch = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string, init?: RequestInit) => {
      if (url.endsWith('/rest/v1/rpc/void_pos_order')) {
        voidRpcPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({ orderReference: 'NVL-POS-2026-000101', orderStatus: voidRpcPayload.p_target_status }),
          { status: 200 }
        );
      }
      if (url.endsWith('/rest/v1/rpc/verify_order_payment')) {
        return new Response(
          JSON.stringify({ orderReference: 'NVL-POS-2026-000101', paymentStatus: 'Paid' }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = voidFetch;

    // Cashier forbidden (403)
    const cashierDenied = await processPosVoid(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CASHIER_JWT,
        body: { action: 'void', orderReference: 'NVL-POS-2026-000101', reason: 'Wrong item scanned' }
      }),
      TEST_ENV,
      voidFetch as any
    );
    assert.equal(cashierDenied.status, 403);

    // Reason too short rejected (400)
    const shortReason = await processPosVoid(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: { action: 'void', orderReference: 'NVL-POS-2026-000101', reason: 'no' }
      }),
      TEST_ENV,
      voidFetch as any
    );
    assert.equal(shortReason.status, 400);

    // Manager succeeds on void + verify_payment
    const okVoid = await processPosVoid(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: { action: 'void', orderReference: 'NVL-POS-2026-000101', reason: 'Customer changed mind at register' }
      }),
      TEST_ENV,
      voidFetch as any
    );
    assert.equal(okVoid.status, 200);
    assert.equal(voidRpcPayload.p_staff_user_id, DEFAULT_STAFF[FAKE_MANAGER_JWT].id);

    const okVerify = await processPosVoid(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: { action: 'verify_payment', orderReference: 'NVL-POS-2026-000101', paymentReference: 'OM-9988' }
      }),
      TEST_ENV,
      voidFetch as any
    );
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.body.order.paymentStatus, 'Paid');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Admin persist enforces role scoping (manager, inventory_clerk) and blocks unsafe order status shortcuts', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let adjustedPayload: any = null;
    globalThis.fetch = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string, init?: RequestInit) => {
      if (url.endsWith('/rest/v1/rpc/adjust_product_stock')) {
        adjustedPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            productId: SAMPLE_PRODUCTS[0].id,
            stockBefore: 10,
            quantityDelta: 5,
            stockAfter: 15,
            parentStockQuantity: 15
          }),
          { status: 200 }
        );
      }
      if (url.includes('/rest/v1/orders?order_reference=eq.NVL-VOIDED-1')) {
        return new Response(JSON.stringify([{ id: '1', order_status: 'Voided' }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    // Manager allowed GET diagnostics (role parity)
    const mgrGet = await processAdminPersist(
      createMockReq({ method: 'GET', authToken: FAKE_MANAGER_JWT }),
      TEST_ENV
    );
    assert.equal(mgrGet.status, 200);
    assert.equal(mgrGet.body.role, 'manager');

    // Inventory clerk forbidden from deleting/saving products (403)
    const clerkCatalogForbidden = await processAdminPersist(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CLERK_JWT,
        body: { action: 'delete_product', data: { id: SAMPLE_PRODUCTS[0].id } }
      }),
      TEST_ENV
    );
    assert.equal(clerkCatalogForbidden.status, 403);

    // Inventory clerk allowed adjust_stock with mandatory reason
    const clerkAdjustOk = await processAdminPersist(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CLERK_JWT,
        body: {
          action: 'adjust_stock',
          data: {
            productId: SAMPLE_PRODUCTS[0].id,
            adjustmentType: 'restock',
            quantityDelta: 5,
            expectedStock: 10,
            reason: 'Received carton #7'
          }
        }
      }),
      TEST_ENV
    );
    assert.equal(clerkAdjustOk.status, 200);
    assert.equal(adjustedPayload.p_staff_user_id, DEFAULT_STAFF[FAKE_CLERK_JWT].id);

    // Direct status shortcut to Cancelled / Paid rejected (400)
    const directCancelBlocked = await processAdminPersist(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: {
          action: 'update_order_status',
          data: { orderReference: 'NVL-2026-0001', orderStatus: 'Cancelled' }
        }
      }),
      TEST_ENV
    );
    assert.equal(directCancelBlocked.status, 400);

    const directPaidBlocked = await processAdminPersist(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: {
          action: 'update_order_status',
          data: { orderReference: 'NVL-2026-0001', orderStatus: 'Confirmed', paymentStatus: 'Paid' }
        }
      }),
      TEST_ENV
    );
    assert.equal(directPaidBlocked.status, 400);

    // Reopening already voided order blocked (409)
    const reopenBlocked = await processAdminPersist(
      createMockReq({
        method: 'POST',
        authToken: FAKE_MANAGER_JWT,
        body: {
          action: 'update_order_status',
          data: { orderReference: 'NVL-VOIDED-1', orderStatus: 'Confirmed' }
        }
      }),
      TEST_ENV
    );
    assert.equal(reopenBlocked.status, 409);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cashier POS history query does not request non-existent columns and includes valid schema fields', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  try {
    const mockFetch = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string) => {
      requestedUrl = url;
      if (url.includes('/rest/v1/orders?sales_channel=eq.pos')) {
        return new Response(
          JSON.stringify([
            {
              id: 'ord-1',
              order_reference: 'NVL-POS-1',
              sales_channel: 'pos',
              subtotal: 25.00,
              total_amount: 25.00,
              base_subtotal_usd: 25.00,
              base_total_usd: 25.00,
              order_items: [
                {
                  id: 'item-1',
                  product_id: SAMPLE_PRODUCTS[0].id,
                  product_name: SAMPLE_PRODUCTS[0].name,
                  quantity: 1,
                  unit_price: 25.00,
                  subtotal: 25.00,
                  selected_variant: 'Size: Standard'
                }
              ]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = mockFetch;

    const res = await processPosCheckout(
      createMockReq({ method: 'GET', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV,
      mockFetch as any
    );
    assert.equal(res.status, 200);
    assert.match(requestedUrl, /subtotal/);
    assert.match(requestedUrl, /total_amount/);
    assert.match(requestedUrl, /base_subtotal_usd/);
    assert.match(requestedUrl, /base_total_usd/);
    assert.match(requestedUrl, /selected_variant/);
    assert.doesNotMatch(requestedUrl, /subtotal_amount/);
    assert.doesNotMatch(requestedUrl, /total_lrd/);
    assert.doesNotMatch(requestedUrl, /line_total/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POS in-stock filtering correctly uses effective variant sum even when parent stockQuantity is zero or stale', () => {
  const customProduct: Product = {
    ...SAMPLE_PRODUCTS[1],
    stockQuantity: 0,
    variants: [
      {
        id: 'v-1',
        productId: SAMPLE_PRODUCTS[1].id,
        variantName: 'Size',
        variantValue: 'Standard',
        priceAdjustment: 0,
        stockQuantity: 5
      }
    ]
  };

  const filtered = filterPosProducts([customProduct], {
    searchQuery: '',
    categoryId: 'all',
    inStockOnly: true
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, customProduct.id);
});

test('Stage 2.1.1 Auth: accepts valid individual Supabase JWT and rejects invalid, expired, missing-profile, and legacy HMAC tokens', async () => {
  const originalFetch = globalThis.fetch;
  const expiredJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJleHBpcmVkLXVzZXIifQ.sig-expired';
  const invalidJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJpbnZhbGlkLXVzZXIifQ.sig-invalid';
  const noProfileJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJjdXN0b21lci11c2VyIn0.sig-customer';

  // Construct a syntactically realistic legacy HMAC payload token (base64 JSON, non-JWT)
  const expiry = Date.now() + 3600_000;
  const sig = crypto
    .createHmac('sha256', TEST_RATE_LIMIT_SALT)
    .update(`sennel@novaluxe.com:super_admin:${expiry}`)
    .digest('hex');
  const legacyHmacPayloadToken = Buffer.from(
    JSON.stringify({ email: 'sennel@novaluxe.com', role: 'super_admin', expiry, sig })
  ).toString('base64');

  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const authHdr = String((init?.headers as any)?.Authorization || (init?.headers as any)?.authorization || '');
      const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7) : '';

      if (url.endsWith('/auth/v1/user')) {
        if (bearer === expiredJwt) {
          return new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 });
        }
        if (bearer === invalidJwt) {
          return new Response(JSON.stringify({ message: 'invalid JWT signature' }), { status: 401 });
        }
        if (bearer === noProfileJwt) {
          return new Response(
            JSON.stringify({ id: '00000000-0000-0000-0000-00000000e001', email: 'shopper@example.com' }),
            { status: 200 }
          );
        }
        const staff = DEFAULT_STAFF[bearer];
        if (staff) {
          return new Response(
            JSON.stringify({ id: staff.id, email: staff.email, user_metadata: { full_name: staff.full_name } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
      }

      if (url.includes('/rest/v1/admin_profiles')) {
        if (bearer === noProfileJwt) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        const staff = DEFAULT_STAFF[bearer];
        if (staff) {
          return new Response(
            JSON.stringify([
              { role: staff.role, email: staff.email, full_name: staff.full_name, is_active: staff.is_active }
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    }) as typeof globalThis.fetch;

    // 1. Valid individual Supabase JWT accepted with active staff profile
    const validAuth = await requireIndividualStaffAuth(
      createMockReq({ method: 'GET', authToken: FAKE_SUPER_JWT }),
      TEST_ENV,
      CATALOG_ADMIN_ROLES
    );
    assert.equal(validAuth.ok, true);
    if (validAuth.ok) {
      assert.equal(validAuth.identity.authMethod, 'supabase_jwt');
      assert.equal(validAuth.identity.userId, DEFAULT_STAFF[FAKE_SUPER_JWT].id);
      assert.equal(validAuth.identity.role, 'super_admin');
    }

    // 2. Expired JWT rejected
    const expiredRes = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: expiredJwt }),
      TEST_ENV
    );
    assert.equal(expiredRes.authorized, false);
    assert.match(String(expiredRes.reason), /Invalid or expired/i);

    // 3. Invalid JWT rejected
    const invalidRes = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: invalidJwt }),
      TEST_ENV
    );
    assert.equal(invalidRes.authorized, false);

    // 4. Authenticated customer without admin_profiles row rejected
    const missingProfileRes = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: noProfileJwt }),
      TEST_ENV
    );
    assert.equal(missingProfileRes.authorized, false);
    assert.match(String(missingProfileRes.reason), /not assigned an active NOVALUXE staff profile/i);

    // 5. Legacy HMAC payload token rejected across verifyAdminRequest and protected endpoints
    const hmacVerify = await verifyAdminRequest(
      createMockReq({ method: 'GET', authToken: legacyHmacPayloadToken }),
      TEST_ENV
    );
    assert.equal(hmacVerify.authorized, false);
    assert.match(String(hmacVerify.reason), /Legacy session tokens are not accepted/i);

    const hmacCheckout = await processPosCheckout(
      createMockReq({ method: 'POST', authToken: legacyHmacPayloadToken, body: {} }),
      TEST_ENV
    );
    assert.equal(hmacCheckout.status, 401);

    const hmacVoid = await processPosVoid(
      createMockReq({ method: 'POST', authToken: legacyHmacPayloadToken, body: {} }),
      TEST_ENV
    );
    assert.equal(hmacVoid.status, 401);

    const hmacPersist = await processAdminPersist(
      createMockReq({ method: 'POST', authToken: legacyHmacPayloadToken, body: {} }),
      TEST_ENV
    );
    assert.equal(hmacPersist.status, 401);

    // 6. Deprecated /api/admin/login returns HTTP 410 Gone
    let loginStatus = 0;
    let loginJson: any = null;
    await processAdminLogin(
      createMockReq({ method: 'POST', body: { email: 'admin@novaluxe.com', password: 'secret' } }) as any,
      {
        setHeader() {},
        end() {},
        status(code: number) {
          loginStatus = code;
          return this;
        },
        json(payload: any) {
          loginJson = payload;
          return this;
        }
      } as any
    );
    assert.equal(loginStatus, 410);
    assert.equal(loginJson?.success, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Stage 2.1.1 Storage Signing: requires individual Supabase JWT, active profile, and CATALOG_ADMIN_ROLES', async () => {
  const originalFetch = globalThis.fetch;
  const legacyHmacToken = Buffer.from(
    JSON.stringify({ email: 'sennel@novaluxe.com', role: 'super_admin', expiry: Date.now() + 60000, sig: 'a'.repeat(64) })
  ).toString('base64');

  const validSignBody = {
    bucket: 'product-images',
    path: 'products/prod-1/serum-photo.jpg',
    contentType: 'image/jpeg',
    fileSize: 245760
  };

  try {
    globalThis.fetch = makeJwtAuthRouter(
      {
        ...DEFAULT_STAFF,
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJpbmFjdGl2ZS1hZG1pbiJ9.sig-inactive': {
          id: '00000000-0000-0000-0000-00000000a999',
          email: 'inactive-admin@novaluxe.com',
          role: 'admin',
          is_active: false,
          full_name: 'Deactivated Admin'
        }
      },
      async (url: string) => {
        if (url.includes('/storage/v1/object/upload/sign/')) {
          return new Response(
            JSON.stringify({
              url: '/object/upload/sign/product-images/products/prod-1/serum-photo.jpg?token=signed-upload-token-123',
              token: 'signed-upload-token-123'
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 404 });
      }
    );

    // 1. Missing token rejected (401)
    const missingAuth = await processSignedStorageRequest(
      createMockReq({ method: 'POST', body: validSignBody }),
      TEST_ENV
    );
    assert.equal(missingAuth.status, 401);

    // 2. Legacy HMAC token rejected (401)
    const hmacRejected = await processSignedStorageRequest(
      createMockReq({ method: 'POST', authToken: legacyHmacToken, body: validSignBody }),
      TEST_ENV
    );
    assert.equal(hmacRejected.status, 401);

    // 3. Deactivated admin JWT rejected (401)
    const inactiveRejected = await processSignedStorageRequest(
      createMockReq({
        method: 'POST',
        authToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJpbmFjdGl2ZS1hZG1pbiJ9.sig-inactive',
        body: validSignBody
      }),
      TEST_ENV
    );
    assert.equal(inactiveRejected.status, 401);

    // 4. Cashier & inventory_clerk JWTs rejected (403)
    const cashierRejected = await processSignedStorageRequest(
      createMockReq({ method: 'POST', authToken: FAKE_CASHIER_JWT, body: validSignBody }),
      TEST_ENV
    );
    assert.equal(cashierRejected.status, 403);

    const clerkRejected = await processSignedStorageRequest(
      createMockReq({ method: 'POST', authToken: FAKE_CLERK_JWT, body: validSignBody }),
      TEST_ENV
    );
    assert.equal(clerkRejected.status, 403);

    // 5. Active manager / super_admin individual JWT succeeds (200)
    const managerSigned = await processSignedStorageRequest(
      createMockReq({ method: 'POST', authToken: FAKE_MANAGER_JWT, body: validSignBody }),
      TEST_ENV
    );
    assert.equal(managerSigned.status, 200);
    assert.equal(managerSigned.body.success, true);
    assert.equal(managerSigned.body.token, 'signed-upload-token-123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Stage 2.1.1 Frontend Source Audit: AuthContext, storageUpload, and store contain zero legacy HMAC or fallback paths', () => {
  const authCtxSrc = fs.readFileSync(path.resolve('src/context/AuthContext.tsx'), 'utf8');
  const storageSrc = fs.readFileSync(path.resolve('src/lib/storageUpload.ts'), 'utf8');
  const storeSrc = fs.readFileSync(path.resolve('src/lib/store.ts'), 'utf8');

  for (const forbidden of [
    'ADMIN_SESSION_TOKEN_KEY',
    'novaluxe_admin_auth_token',
    '/api/admin/login',
    'data.token',
    'hasBackendToken'
  ]) {
    assert.equal(
      authCtxSrc.includes(forbidden),
      false,
      `AuthContext.tsx must not contain legacy reference '${forbidden}'`
    );
  }
  assert.match(authCtxSrc, /supabase\.auth\.signInWithPassword/);
  assert.match(authCtxSrc, /data\.is_active !== true/);

  for (const forbidden of [
    'ADMIN_SESSION_TOKEN_KEY',
    'novaluxe_admin_auth_token',
    'readStoredAdminToken',
    'adminToken'
  ]) {
    assert.equal(
      storageSrc.includes(forbidden),
      false,
      `storageUpload.ts must not contain legacy reference '${forbidden}'`
    );
  }
  assert.match(storageSrc, /supabase\.auth\.getSession/);
  assert.match(storageSrc, /profile\.is_active === true/);

  for (const forbidden of [
    'readAdminSessionToken',
    'novaluxe_admin_auth_token',
    'requireIndividualJwt'
  ]) {
    assert.equal(
      storeSrc.includes(forbidden),
      false,
      `store.ts must not contain legacy reference '${forbidden}'`
    );
  }
  assert.match(storeSrc, /readIndividualStaffJwt/);
});

test('POS Checkout surfaces internal 42883 errors instead of masking them as undeployed, and POS SQL uses gen_random_uuid()', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const mock42883 = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string) => {
      if (url.endsWith('/rest/v1/rpc/create_pos_sale')) {
        return new Response(
          JSON.stringify({ code: '42883', message: 'function uuid_generate_v4() does not exist' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = mock42883;

    const internalErrRes = await processPosCheckout(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CASHIER_JWT,
        body: {
          items: [{ productId: SAMPLE_PRODUCTS[0].id, quantity: 1 }],
          currency: 'USD',
          paymentMethod: 'Cash',
          amountTendered: 25,
          clientRequestId: 'pos-req-42883-test-1'
        }
      }),
      TEST_ENV,
      mock42883 as any
    );
    assert.equal(internalErrRes.status, 503);
    assert.match(internalErrRes.body.error, /uuid_generate_v4/);
    assert.doesNotMatch(internalErrRes.body.error, /not deployed in Supabase yet/i);

    const mockPgrst202 = makeJwtAuthRouter(DEFAULT_STAFF, async (url: string) => {
      if (url.endsWith('/rest/v1/rpc/create_pos_sale')) {
        return new Response(
          JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.create_pos_sale' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = mockPgrst202;

    const missingFnRes = await processPosCheckout(
      createMockReq({
        method: 'POST',
        authToken: FAKE_CASHIER_JWT,
        body: {
          items: [{ productId: SAMPLE_PRODUCTS[0].id, quantity: 1 }],
          currency: 'USD',
          paymentMethod: 'Cash',
          amountTendered: 25,
          clientRequestId: 'pos-req-pgrst202-test-1'
        }
      }),
      TEST_ENV,
      mockPgrst202 as any
    );
    assert.equal(missingFnRes.status, 503);
    assert.match(missingFnRes.body.error, /not deployed in Supabase yet/i);
    assert.match(missingFnRes.body.error, /20261212_pos_only_deployment\.sql/);

    const posSql = fs.readFileSync(
      path.resolve('supabase/migrations/20261212_pos_only_deployment.sql'),
      'utf8'
    );
    assert.equal(posSql.includes('uuid_generate_v4()'), false);
    assert.equal(posSql.includes('select value as elem'), false);
    assert.match(posSql, /gen_random_uuid\(\)/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POS SQL dual-auth hardening, storefront anon RLS helper grants, and Express API JSON routing', () => {
  const posSql = fs.readFileSync(
    path.resolve('supabase/migrations/20261212_pos_only_deployment.sql'),
    'utf8'
  );
  // Storefront boolean RLS helpers remain executable by anon so public.products SELECT never fails with 42501
  assert.match(posSql, /grant execute on function public\.is_novaluxe_admin\(\) to anon, authenticated, service_role;/);
  assert.match(posSql, /grant execute on function public\.is_novaluxe_pos_staff\(\) to anon, authenticated, service_role;/);

  // Order mutation guard trusts only service_role or internal SECURITY DEFINER POS RPC GUC
  assert.match(posSql, /current_setting\('novaluxe\.trusted_order_rpc', true\) = '1'/);
  assert.match(posSql, /perform set_config\('novaluxe\.trusted_order_rpc', '1', true\);/);

  // Mutation RPCs remain revoked from public/anon and verify active admin_profiles role for authenticated callers
  assert.match(posSql, /revoke all on function public\.create_pos_sale\([\s\S]*?\) from public, anon;/);
  assert.match(posSql, /grant execute on function public\.create_pos_sale\([\s\S]*?\) to authenticated, service_role;/);
  assert.match(posSql, /ap\.user_id = auth\.uid\(\)\s+and ap\.is_active = true\s+and ap\.role in \('super_admin', 'admin', 'manager', 'cashier'\)/);
  assert.match(posSql, /ap\.user_id = auth\.uid\(\)\s+and ap\.is_active = true\s+and ap\.role = 'super_admin'/);

  // Express server mounts /api first and returns JSON 404 for unknown /api/* routes instead of HTML
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.match(serverSrc, /app\.use\('\/api', createApiRouter\(\)\)/);
  assert.match(serverSrc, /router\.all\('\/pos\/checkout'/);
  assert.match(serverSrc, /res\.status\(404\)\.json\(\{ error: 'API endpoint not found\.' \}\)/);

  // Store fallback passes null staff arguments so PostgreSQL derives staff identity from auth.uid()
  const storeSrc = fs.readFileSync(path.resolve('src/lib/store.ts'), 'utf8');
  assert.match(storeSrc, /supabase\.rpc\('create_pos_sale'/);
  assert.match(storeSrc, /p_staff_user_id:\s*null/);
});

test('verifyAdminRequest retries alternate API key on Invalid API key and reports 503 configError when all server keys fail', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 1. Stale anon key fails with Invalid API key, service role key succeeds
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const apiKeyHdr = String((init?.headers as any)?.apikey || '');
      if (url.endsWith('/auth/v1/user')) {
        if (apiKeyHdr === TEST_ENV.VITE_SUPABASE_ANON_KEY) {
          return new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 });
        }
        if (apiKeyHdr === TEST_ENV.SUPABASE_SERVICE_ROLE_KEY) {
          return new Response(
            JSON.stringify({ id: DEFAULT_STAFF[FAKE_CASHIER_JWT].id, email: DEFAULT_STAFF[FAKE_CASHIER_JWT].email }),
            { status: 200 }
          );
        }
      }
      if (url.includes('/rest/v1/admin_profiles')) {
        assert.equal(apiKeyHdr, TEST_ENV.SUPABASE_SERVICE_ROLE_KEY);
        return new Response(
          JSON.stringify([{ role: 'cashier', email: 'cashier1@novaluxe.com', full_name: 'Monrovia Cashier', is_active: true }]),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof globalThis.fetch;

    const recovered = await verifyAdminRequest(
      createMockReq({ method: 'POST', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV
    );
    assert.equal(recovered.authorized, true);
    assert.equal(recovered.role, 'cashier');

    // 2. Both keys fail with Invalid API key -> configError: true (HTTP 503), not expired JWT
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 })) as typeof globalThis.fetch;

    const keyMisconfig = await verifyAdminRequest(
      createMockReq({ method: 'POST', authToken: FAKE_CASHIER_JWT }),
      TEST_ENV
    );
    assert.equal(keyMisconfig.authorized, false);
    assert.equal(keyMisconfig.configError, true);
    assert.match(String(keyMisconfig.reason), /Invalid API key/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});




