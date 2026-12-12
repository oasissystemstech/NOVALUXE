import type { IncomingMessage, ServerResponse } from 'http';
import {
  buildSupabaseServiceHeaders,
  fetchWithTimeout,
  getSupabaseServerConfig,
  isAbortError,
  readJsonBody
} from '../_lib/canonicalCatalog.js';
import { applyCors } from '../_lib/cors.js';
import {
  POS_CHECKOUT_ROLES,
  requireIndividualStaffAuth,
  verifyAdminRequest
} from '../_lib/adminAuth.js';

interface VercelRequest extends IncomingMessage {
  body?: any;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: any) => VercelResponse;
}

const ALLOWED_CURRENCIES = new Set(['USD', 'LRD']);
const ALLOWED_PAYMENT_METHODS = new Set([
  'Cash',
  'Mobile Money',
  'Card / POS Terminal',
  'Bank Transfer'
]);

const ALLOWED_REQUEST_KEYS = new Set([
  'items',
  'currency',
  'paymentMethod',
  'amountTendered',
  'discountAmount',
  'discountReason',
  'paymentReference',
  'customerName',
  'customerPhone',
  'customerNotes',
  'clientRequestId'
]);

function sanitizePosSaleForRole(row: Record<string, any>, role: string): Record<string, any> {
  if (role !== 'cashier') {
    return row;
  }
  return {
    ...row,
    customer_name: row.customer_name || 'Walk-in Customer',
    customer_phone: null,
    customer_email: null,
    customer_address: null,
    customer_notes: null
  };
}

export async function processPosCheckout(
  req: VercelRequest,
  envSource: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetchWithTimeout = fetchWithTimeout
): Promise<{ status: number; body: Record<string, any> }> {
  const sb = getSupabaseServerConfig(envSource);

  if (req.method === 'GET') {
    const staff = await verifyAdminRequest(req, envSource);
    if (!staff.authorized || !staff.role) {
      return {
        status: staff.configError ? 503 : 401,
        body: { error: staff.reason || 'Staff authentication required for POS receipts.' }
      };
    }

    if (!POS_CHECKOUT_ROLES.has(staff.role)) {
      return {
        status: 403,
        body: { error: `Role '${staff.role}' is not authorized to view POS receipts.` }
      };
    }

    if (!sb.url || !sb.hasServiceRole || !sb.serviceRoleKey) {
      return {
        status: 503,
        body: {
          error:
            sb.serviceRoleKeyError ||
            'POS checkout requires SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) to load verified POS transactions.'
        }
      };
    }

    const posSelectCols =
      staff.role === 'cashier'
        ? 'id,order_reference,sales_channel,customer_name,delivery_method,subtotal,total_amount,discount_amount,discount_reason,currency,exchange_rate_lrd,lrd_rounding_step,base_subtotal_usd,base_total_usd,payment_method,payment_status,payment_reference,amount_tendered,change_due,order_status,staff_user_id,staff_email,staff_name,voided_at,voided_by_email,void_reason,payment_verified_at,created_at,order_items(id,order_id,product_id,variant_id,product_name,sku_snapshot,barcode_snapshot,unit_price,quantity,subtotal,selected_variant)'
        : '*,order_items(*)';

    const serviceHeaders = buildSupabaseServiceHeaders(sb.serviceRoleKey);

    try {
      let resp = await fetchImpl(
        `${sb.url}/rest/v1/orders?sales_channel=eq.pos&select=${posSelectCols}&order=created_at.desc&limit=30`,
        { headers: serviceHeaders },
        10_000
      );

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        // If sales_channel column does not exist yet (unapplied POS migration), fallback to query without sales_channel filter
        if (err?.code === '42703' || String(err?.message || '').includes('sales_channel') || resp.status === 400) {
          resp = await fetchImpl(
            `${sb.url}/rest/v1/orders?select=id,order_reference,customer_name,delivery_method,subtotal,total_amount,currency,payment_method,payment_status,order_status,created_at,order_items(*)&order=created_at.desc&limit=30`,
            { headers: serviceHeaders },
            10_000
          );
        }
      }

      if (!resp.ok) {
        // Return empty sales gracefully if orders table is not yet migrated or inaccessible
        return { status: 200, body: { success: true, sales: [] } };
      }

      const rows = await resp.json().catch(() => []);
      const safeSales = Array.isArray(rows)
        ? rows.map((row: any) => sanitizePosSaleForRole(row, staff.role!))
        : [];
      return { status: 200, body: { success: true, sales: safeSales } };
    } catch (err: any) {
      return {
        status: 200,
        body: { success: true, sales: [] }
      };
    }
  }

  // POST checkout strictly requires individual Supabase Auth staff JWT + active admin_profiles row
  const staffAuth = await requireIndividualStaffAuth(req, envSource, POS_CHECKOUT_ROLES);
  if (!staffAuth.ok) {
    return {
      status: staffAuth.status,
      body: { error: staffAuth.error }
    };
  }
  const staff = staffAuth.identity;

  if (!sb.url || !sb.hasServiceRole || !sb.serviceRoleKey) {
    return {
      status: 503,
      body: {
        error:
          sb.serviceRoleKeyError ||
          'POS checkout requires SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) to execute verified inventory transactions.'
      }
    };
  }

  const payload = await readJsonBody(req);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 400, body: { error: 'POS checkout payload must be a JSON object.' } };
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_REQUEST_KEYS.has(key)) {
      return { status: 400, body: { error: `Unexpected field '${key}' in POS checkout payload.` } };
    }
  }

  const clientRequestId = String(payload.clientRequestId || '').trim();
  if (clientRequestId.length < 8 || clientRequestId.length > 128) {
    return {
      status: 400,
      body: { error: 'A valid clientRequestId (8-128 characters) is required to prevent duplicate submissions.' }
    };
  }

  const currency = String(payload.currency || '').trim().toUpperCase();
  if (!ALLOWED_CURRENCIES.has(currency)) {
    return { status: 400, body: { error: 'POS transaction currency must be USD or LRD.' } };
  }

  const paymentMethod = String(payload.paymentMethod || '').trim();
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return {
      status: 400,
      body: { error: 'Unsupported payment method selected.' }
    };
  }

  const discountAmount = payload.discountAmount === undefined ? 0 : Number(payload.discountAmount);
  if (!Number.isFinite(discountAmount) || discountAmount < 0 || discountAmount > 10_000_000) {
    return { status: 400, body: { error: 'Discount amount must be a finite non-negative number.' } };
  }

  const amountTendered = payload.amountTendered === undefined ? 0 : Number(payload.amountTendered);
  if (!Number.isFinite(amountTendered) || amountTendered < 0 || amountTendered > 100_000_000) {
    return { status: 400, body: { error: 'Amount received must be a finite non-negative number.' } };
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0 || rawItems.length > 100) {
    return { status: 400, body: { error: 'POS cart must include between 1 and 100 items.' } };
  }

  const sanitizedItems = rawItems.map((item: any) => ({
    productId: String(item?.productId || '').trim(),
    variantId: String(item?.variantId || '').trim(),
    quantity: Number(item?.quantity)
  }));

  for (const item of sanitizedItems) {
    if (!item.productId) {
      return { status: 400, body: { error: 'Each POS cart line requires a valid productId.' } };
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 500) {
      return { status: 400, body: { error: 'Each item quantity must be a whole number between 1 and 500.' } };
    }
  }

  const discountReason = payload.discountReason ? String(payload.discountReason).trim().slice(0, 200) : null;
  const paymentReference = payload.paymentReference ? String(payload.paymentReference).trim().slice(0, 120) : null;
  const customerName = payload.customerName ? String(payload.customerName).trim().slice(0, 160) : null;
  const customerPhone = payload.customerPhone ? String(payload.customerPhone).trim().slice(0, 40) : null;
  const customerNotes = payload.customerNotes ? String(payload.customerNotes).trim().slice(0, 500) : null;

  try {
    const rpcResp = await fetchImpl(
      `${sb.url}/rest/v1/rpc/create_pos_sale`,
      {
        method: 'POST',
        headers: buildSupabaseServiceHeaders(sb.serviceRoleKey),
        body: JSON.stringify({
          p_items: sanitizedItems,
          p_currency: currency,
          p_payment_method: paymentMethod,
          p_amount_tendered: Math.round(amountTendered * 100) / 100,
          p_discount_amount: Math.round(discountAmount * 100) / 100,
          p_discount_reason: discountReason,
          p_payment_reference: paymentReference,
          p_customer_name: customerName,
          p_customer_phone: customerPhone,
          p_customer_notes: customerNotes,
          p_staff_user_id: staff.userId,
          p_staff_email: staff.email || '',
          p_staff_name: staff.fullName || staff.email || 'Store Staff',
          p_client_request_id: clientRequestId
        })
      },
      12_000
    );

    if (rpcResp.ok) {
      const rawReceipt = await rpcResp.json().catch(() => null);
      const receipt = Array.isArray(rawReceipt) ? rawReceipt[0] : rawReceipt;
      if (!receipt?.id || !receipt?.orderReference) {
        return {
          status: 503,
          body: { error: 'Database returned an incomplete POS receipt confirmation.' }
        };
      }
      return {
        status: 200,
        body: {
          success: true,
          idempotentReplay: Boolean(receipt.idempotentReplay),
          receipt
        }
      };
    }

    const errData = await rpcResp.json().catch(() => ({}));
    const errCode = String(errData?.code || '');
    const errMsg = String(errData?.message || errData?.error || '').trim();

    if (
      errCode === 'PGRST202' ||
      (errCode === '42883' && errMsg.toLowerCase().includes('create_pos_sale'))
    ) {
      return {
        status: 503,
        body: {
          error:
            'POS checkout function (create_pos_sale) is not deployed in Supabase yet. Run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.'
        }
      };
    }

    if (errCode === '42883') {
      return {
        status: 503,
        body: {
          error: `POS checkout database function error: ${errMsg || 'undefined_function'}. Re-run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.`
        }
      };
    }

    if (errCode === '23505') {
      return {
        status: 409,
        body: {
          error: errMsg || 'Conflicting POS transaction submitted with an existing request ID.'
        }
      };
    }

    if (errCode === '42501' || rpcResp.status >= 500) {
      return {
        status: 503,
        body: {
          error: errMsg || 'POS checkout database service is temporarily unavailable.'
        }
      };
    }

    return {
      status: 400,
      body: {
        error: errMsg || 'Unable to complete POS sale. Please verify stock and payment details.'
      }
    };
  } catch (err) {
    if (isAbortError(err)) {
      return {
        status: 504,
        body: {
          error:
            'POS checkout timed out awaiting database confirmation. Retry safely—duplicate prevention is active.'
        }
      };
    }
    return {
      status: 503,
      body: {
        error: 'Unable to reach POS checkout database right now. Please check connection and retry.'
      }
    };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res, 'GET,POST,OPTIONS') === 'ended') {
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const result = await processPosCheckout(req);
  return res.status(result.status).json(result.body);
}
