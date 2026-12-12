-- ==============================================================================
-- NOVALUXE BY SENNEL - STAGE 2 (HARDENED): PHYSICAL POS & SHARED INVENTORY LEDGER
-- Date: 2026-11-20 (Corrected & Security Hardened)
-- Standalone, idempotent & non-destructive migration safe for live production:
--   1. Pre-flight SKU, barcode & staff_code uniqueness check (fails descriptively
--      if duplicates exist—never silently deletes or overwrites catalogue data).
--   2. Enforces normalized unique indexes for SKUs and barcodes on both
--      public.products and public.product_variants + cross-table barcode trigger.
--   3. Expands public.admin_profiles for individual staff accounts & roles
--      ('super_admin', 'admin', 'manager', 'cashier', 'inventory_clerk') with
--      fail-closed active-status verification.
--   4. Adds public.exchange_rates (authoritative admin-configured USD -> LRD rate
--      + LRD rounding step, NEVER hardcoded) with super_admin write RLS.
--   5. Widens orders & order_items monetary columns to numeric(14, 2) for LRD
--      and adds POS channel, void/refund/cancel audit metadata, and cashier RLS
--      scoped strictly to sales_channel = 'pos' (protecting online PII).
--   6. Adds append-only public.inventory_movements ledger with ON DELETE SET NULL
--      and product/SKU snapshots so audit history survives catalogue deletions.
--   7. Enforces authoritative variant-parent stock consistency trigger
--      (products.stock_quantity = SUM(product_variants.stock_quantity) when variants exist)
--      and safe, one-time initial_seed backfill without double-counting.
--   8. Hardens save_product_with_images (never overwrites live stock on edits),
--      adds adjust_product_stock, cancel_online_order, void_pos_order,
--      verify_order_payment, and upgrades create_checkout_order & create_pos_sale
--      with resolved-UUID deterministic locking, LRD step rounding, and service_role guards.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. BARCODE & SKU COLUMNS + PRE-FLIGHT DUPLICATE AUDIT (ZERO SILENT MUTATION)
-- ------------------------------------------------------------------------------
alter table public.products add column if not exists barcode text;
alter table public.product_variants add column if not exists sku text;
alter table public.product_variants add column if not exists barcode text;

update public.products
set barcode = nullif(trim(barcode), '')
where barcode is not null and barcode is distinct from nullif(trim(barcode), '');

update public.products
set sku = nullif(trim(sku), '')
where sku is not null and sku is distinct from nullif(trim(sku), '');

update public.product_variants
set barcode = nullif(trim(barcode), '')
where barcode is not null and barcode is distinct from nullif(trim(barcode), '');

update public.product_variants
set sku = nullif(trim(sku), '')
where sku is not null and sku is distinct from nullif(trim(sku), '');

-- Pre-flight collision detector: refuses index creation with an actionable
-- report listing offending rows if any existing catalogue data has duplicate
-- SKUs or barcodes within/across products and product_variants.
do $$
declare
  v_dup_product_sku text;
  v_dup_variant_sku text;
  v_dup_product_bc text;
  v_dup_variant_bc text;
  v_cross_bc text;
  v_report text := '';
begin
  select string_agg(format('%s (rows: %s)', norm_code, ids), '; ')
  into v_dup_product_sku
  from (
    select lower(trim(sku)) as norm_code, string_agg(id::text || ' [' || name || ']', ', ') as ids
    from public.products
    where sku is not null and trim(sku) <> ''
    group by lower(trim(sku))
    having count(*) > 1
  ) sub;

  select string_agg(format('%s (variant rows: %s)', norm_code, ids), '; ')
  into v_dup_variant_sku
  from (
    select lower(trim(sku)) as norm_code, string_agg(id::text || ' [' || variant_value || ']', ', ') as ids
    from public.product_variants
    where sku is not null and trim(sku) <> ''
    group by lower(trim(sku))
    having count(*) > 1
  ) sub;

  select string_agg(format('%s (rows: %s)', norm_code, ids), '; ')
  into v_dup_product_bc
  from (
    select lower(trim(barcode)) as norm_code, string_agg(id::text || ' [' || name || ']', ', ') as ids
    from public.products
    where barcode is not null and trim(barcode) <> ''
    group by lower(trim(barcode))
    having count(*) > 1
  ) sub;

  select string_agg(format('%s (variant rows: %s)', norm_code, ids), '; ')
  into v_dup_variant_bc
  from (
    select lower(trim(barcode)) as norm_code, string_agg(id::text || ' [' || variant_value || ']', ', ') as ids
    from public.product_variants
    where barcode is not null and trim(barcode) <> ''
    group by lower(trim(barcode))
    having count(*) > 1
  ) sub;

  select string_agg(format('%s (product %s vs variant %s)', lower(trim(p.barcode)), p.id, pv.id), '; ')
  into v_cross_bc
  from public.products p
  join public.product_variants pv
    on pv.barcode is not null
   and trim(pv.barcode) <> ''
   and lower(trim(pv.barcode)) = lower(trim(p.barcode))
  where p.barcode is not null and trim(p.barcode) <> '';

  if v_dup_product_sku is not null then
    v_report := v_report || ' | Duplicate products.sku: ' || v_dup_product_sku;
  end if;
  if v_dup_variant_sku is not null then
    v_report := v_report || ' | Duplicate product_variants.sku: ' || v_dup_variant_sku;
  end if;
  if v_dup_product_bc is not null then
    v_report := v_report || ' | Duplicate products.barcode: ' || v_dup_product_bc;
  end if;
  if v_dup_variant_bc is not null then
    v_report := v_report || ' | Duplicate product_variants.barcode: ' || v_dup_variant_bc;
  end if;
  if v_cross_bc is not null then
    v_report := v_report || ' | Cross-table barcode collision (products <-> product_variants): ' || v_cross_bc;
  end if;

  if v_report <> '' then
    raise exception 'Catalog SKU/Barcode uniqueness pre-check failed. Resolve duplicate codes manually without deleting inventory:%', v_report
      using errcode = '23505';
  end if;
end $$;

create unique index if not exists idx_products_barcode_unique
  on public.products (lower(trim(barcode)))
  where barcode is not null and trim(barcode) <> '';

create unique index if not exists idx_product_variants_barcode_unique
  on public.product_variants (lower(trim(barcode)))
  where barcode is not null and trim(barcode) <> '';

drop index if exists public.idx_products_sku_lookup;
create unique index if not exists idx_products_sku_unique
  on public.products (lower(trim(sku)))
  where sku is not null and trim(sku) <> '';

drop index if exists public.idx_product_variants_sku_lookup;
create unique index if not exists idx_product_variants_sku_unique
  on public.product_variants (lower(trim(sku)))
  where sku is not null and trim(sku) <> '';

-- Cross-table barcode uniqueness trigger for direct SQL / client writes
create or replace function public.enforce_cross_table_barcode_uniqueness()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text;
begin
  new.barcode := nullif(trim(coalesce(new.barcode, '')), '');
  if new.barcode is null then
    return new;
  end if;

  if length(new.barcode) > 64 or new.barcode ~ '\s' then
    raise exception 'Barcode must be at most 64 non-whitespace characters.' using errcode = '22023';
  end if;

  v_norm := lower(new.barcode);

  if tg_table_name = 'products' then
    if exists (
      select 1 from public.product_variants pv
      where pv.barcode is not null and lower(trim(pv.barcode)) = v_norm
    ) then
      raise exception 'Barcode "%" is already assigned to a product variant.', new.barcode using errcode = '23505';
    end if;
  elsif tg_table_name = 'product_variants' then
    if exists (
      select 1 from public.products p
      where p.barcode is not null and lower(trim(p.barcode)) = v_norm
    ) then
      raise exception 'Barcode "%" is already assigned to a parent product.', new.barcode using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_products_cross_barcode_unique on public.products;
create trigger trg_products_cross_barcode_unique
  before insert or update of barcode on public.products
  for each row execute function public.enforce_cross_table_barcode_uniqueness();

drop trigger if exists trg_product_variants_cross_barcode_unique on public.product_variants;
create trigger trg_product_variants_cross_barcode_unique
  before insert or update of barcode on public.product_variants
  for each row execute function public.enforce_cross_table_barcode_uniqueness();

-- ------------------------------------------------------------------------------
-- 2. EXPAND ADMIN_PROFILES FOR MULTI-STAFF POS & HARDENED RBAC HELPERS
-- ------------------------------------------------------------------------------
alter table public.admin_profiles add column if not exists full_name text;
alter table public.admin_profiles add column if not exists email text;
alter table public.admin_profiles add column if not exists staff_code text;
alter table public.admin_profiles add column if not exists is_active boolean not null default true;
alter table public.admin_profiles add column if not exists updated_at timestamp with time zone default timezone('utc'::text, now()) not null;

do $$
declare
  v_dup_staff text;
begin
  select string_agg(format('%s (rows: %s)', norm_code, ids), '; ')
  into v_dup_staff
  from (
    select upper(trim(staff_code)) as norm_code, string_agg(user_id::text, ', ') as ids
    from public.admin_profiles
    where staff_code is not null and trim(staff_code) <> ''
    group by upper(trim(staff_code))
    having count(*) > 1
  ) sub;

  if v_dup_staff is not null then
    raise exception 'Duplicate admin_profiles.staff_code detected: %', v_dup_staff using errcode = '23505';
  end if;
end $$;

create unique index if not exists idx_admin_profiles_staff_code_unique
  on public.admin_profiles (upper(trim(staff_code)))
  where staff_code is not null and trim(staff_code) <> '';

do $$
declare
  con record;
begin
  for con in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.admin_profiles drop constraint if exists %I;', con.conname);
  end loop;
end $$;

alter table public.admin_profiles
  add constraint admin_profiles_role_check
  check (role in ('super_admin', 'admin', 'manager', 'cashier', 'inventory_clerk'));

create or replace function public.is_novaluxe_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role in ('admin', 'super_admin')
      and ap.is_active = true
  );
$$;

create or replace function public.is_novaluxe_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role in ('admin', 'super_admin', 'manager')
      and ap.is_active = true
  );
$$;

create or replace function public.is_novaluxe_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role = 'super_admin'
      and ap.is_active = true
  );
$$;

create or replace function public.is_novaluxe_pos_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role in ('super_admin', 'admin', 'manager', 'cashier')
      and ap.is_active = true
  );
$$;

create or replace function public.is_novaluxe_inventory_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role in ('super_admin', 'admin', 'manager', 'inventory_clerk')
      and ap.is_active = true
  );
$$;

revoke all on function public.is_novaluxe_admin() from public, anon;
grant execute on function public.is_novaluxe_admin() to authenticated, service_role;

revoke all on function public.is_novaluxe_super_admin() from public, anon;
grant execute on function public.is_novaluxe_super_admin() to authenticated, service_role;

revoke all on function public.is_novaluxe_pos_staff() from public, anon;
grant execute on function public.is_novaluxe_pos_staff() to authenticated, service_role;

revoke all on function public.is_novaluxe_inventory_staff() from public, anon;
grant execute on function public.is_novaluxe_inventory_staff() to authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. ADMINISTRATOR-CONFIGURED EXCHANGE RATES (USD -> LRD, ZERO HARDCODED RATES)
-- ------------------------------------------------------------------------------
create table if not exists public.exchange_rates (
  id uuid primary key default uuid_generate_v4(),
  base_currency text not null default 'USD',
  quote_currency text not null default 'LRD',
  rate numeric(12, 4) not null check (rate > 0),
  lrd_rounding_step integer not null default 5 check (lrd_rounding_step in (1, 5, 10, 50, 100)),
  is_active boolean not null default true,
  updated_by text,
  updated_by_email text,
  notes text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create unique index if not exists idx_exchange_rates_single_active
  on public.exchange_rates (base_currency, quote_currency)
  where is_active = true;

alter table public.exchange_rates enable row level security;
revoke all on table public.exchange_rates from anon;

drop policy if exists "POS staff can view exchange rates" on public.exchange_rates;
drop policy if exists "Super admins can insert exchange rates" on public.exchange_rates;
drop policy if exists "Super admins can update exchange rates" on public.exchange_rates;
drop policy if exists "Super admins can delete exchange rates" on public.exchange_rates;

create policy "POS staff can view exchange rates"
  on public.exchange_rates for select to authenticated
  using (public.is_novaluxe_pos_staff());

create policy "Super admins can insert exchange rates"
  on public.exchange_rates for insert to authenticated
  with check (public.is_novaluxe_super_admin());

create policy "Super admins can update exchange rates"
  on public.exchange_rates for update to authenticated
  using (public.is_novaluxe_super_admin())
  with check (public.is_novaluxe_super_admin());

create policy "Super admins can delete exchange rates"
  on public.exchange_rates for delete to authenticated
  using (public.is_novaluxe_super_admin());

-- ------------------------------------------------------------------------------
-- 4. EXTEND ORDERS & ORDER_ITEMS + WIDEN MONETARY PRECISION TO NUMERIC(14, 2)
-- ------------------------------------------------------------------------------
alter table public.orders add column if not exists sales_channel text not null default 'online';
alter table public.orders add column if not exists staff_user_id text;
alter table public.orders add column if not exists staff_email text;
alter table public.orders add column if not exists staff_name text;
alter table public.orders add column if not exists payment_method text not null default 'Online Checkout';
alter table public.orders add column if not exists payment_reference text;
alter table public.orders add column if not exists payment_verified_at timestamp with time zone;
alter table public.orders add column if not exists payment_verified_by text;
alter table public.orders add column if not exists payment_verified_by_email text;
alter table public.orders add column if not exists discount_amount numeric(14, 2) not null default 0.00;
alter table public.orders add column if not exists discount_reason text;
alter table public.orders add column if not exists exchange_rate_lrd numeric(12, 4);
alter table public.orders add column if not exists lrd_rounding_step integer;
alter table public.orders add column if not exists base_subtotal_usd numeric(14, 2);
alter table public.orders add column if not exists base_discount_usd numeric(14, 2);
alter table public.orders add column if not exists base_total_usd numeric(14, 2);
alter table public.orders add column if not exists amount_tendered numeric(14, 2) not null default 0.00;
alter table public.orders add column if not exists change_due numeric(14, 2) not null default 0.00;
alter table public.orders add column if not exists cancelled_at timestamp with time zone;
alter table public.orders add column if not exists cancelled_by text;
alter table public.orders add column if not exists cancelled_by_email text;
alter table public.orders add column if not exists cancel_reason text;
alter table public.orders add column if not exists voided_at timestamp with time zone;
alter table public.orders add column if not exists voided_by text;
alter table public.orders add column if not exists voided_by_email text;
alter table public.orders add column if not exists void_reason text;
alter table public.orders add column if not exists stock_restored_at timestamp with time zone;

-- Widen existing numeric(10, 2) monetary columns cleanly to support multi-item LRD totals
alter table public.orders alter column delivery_fee type numeric(14, 2);
alter table public.orders alter column subtotal type numeric(14, 2);
alter table public.orders alter column total_amount type numeric(14, 2);
alter table public.orders alter column discount_amount type numeric(14, 2);
alter table public.orders alter column base_subtotal_usd type numeric(14, 2);
alter table public.orders alter column base_discount_usd type numeric(14, 2);
alter table public.orders alter column base_total_usd type numeric(14, 2);

alter table public.order_items alter column unit_price type numeric(14, 2);
alter table public.order_items alter column subtotal type numeric(14, 2);

alter table public.orders alter column customer_phone drop not null;

do $$
declare
  con record;
begin
  for con in
    select conname, pg_get_constraintdef(oid) as def
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%delivery_method%'
        or pg_get_constraintdef(oid) ilike '%sales_channel%'
        or pg_get_constraintdef(oid) ilike '%payment_method%'
        or pg_get_constraintdef(oid) ilike '%order_status%'
      )
  loop
    execute format('alter table public.orders drop constraint if exists %I;', con.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_sales_channel_check
  check (sales_channel in ('online', 'pos'));

alter table public.orders
  add constraint orders_delivery_method_check
  check (delivery_method in ('Delivery', 'Pickup', 'In-Store'));

alter table public.orders
  add constraint orders_payment_method_check
  check (payment_method in ('Cash', 'Mobile Money', 'Card / POS Terminal', 'Bank Transfer', 'Online Checkout'));

alter table public.orders
  add constraint orders_order_status_check
  check (order_status in ('Pending', 'Confirmed', 'Processing', 'Ready for Pickup', 'Out for Delivery', 'Completed', 'Cancelled', 'Voided', 'Refunded'));

alter table public.orders
  drop constraint if exists orders_online_phone_required_check;

alter table public.orders
  add constraint orders_online_phone_required_check
  check (sales_channel = 'pos' or length(trim(coalesce(customer_phone, ''))) >= 7) not valid;

create index if not exists idx_orders_sales_channel_created
  on public.orders (sales_channel, created_at desc);

create index if not exists idx_orders_staff_user
  on public.orders (staff_user_id)
  where staff_user_id is not null;

alter table public.order_items add column if not exists variant_id uuid references public.product_variants(id) on delete set null;
alter table public.order_items add column if not exists sku_snapshot text;
alter table public.order_items add column if not exists barcode_snapshot text;

-- CASHIER CUSTOMER-DATA RESTRICTION:
-- Cashiers can ONLY read POS sales rows (sales_channel = 'pos') and their items,
-- protecting online customer names, phones, emails, addresses, and notes at RLS level.
-- Admins/managers/super_admins retain full visibility via is_novaluxe_admin().
drop policy if exists "POS staff can view orders" on public.orders;
create policy "POS staff can view orders"
  on public.orders for select to authenticated
  using (
    public.is_novaluxe_admin()
    or (public.is_novaluxe_pos_staff() and sales_channel = 'pos')
  );

drop policy if exists "POS staff can view order items" on public.order_items;
create policy "POS staff can view order items"
  on public.order_items for select to authenticated
  using (
    public.is_novaluxe_admin()
    or (
      public.is_novaluxe_pos_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_items.order_id
          and o.sales_channel = 'pos'
      )
    )
  );

-- Database-level order integrity guard: prevents direct client-side terminal state changes or payment status tampering
create or replace function public.guard_orders_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  -- Block any direct client-side modification of protected financial, payment, attribution, and audit columns
  if (
    old.subtotal is distinct from new.subtotal or
    old.total_amount is distinct from new.total_amount or
    old.discount_amount is distinct from new.discount_amount or
    old.discount_reason is distinct from new.discount_reason or
    old.currency is distinct from new.currency or
    old.exchange_rate_lrd is distinct from new.exchange_rate_lrd or
    old.lrd_rounding_step is distinct from new.lrd_rounding_step or
    old.base_subtotal_usd is distinct from new.base_subtotal_usd or
    old.base_total_usd is distinct from new.base_total_usd or
    old.payment_method is distinct from new.payment_method or
    old.payment_status is distinct from new.payment_status or
    old.payment_reference is distinct from new.payment_reference or
    old.amount_tendered is distinct from new.amount_tendered or
    old.change_due is distinct from new.change_due or
    old.sales_channel is distinct from new.sales_channel or
    old.staff_user_id is distinct from new.staff_user_id or
    old.staff_email is distinct from new.staff_email or
    old.staff_name is distinct from new.staff_name or
    old.voided_at is distinct from new.voided_at or
    old.voided_by_email is distinct from new.voided_by_email or
    old.void_reason is distinct from new.void_reason or
    old.payment_verified_at is distinct from new.payment_verified_at or
    old.stock_restored_at is distinct from new.stock_restored_at
  ) then
    raise exception 'Direct client-side modification of protected order financial, payment, attribution, or audit fields is prohibited.'
      using errcode = '42501';
  end if;

  if old.order_status in ('Cancelled', 'Voided', 'Refunded') then
    if new.order_status is distinct from old.order_status or new.payment_status is distinct from old.payment_status then
      raise exception 'Order "%" is in terminal state (%) and cannot be modified directly.', old.order_reference, old.order_status
        using errcode = '42501';
    end if;
  end if;

  if new.order_status in ('Cancelled', 'Voided', 'Refunded') and old.order_status not in ('Cancelled', 'Voided', 'Refunded') then
    raise exception 'Direct client transition to terminal state (%) is prohibited. Use authorized cancellation/void workflows.', new.order_status
      using errcode = '42501';
  end if;

  if new.payment_status = 'Paid' and old.payment_status <> 'Paid' then
    raise exception 'Direct payment settlement to Paid is prohibited. Use verify_order_payment workflow.', new.payment_status
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_orders_mutation on public.orders;
create trigger trg_guard_orders_mutation
  before update on public.orders
  for each row execute function public.guard_orders_mutation();

-- ------------------------------------------------------------------------------
-- 5. SHARED APPEND-ONLY INVENTORY MOVEMENTS LEDGER (ON DELETE SET NULL + SNAPSHOTS)
-- ------------------------------------------------------------------------------
create table if not exists public.inventory_movements (
  id uuid primary key default uuid_generate_v4(),
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name_snapshot text,
  sku_snapshot text,
  movement_type text not null check (
    movement_type in (
      'online_sale',
      'pos_sale',
      'online_cancel_restore',
      'pos_void_restore',
      'restock',
      'adjustment',
      'damage',
      'initial_seed'
    )
  ),
  quantity_delta integer not null,
  stock_before integer not null,
  stock_after integer not null,
  reference_type text,
  reference_id uuid,
  reference_code text,
  reason text,
  performed_by text,
  performed_by_email text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Upgrade pre-existing inventory_movements if previously created with NOT NULL / ON DELETE CASCADE
alter table public.inventory_movements add column if not exists product_name_snapshot text;
alter table public.inventory_movements add column if not exists sku_snapshot text;
alter table public.inventory_movements alter column product_id drop not null;

do $$
declare
  con record;
begin
  for con in
    select conname
    from pg_constraint
    where conrelid = 'public.inventory_movements'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%product_id%'
  loop
    execute format('alter table public.inventory_movements drop constraint if exists %I;', con.conname);
  end loop;
end $$;

alter table public.inventory_movements
  add constraint inventory_movements_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null;

update public.inventory_movements im
set
  product_name_snapshot = coalesce(im.product_name_snapshot, p.name),
  sku_snapshot = coalesce(im.sku_snapshot, nullif(trim(pv.sku), ''), p.sku)
from public.products p
left join public.product_variants pv on pv.id = im.variant_id
where im.product_id = p.id
  and (im.product_name_snapshot is null or im.sku_snapshot is null);

create index if not exists idx_inventory_movements_product_created
  on public.inventory_movements (product_id, created_at desc);

create index if not exists idx_inventory_movements_reference
  on public.inventory_movements (reference_id)
  where reference_id is not null;

alter table public.inventory_movements enable row level security;
revoke insert, update, delete on table public.inventory_movements from anon, authenticated;
grant select on table public.inventory_movements to authenticated;

drop policy if exists "Staff can view inventory movements" on public.inventory_movements;
create policy "Staff can view inventory movements"
  on public.inventory_movements for select to authenticated
  using (public.is_novaluxe_pos_staff() or public.is_novaluxe_admin() or public.is_novaluxe_inventory_staff());

-- ------------------------------------------------------------------------------
-- 6. VARIANT-PARENT STOCK CONSISTENCY TRIGGER + IDEMPOTENT INITIAL_SEED BACKFILL
--    Authoritative model:
--      - If a product has rows in public.product_variants, products.stock_quantity
--        MUST ALWAYS equal SUM(product_variants.stock_quantity).
--      - If a product has NO variants, products.stock_quantity is authoritative.
-- ------------------------------------------------------------------------------
create or replace function public.sync_parent_stock_from_variants()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pid uuid;
  v_sum integer;
begin
  perform set_config('novaluxe.syncing_variant_stock', '1', true);

  if tg_op = 'UPDATE' and new.product_id is distinct from old.product_id then
    select coalesce(sum(pv.stock_quantity), 0)::integer
    into v_sum
    from public.product_variants pv
    where pv.product_id = old.product_id;

    update public.products
    set stock_quantity = v_sum
    where id = old.product_id;
  end if;

  v_pid := case when tg_op = 'DELETE' then old.product_id else new.product_id end;

  if v_pid is not null then
    select coalesce(sum(pv.stock_quantity), 0)::integer
    into v_sum
    from public.product_variants pv
    where pv.product_id = v_pid;

    update public.products
    set stock_quantity = v_sum
    where id = v_pid;
  end if;

  perform set_config('novaluxe.syncing_variant_stock', '0', true);
  return coalesce(new, old);
end;
$$;

create or replace function public.guard_parent_stock_when_variants_exist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_sum integer;
begin
  if current_setting('novaluxe.syncing_variant_stock', true) = '1' then
    return new;
  end if;

  if new.stock_quantity is distinct from old.stock_quantity
     and exists (select 1 from public.product_variants pv where pv.product_id = new.id) then
    select coalesce(sum(pv.stock_quantity), 0)::integer
    into v_expected_sum
    from public.product_variants pv
    where pv.product_id = new.id;

    if new.stock_quantity <> v_expected_sum then
      raise exception 'Parent stock_quantity (%) for "%" must match the sum of variant stocks (%). Adjust variant stock directly.', new.stock_quantity, new.name, v_expected_sum
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

-- Sync any pre-existing variant-parent drift BEFORE attaching strict guard triggers
update public.products p
set stock_quantity = sub.variant_sum
from (
  select pv.product_id, coalesce(sum(pv.stock_quantity), 0)::integer as variant_sum
  from public.product_variants pv
  group by pv.product_id
) sub
where p.id = sub.product_id
  and p.stock_quantity <> sub.variant_sum;

drop trigger if exists trg_sync_parent_stock_from_variants on public.product_variants;
create trigger trg_sync_parent_stock_from_variants
  after insert or update of stock_quantity, product_id or delete on public.product_variants
  for each row execute function public.sync_parent_stock_from_variants();

drop trigger if exists trg_guard_parent_stock_when_variants_exist on public.products;
create trigger trg_guard_parent_stock_when_variants_exist
  before update of stock_quantity on public.products
  for each row execute function public.guard_parent_stock_when_variants_exist();

-- One-time, idempotent initial_seed backfill:
--   A) Single-SKU products WITHOUT variants receive one parent initial_seed line.
--   B) Variant products receive initial_seed lines ONLY per variant (never parent + variant).
insert into public.inventory_movements (
  product_id,
  variant_id,
  product_name_snapshot,
  sku_snapshot,
  movement_type,
  quantity_delta,
  stock_before,
  stock_after,
  reference_type,
  reference_id,
  reference_code,
  reason,
  performed_by,
  performed_by_email
)
select
  p.id,
  null,
  p.name,
  p.sku,
  'initial_seed',
  p.stock_quantity,
  0,
  p.stock_quantity,
  'initial_seed',
  p.id,
  p.sku,
  'Initial pre-POS inventory ledger backfill',
  'migration-20261120',
  null
from public.products p
where p.stock_quantity > 0
  and not exists (select 1 from public.product_variants pv where pv.product_id = p.id)
  and not exists (
    select 1 from public.inventory_movements im
    where im.product_id = p.id
      and im.variant_id is null
      and im.movement_type = 'initial_seed'
  );

insert into public.inventory_movements (
  product_id,
  variant_id,
  product_name_snapshot,
  sku_snapshot,
  movement_type,
  quantity_delta,
  stock_before,
  stock_after,
  reference_type,
  reference_id,
  reference_code,
  reason,
  performed_by,
  performed_by_email
)
select
  pv.product_id,
  pv.id,
  p.name,
  coalesce(nullif(trim(pv.sku), ''), p.sku),
  'initial_seed',
  pv.stock_quantity,
  0,
  pv.stock_quantity,
  'initial_seed',
  pv.id,
  coalesce(nullif(trim(pv.sku), ''), p.sku),
  'Initial pre-POS variant inventory ledger backfill',
  'migration-20261120',
  null
from public.product_variants pv
join public.products p on p.id = pv.product_id
where pv.stock_quantity > 0
  and not exists (
    select 1 from public.inventory_movements im
    where im.variant_id = pv.id
      and im.movement_type = 'initial_seed'
  );

-- ------------------------------------------------------------------------------
-- RECONCILIATION QUERY (Run in SQL Editor after applying migration to verify ledger parity):
--
--   -- 1. Single-SKU product stock vs inventory_movements ledger balance:
--   select p.id, p.name, p.sku, p.stock_quantity as live_stock,
--          coalesce(sum(im.quantity_delta), 0) as ledger_sum,
--          p.stock_quantity - coalesce(sum(im.quantity_delta), 0) as drift
--   from public.products p
--   left join public.inventory_movements im
--     on im.product_id = p.id and im.variant_id is null
--   where not exists (select 1 from public.product_variants pv where pv.product_id = p.id)
--   group by p.id, p.name, p.sku, p.stock_quantity
--   having p.stock_quantity <> coalesce(sum(im.quantity_delta), 0);
--
--   -- 2. Variant stock & parent rollup vs inventory_movements ledger balance:
--   select pv.id as variant_id, p.name, pv.variant_value, pv.stock_quantity as live_variant_stock,
--          coalesce(sum(im.quantity_delta), 0) as ledger_sum,
--          pv.stock_quantity - coalesce(sum(im.quantity_delta), 0) as drift
--   from public.product_variants pv
--   join public.products p on p.id = pv.product_id
--   left join public.inventory_movements im on im.variant_id = pv.id
--   group by pv.id, p.name, pv.variant_value, pv.stock_quantity
--   having pv.stock_quantity <> coalesce(sum(im.quantity_delta), 0);
--
--   -- 3. Parent product sum check for variant products:
--   select p.id, p.name, p.stock_quantity as parent_stock,
--          coalesce(sum(pv.stock_quantity), 0) as variant_sum
--   from public.products p
--   join public.product_variants pv on pv.product_id = p.id
--   group by p.id, p.name, p.stock_quantity
--   having p.stock_quantity <> coalesce(sum(pv.stock_quantity), 0);
-- ------------------------------------------------------------------------------

-- ------------------------------------------------------------------------------
-- 7. EXCHANGE RATE CONFIGURATION RPC (SERVICE_ROLE ONLY)
-- ------------------------------------------------------------------------------
drop function if exists public.set_active_exchange_rate(numeric, integer, text, text, text);

create or replace function public.set_active_exchange_rate(
  p_rate numeric(12, 4),
  p_lrd_rounding_step integer default 5,
  p_updated_by text default null,
  p_updated_by_email text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_step integer := coalesce(p_lrd_rounding_step, 5);
  v_inserted public.exchange_rates%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: set_active_exchange_rate may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if p_rate is null or p_rate <= 0 or p_rate > 100000 then
    raise exception 'Exchange rate must be greater than 0 and at most 100,000 LRD per 1 USD.' using errcode = '22023';
  end if;

  if v_step not in (1, 5, 10, 50, 100) then
    raise exception 'Rounding step must be 1, 5, 10, 50, or 100 LRD.' using errcode = '22023';
  end if;

  if nullif(trim(coalesce(p_updated_by, '')), '') is null then
    raise exception 'Authenticated staff user ID is required when modifying the FX rate.' using errcode = '22023';
  end if;

  update public.exchange_rates
  set is_active = false
  where base_currency = 'USD'
    and quote_currency = 'LRD'
    and is_active = true;

  insert into public.exchange_rates (
    base_currency,
    quote_currency,
    rate,
    lrd_rounding_step,
    is_active,
    updated_by,
    updated_by_email,
    notes
  ) values (
    'USD',
    'LRD',
    round(p_rate, 4),
    v_step,
    true,
    trim(p_updated_by),
    nullif(trim(coalesce(p_updated_by_email, '')), ''),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_inserted;

  return jsonb_build_object(
    'id', v_inserted.id,
    'baseCurrency', v_inserted.base_currency,
    'quoteCurrency', v_inserted.quote_currency,
    'rate', v_inserted.rate,
    'lrdRoundingStep', v_inserted.lrd_rounding_step,
    'isActive', v_inserted.is_active,
    'updatedBy', v_inserted.updated_by,
    'updatedByEmail', v_inserted.updated_by_email,
    'notes', v_inserted.notes,
    'createdAt', v_inserted.created_at
  );
end;
$$;

revoke all on function public.set_active_exchange_rate(numeric, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.set_active_exchange_rate(numeric, integer, text, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 8. UPDATE save_product_with_images: METADATA EDITS NEVER OVERWRITE LIVE STOCK
-- ------------------------------------------------------------------------------
drop function if exists public.save_product_with_images(
  uuid, text, text, text, numeric, text, uuid, text, text, integer,
  boolean, boolean, boolean, boolean, text, text, text, text, jsonb, jsonb, jsonb, jsonb
);
drop function if exists public.save_product_with_images(
  uuid, text, text, text, numeric, text, uuid, text, text, integer,
  boolean, boolean, boolean, boolean, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
);

create or replace function public.save_product_with_images(
  p_id uuid default null,
  p_name text default null,
  p_slug text default null,
  p_description text default null,
  p_price numeric(10, 2) default null,
  p_currency text default 'USD',
  p_category_id uuid default null,
  p_category_slug text default null,
  p_sku text default '',
  p_stock_quantity integer default 0,
  p_is_available boolean default true,
  p_is_featured boolean default false,
  p_is_new_arrival boolean default false,
  p_is_best_seller boolean default false,
  p_brand text default null,
  p_product_type text default null,
  p_size_or_volume text default null,
  p_specifications text default null,
  p_key_ingredients jsonb default '[]'::jsonb,
  p_features jsonb default '[]'::jsonb,
  p_tags jsonb default '[]'::jsonb,
  p_images jsonb default '[]'::jsonb,
  p_barcode text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_desc text := trim(coalesce(p_description, ''));
  v_currency text := coalesce(nullif(trim(coalesce(p_currency, '')), ''), 'USD');
  v_sku text := nullif(trim(coalesce(p_sku, '')), '');
  v_barcode text := nullif(trim(coalesce(p_barcode, '')), '');
  v_brand text := nullif(trim(coalesce(p_brand, '')), '');
  v_product_type text := nullif(trim(coalesce(p_product_type, '')), '');
  v_size_or_volume text := nullif(trim(coalesce(p_size_or_volume, '')), '');
  v_specifications text := nullif(trim(coalesce(p_specifications, '')), '');
  v_category_id uuid := null;
  v_category_slug text := lower(trim(coalesce(p_category_slug, '')));
  v_key_ingredients jsonb := case when p_key_ingredients is not null and jsonb_typeof(p_key_ingredients) = 'array' then p_key_ingredients else '[]'::jsonb end;
  v_features jsonb := case when p_features is not null and jsonb_typeof(p_features) = 'array' then p_features else '[]'::jsonb end;
  v_tags jsonb := case when p_tags is not null and jsonb_typeof(p_tags) = 'array' then p_tags else '[]'::jsonb end;
  v_clean_images jsonb := '[]'::jsonb;
  v_img text;
  v_existing_id uuid := null;
  v_saved public.products%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_novaluxe_admin() then
    raise exception 'Unauthorized administrative product write.' using errcode = '42501';
  end if;

  if length(v_name) < 2 or length(v_name) > 200 then
    raise exception 'Product name must be between 2 and 200 characters.' using errcode = '22023';
  end if;

  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or length(v_slug) > 160 then
    raise exception 'Product slug must contain lowercase letters, numbers, and hyphens only.' using errcode = '22023';
  end if;

  if length(v_desc) < 2 or length(v_desc) > 5000 then
    raise exception 'Product description must be between 2 and 5000 characters.' using errcode = '22023';
  end if;

  if p_price is null or p_price < 0 or p_price > 1000000 then
    raise exception 'Product price must be between 0 and 1,000,000.' using errcode = '22023';
  end if;

  if p_stock_quantity is null or p_stock_quantity < 0 or p_stock_quantity > 1000000 then
    raise exception 'Product stock_quantity must be between 0 and 1,000,000.' using errcode = '22023';
  end if;

  if v_barcode is not null then
    if length(v_barcode) > 64 or v_barcode ~ '\s' then
      raise exception 'Barcode must be at most 64 non-whitespace characters.' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.product_variants pv
      where pv.barcode is not null
        and lower(trim(pv.barcode)) = lower(v_barcode)
    ) then
      raise exception 'Barcode "%" is already assigned to a product variant.', v_barcode using errcode = '23505';
    end if;
  end if;

  if p_images is null or jsonb_typeof(p_images) <> 'array' or jsonb_array_length(p_images) = 0 or jsonb_array_length(p_images) > 20 then
    raise exception 'Product must include between 1 and 20 valid images.' using errcode = '22023';
  end if;

  for v_img in select value from jsonb_array_elements_text(p_images)
  loop
    v_img := trim(coalesce(v_img, ''));
    if not public.is_approved_novaluxe_media_url(v_img, 'product') then
      raise exception 'Product image URL must be an approved NOVALUXE asset or Supabase Storage URL.' using errcode = '22023';
    end if;
    v_clean_images := v_clean_images || jsonb_build_array(v_img);
  end loop;

  if p_category_id is not null then
    select id into v_category_id from public.categories where id = p_category_id;
  end if;
  if v_category_id is null and v_category_slug <> '' then
    select id into v_category_id from public.categories where slug = v_category_slug;
  end if;
  if v_category_id is null then
    raise exception 'Valid category reference is required to save a product.' using errcode = '22023';
  end if;

  -- Check whether this row already exists BEFORE upsert.
  -- Existing product metadata edits NEVER overwrite live stock_quantity.
  if p_id is not null then
    select id into v_existing_id from public.products where id = p_id for update;
    insert into public.products (
      id, name, slug, description, price, currency, category_id, sku, barcode, stock_quantity,
      is_available, is_featured, is_new_arrival, is_best_seller,
      brand, product_type, size_or_volume, specifications,
      key_ingredients, features, tags
    ) values (
      p_id, v_name, v_slug, v_desc, round(p_price, 2), v_currency, v_category_id, v_sku, v_barcode, p_stock_quantity,
      coalesce(p_is_available, true), coalesce(p_is_featured, false), coalesce(p_is_new_arrival, false), coalesce(p_is_best_seller, false),
      v_brand, v_product_type, v_size_or_volume, v_specifications,
      v_key_ingredients, v_features, v_tags
    )
    on conflict (id) do update set
      name = excluded.name,
      slug = excluded.slug,
      description = excluded.description,
      price = excluded.price,
      currency = excluded.currency,
      category_id = excluded.category_id,
      sku = excluded.sku,
      barcode = excluded.barcode,
      -- stock_quantity intentionally preserved on existing products!
      is_available = excluded.is_available,
      is_featured = excluded.is_featured,
      is_new_arrival = excluded.is_new_arrival,
      is_best_seller = excluded.is_best_seller,
      brand = excluded.brand,
      product_type = excluded.product_type,
      size_or_volume = excluded.size_or_volume,
      specifications = excluded.specifications,
      key_ingredients = excluded.key_ingredients,
      features = excluded.features,
      tags = excluded.tags
    returning * into v_saved;
  else
    select id into v_existing_id from public.products where slug = v_slug for update;
    insert into public.products (
      name, slug, description, price, currency, category_id, sku, barcode, stock_quantity,
      is_available, is_featured, is_new_arrival, is_best_seller,
      brand, product_type, size_or_volume, specifications,
      key_ingredients, features, tags
    ) values (
      v_name, v_slug, v_desc, round(p_price, 2), v_currency, v_category_id, v_sku, v_barcode, p_stock_quantity,
      coalesce(p_is_available, true), coalesce(p_is_featured, false), coalesce(p_is_new_arrival, false), coalesce(p_is_best_seller, false),
      v_brand, v_product_type, v_size_or_volume, v_specifications,
      v_key_ingredients, v_features, v_tags
    )
    on conflict (slug) do update set
      name = excluded.name,
      description = excluded.description,
      price = excluded.price,
      currency = excluded.currency,
      category_id = excluded.category_id,
      sku = excluded.sku,
      barcode = excluded.barcode,
      -- stock_quantity intentionally preserved on existing products!
      is_available = excluded.is_available,
      is_featured = excluded.is_featured,
      is_new_arrival = excluded.is_new_arrival,
      is_best_seller = excluded.is_best_seller,
      brand = excluded.brand,
      product_type = excluded.product_type,
      size_or_volume = excluded.size_or_volume,
      specifications = excluded.specifications,
      key_ingredients = excluded.key_ingredients,
      features = excluded.features,
      tags = excluded.tags
    returning * into v_saved;
  end if;

  -- Only log initial_seed on NEW product creation with positive initial stock
  if v_existing_id is null and v_saved.stock_quantity > 0 then
    insert into public.inventory_movements (
      product_id, product_name_snapshot, sku_snapshot,
      movement_type, quantity_delta, stock_before, stock_after,
      reference_type, reference_id, reference_code, reason, performed_by
    ) values (
      v_saved.id, v_saved.name, v_saved.sku,
      'initial_seed', v_saved.stock_quantity, 0, v_saved.stock_quantity,
      'manual', v_saved.id, v_saved.sku, 'Initial catalog creation stock', coalesce(auth.uid()::text, 'admin')
    );
  end if;

  delete from public.product_images where product_id = v_saved.id;

  insert into public.product_images (product_id, image_url, alt_text, display_order)
  select
    v_saved.id,
    elem.val,
    v_saved.name,
    (elem.ord - 1)::integer
  from jsonb_array_elements_text(v_clean_images) with ordinality as elem(val, ord);

  return jsonb_build_object(
    'id', v_saved.id,
    'category_id', v_saved.category_id,
    'name', v_saved.name,
    'slug', v_saved.slug,
    'sku', v_saved.sku,
    'barcode', v_saved.barcode,
    'price', v_saved.price,
    'stock_quantity', v_saved.stock_quantity,
    'created_at', v_saved.created_at,
    'updated_at', v_saved.updated_at,
    'images', v_clean_images
  );
end;
$$;

revoke all on function public.save_product_with_images(
  uuid, text, text, text, numeric, text, uuid, text, text, integer,
  boolean, boolean, boolean, boolean, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
) from public, anon;

grant execute on function public.save_product_with_images(
  uuid, text, text, text, numeric, text, uuid, text, text, integer,
  boolean, boolean, boolean, boolean, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
) to authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 9. DEDICATED AUTHORIZED STOCK ADJUSTMENT RPC (SERVICE_ROLE ONLY)
--    Computes delta atomically against locked live balance; rejects stale expectations.
-- ------------------------------------------------------------------------------
drop function if exists public.adjust_product_stock(uuid, uuid, text, integer, integer, integer, text, text, text);

create or replace function public.adjust_product_stock(
  p_product_id uuid,
  p_variant_id uuid default null,
  p_adjustment_type text default 'adjustment',
  p_quantity_delta integer default null,
  p_new_quantity integer default null,
  p_expected_stock integer default null,
  p_reason text default '',
  p_staff_user_id text default null,
  p_staff_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := lower(trim(coalesce(p_adjustment_type, 'adjustment')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_staff_id text := nullif(trim(coalesce(p_staff_user_id, '')), '');
  v_staff_email text := nullif(trim(coalesce(p_staff_email, '')), '');
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_has_variants boolean := false;
  v_before integer;
  v_delta integer;
  v_after integer;
  v_movement_type text;
  v_parent_after integer;
  v_sku_snap text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: adjust_product_stock may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if v_staff_id is null then
    raise exception 'Individual staff user attribution is required for stock adjustments.' using errcode = '22023';
  end if;

  if length(v_reason) < 3 or length(v_reason) > 300 then
    raise exception 'A clear stock adjustment reason (3-300 characters) is required.' using errcode = '22023';
  end if;

  if v_type not in ('restock', 'adjustment', 'damage', 'set') then
    raise exception 'Invalid adjustment type "%". Must be restock, adjustment, damage, or set.', v_type using errcode = '22023';
  end if;

  select * into v_product
  from public.products p
  where p.id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found for stock adjustment.' using errcode = '22023';
  end if;

  select exists(select 1 from public.product_variants pv where pv.product_id = p_product_id)
  into v_has_variants;

  if v_has_variants then
    if p_variant_id is null then
      raise exception 'Product "%" tracks stock per variant. Specify the variantId to adjust.', v_product.name using errcode = '22023';
    end if;

    select * into v_variant
    from public.product_variants pv
    where pv.id = p_variant_id and pv.product_id = p_product_id
    for update;

    if not found then
      raise exception 'Specified variant does not belong to "%".', v_product.name using errcode = '22023';
    end if;

    v_before := v_variant.stock_quantity;
    v_sku_snap := coalesce(nullif(trim(v_variant.sku), ''), v_product.sku);
  else
    if p_variant_id is not null then
      raise exception 'Product "%" has no variants; omit variantId.', v_product.name using errcode = '22023';
    end if;
    v_before := v_product.stock_quantity;
    v_sku_snap := v_product.sku;
  end if;

  if p_expected_stock is not null and p_expected_stock <> v_before then
    raise exception 'Live stock changed while you were editing (expected %, live database has %). Refresh and retry.', p_expected_stock, v_before
      using errcode = '40001';
  end if;

  if v_type = 'set' or p_new_quantity is not null then
    if p_new_quantity is null or p_new_quantity < 0 or p_new_quantity > 1000000 then
      raise exception 'Target stock quantity must be an integer between 0 and 1,000,000.' using errcode = '22023';
    end if;
    v_after := p_new_quantity;
    v_delta := v_after - v_before;
  else
    if p_quantity_delta is null or p_quantity_delta = 0 then
      raise exception 'Non-zero quantityDelta is required for stock adjustment.' using errcode = '22023';
    end if;
    if v_type = 'restock' and p_quantity_delta < 0 then
      raise exception 'Restock adjustment must use a positive quantity.' using errcode = '22023';
    end if;
    if v_type = 'damage' and p_quantity_delta > 0 then
      v_delta := -p_quantity_delta;
    else
      v_delta := p_quantity_delta;
    end if;
    v_after := v_before + v_delta;
  end if;

  if v_after < 0 or v_after > 1000000 then
    raise exception 'Adjustment would leave stock invalid (%). Live stock is %.', v_after, v_before using errcode = '22023';
  end if;

  if v_delta = 0 then
    return jsonb_build_object(
      'productId', v_product.id,
      'variantId', case when v_has_variants then v_variant.id else null end,
      'stockBefore', v_before,
      'quantityDelta', 0,
      'stockAfter', v_after,
      'parentStockQuantity', v_product.stock_quantity,
      'unchanged', true
    );
  end if;

  v_movement_type := case
    when v_type = 'restock' then 'restock'
    when v_type = 'damage' then 'damage'
    else 'adjustment'
  end;

  if v_has_variants then
    update public.product_variants
    set stock_quantity = v_after
    where id = v_variant.id;

    select stock_quantity into v_parent_after
    from public.products
    where id = v_product.id;
  else
    update public.products
    set stock_quantity = v_after
    where id = v_product.id
    returning stock_quantity into v_parent_after;
  end if;

  insert into public.inventory_movements (
    product_id,
    variant_id,
    product_name_snapshot,
    sku_snapshot,
    movement_type,
    quantity_delta,
    stock_before,
    stock_after,
    reference_type,
    reference_id,
    reference_code,
    reason,
    performed_by,
    performed_by_email
  ) values (
    v_product.id,
    case when v_has_variants then v_variant.id else null end,
    v_product.name,
    v_sku_snap,
    v_movement_type,
    v_delta,
    v_before,
    v_after,
    'manual_adjustment',
    coalesce(p_variant_id, v_product.id),
    v_sku_snap,
    v_reason,
    v_staff_id,
    v_staff_email
  );

  return jsonb_build_object(
    'productId', v_product.id,
    'variantId', case when v_has_variants then v_variant.id else null end,
    'movementType', v_movement_type,
    'stockBefore', v_before,
    'quantityDelta', v_delta,
    'stockAfter', v_after,
    'parentStockQuantity', v_parent_after,
    'unchanged', false
  );
end;
$$;

revoke all on function public.adjust_product_stock(uuid, uuid, text, integer, integer, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.adjust_product_stock(uuid, uuid, text, integer, integer, integer, text, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 10. ATOMIC ONLINE ORDER CANCELLATION RPC (SERVICE_ROLE ONLY)
--     Locks order, confirms eligibility, prevents duplicate stock restoration,
--     restores variant/product stock in deterministic order & writes ledger rows.
-- ------------------------------------------------------------------------------
drop function if exists public.cancel_online_order(text, text, text, text);

create or replace function public.cancel_online_order(
  p_order_reference text,
  p_reason text,
  p_staff_user_id text,
  p_staff_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_ref text := upper(trim(coalesce(p_order_reference, '')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_staff_id text := nullif(trim(coalesce(p_staff_user_id, '')), '');
  v_staff_email text := nullif(trim(coalesce(p_staff_email, '')), '');
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_order public.orders%rowtype;
  v_line record;
  v_prod public.products%rowtype;
  v_var public.product_variants%rowtype;
  v_stock_before integer;
  v_sku_snap text;
  v_restored_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: cancel_online_order may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if v_staff_id is null then
    raise exception 'Individual staff attribution is required to cancel an online order.' using errcode = '22023';
  end if;

  if length(v_reason) < 3 or length(v_reason) > 300 then
    raise exception 'A cancellation reason (3-300 characters) is required.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.order_reference = v_order_ref
  for update;

  if not found then
    raise exception 'Order "%" was not found.', v_order_ref using errcode = '22023';
  end if;

  if v_order.sales_channel <> 'online' then
    raise exception 'Order "%" is a physical POS receipt. Use the POS Void/Refund workflow instead.', v_order_ref using errcode = '22023';
  end if;

  if v_order.order_status in ('Cancelled', 'Voided', 'Refunded')
     or v_order.stock_restored_at is not null
     or exists (
       select 1 from public.inventory_movements im
       where im.reference_id = v_order.id
         and im.movement_type = 'online_cancel_restore'
     ) then
    raise exception 'Order "%" has already been cancelled and its stock was restored.', v_order_ref using errcode = '23505';
  end if;

  if v_order.order_status = 'Completed' then
    raise exception 'Completed orders cannot be cancelled directly via online order cancellation.', v_order_ref using errcode = '22023';
  end if;

  -- Deterministic lock ordering across products & variants
  for v_line in
    select
      oi.product_id,
      oi.variant_id,
      max(oi.product_name) as product_name,
      max(oi.sku_snapshot) as sku_snapshot,
      sum(oi.quantity)::integer as qty
    from public.order_items oi
    where oi.order_id = v_order.id
    group by oi.product_id, oi.variant_id
    order by coalesce(oi.product_id::text, ''), coalesce(oi.variant_id::text, '')
  loop
    if v_line.product_id is null then
      continue;
    end if;

    select * into v_prod
    from public.products p
    where p.id = v_line.product_id
    for update;

    if not found then
      continue;
    end if;

    if v_line.variant_id is not null then
      select * into v_var
      from public.product_variants pv
      where pv.id = v_line.variant_id and pv.product_id = v_prod.id
      for update;

      if found then
        v_stock_before := v_var.stock_quantity;
        v_sku_snap := coalesce(nullif(trim(v_var.sku), ''), v_line.sku_snapshot, v_prod.sku);

        update public.product_variants
        set stock_quantity = stock_quantity + v_line.qty
        where id = v_var.id;

        insert into public.inventory_movements (
          product_id, variant_id, product_name_snapshot, sku_snapshot,
          movement_type, quantity_delta, stock_before, stock_after,
          reference_type, reference_id, reference_code, reason,
          performed_by, performed_by_email
        ) values (
          v_prod.id, v_var.id, v_prod.name, v_sku_snap,
          'online_cancel_restore', v_line.qty, v_stock_before, v_stock_before + v_line.qty,
          'order_cancel', v_order.id, v_order.order_reference, v_reason,
          v_staff_id, v_staff_email
        );
        v_restored_count := v_restored_count + 1;
        continue;
      end if;
    end if;

    if not exists (select 1 from public.product_variants pv where pv.product_id = v_prod.id) then
      v_stock_before := v_prod.stock_quantity;
      v_sku_snap := coalesce(v_line.sku_snapshot, v_prod.sku);

      update public.products
      set stock_quantity = stock_quantity + v_line.qty
      where id = v_prod.id;

      insert into public.inventory_movements (
        product_id, variant_id, product_name_snapshot, sku_snapshot,
        movement_type, quantity_delta, stock_before, stock_after,
        reference_type, reference_id, reference_code, reason,
        performed_by, performed_by_email
      ) values (
        v_prod.id, null, v_prod.name, v_sku_snap,
        'online_cancel_restore', v_line.qty, v_stock_before, v_stock_before + v_line.qty,
        'order_cancel', v_order.id, v_order.order_reference, v_reason,
        v_staff_id, v_staff_email
      );
      v_restored_count := v_restored_count + 1;
    end if;
  end loop;

  update public.orders
  set
    order_status = 'Cancelled',
    cancelled_at = v_now,
    cancelled_by = v_staff_id,
    cancelled_by_email = v_staff_email,
    cancel_reason = v_reason,
    stock_restored_at = v_now
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'id', v_order.id,
    'orderReference', v_order.order_reference,
    'orderStatus', v_order.order_status,
    'paymentStatus', v_order.payment_status,
    'cancelledAt', v_order.cancelled_at,
    'cancelledBy', v_order.cancelled_by,
    'cancelledByEmail', v_order.cancelled_by_email,
    'cancelReason', v_order.cancel_reason,
    'stockRestoredAt', v_order.stock_restored_at,
    'restoredLines', v_restored_count
  );
end;
$$;

revoke all on function public.cancel_online_order(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cancel_online_order(text, text, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 11. ATOMIC POS VOID & REFUND RPC (SERVICE_ROLE ONLY, PRESERVES AUDIT TRAIL)
-- ------------------------------------------------------------------------------
drop function if exists public.void_pos_order(text, text, text, text, text);

create or replace function public.void_pos_order(
  p_order_reference text,
  p_target_status text default 'Voided',
  p_reason text default '',
  p_staff_user_id text default null,
  p_staff_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_ref text := upper(trim(coalesce(p_order_reference, '')));
  v_target_status text := initcap(trim(coalesce(p_target_status, 'Voided')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_staff_id text := nullif(trim(coalesce(p_staff_user_id, '')), '');
  v_staff_email text := nullif(trim(coalesce(p_staff_email, '')), '');
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_order public.orders%rowtype;
  v_line record;
  v_prod public.products%rowtype;
  v_var public.product_variants%rowtype;
  v_stock_before integer;
  v_sku_snap text;
  v_restored_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: void_pos_order may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if v_staff_id is null then
    raise exception 'Individual staff attribution is required to void or refund a POS sale.' using errcode = '22023';
  end if;

  if v_target_status not in ('Voided', 'Refunded') then
    raise exception 'Target POS status must be Voided or Refunded.' using errcode = '22023';
  end if;

  if length(v_reason) < 3 or length(v_reason) > 300 then
    raise exception 'A void or refund reason (3-300 characters) is required.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.order_reference = v_order_ref
  for update;

  if not found then
    raise exception 'POS receipt "%" was not found.', v_order_ref using errcode = '22023';
  end if;

  if v_order.sales_channel <> 'pos' then
    raise exception 'Order "%" is an online storefront order. Use cancel_online_order instead.', v_order_ref using errcode = '22023';
  end if;

  if v_order.order_status in ('Voided', 'Refunded', 'Cancelled')
     or v_order.stock_restored_at is not null
     or exists (
       select 1 from public.inventory_movements im
       where im.reference_id = v_order.id
         and im.movement_type = 'pos_void_restore'
     ) then
    raise exception 'POS sale "%" has already been voided/refunded and its stock was restored.', v_order_ref using errcode = '23505';
  end if;

  -- Restore stock in deterministic ascending (product_id, variant_id) order
  for v_line in
    select
      oi.product_id,
      oi.variant_id,
      max(oi.product_name) as product_name,
      max(oi.sku_snapshot) as sku_snapshot,
      sum(oi.quantity)::integer as qty
    from public.order_items oi
    where oi.order_id = v_order.id
    group by oi.product_id, oi.variant_id
    order by coalesce(oi.product_id::text, ''), coalesce(oi.variant_id::text, '')
  loop
    if v_line.product_id is null then
      continue;
    end if;

    select * into v_prod
    from public.products p
    where p.id = v_line.product_id
    for update;

    if not found then
      continue;
    end if;

    if v_line.variant_id is not null then
      select * into v_var
      from public.product_variants pv
      where pv.id = v_line.variant_id and pv.product_id = v_prod.id
      for update;

      if found then
        v_stock_before := v_var.stock_quantity;
        v_sku_snap := coalesce(nullif(trim(v_var.sku), ''), v_line.sku_snapshot, v_prod.sku);

        update public.product_variants
        set stock_quantity = stock_quantity + v_line.qty
        where id = v_var.id;

        insert into public.inventory_movements (
          product_id, variant_id, product_name_snapshot, sku_snapshot,
          movement_type, quantity_delta, stock_before, stock_after,
          reference_type, reference_id, reference_code, reason,
          performed_by, performed_by_email
        ) values (
          v_prod.id, v_var.id, v_prod.name, v_sku_snap,
          'pos_void_restore', v_line.qty, v_stock_before, v_stock_before + v_line.qty,
          'pos_void', v_order.id, v_order.order_reference, v_target_status || ': ' || v_reason,
          v_staff_id, v_staff_email
        );
        v_restored_count := v_restored_count + 1;
        continue;
      end if;
    end if;

    if not exists (select 1 from public.product_variants pv where pv.product_id = v_prod.id) then
      v_stock_before := v_prod.stock_quantity;
      v_sku_snap := coalesce(v_line.sku_snapshot, v_prod.sku);

      update public.products
      set stock_quantity = stock_quantity + v_line.qty
      where id = v_prod.id;

      insert into public.inventory_movements (
        product_id, variant_id, product_name_snapshot, sku_snapshot,
        movement_type, quantity_delta, stock_before, stock_after,
        reference_type, reference_id, reference_code, reason,
        performed_by, performed_by_email
      ) values (
        v_prod.id, null, v_prod.name, v_sku_snap,
        'pos_void_restore', v_line.qty, v_stock_before, v_stock_before + v_line.qty,
        'pos_void', v_order.id, v_order.order_reference, v_target_status || ': ' || v_reason,
        v_staff_id, v_staff_email
      );
      v_restored_count := v_restored_count + 1;
    end if;
  end loop;

  update public.orders
  set
    order_status = v_target_status,
    voided_at = v_now,
    voided_by = v_staff_id,
    voided_by_email = v_staff_email,
    void_reason = v_reason,
    stock_restored_at = v_now
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'id', v_order.id,
    'orderReference', v_order.order_reference,
    'salesChannel', v_order.sales_channel,
    'orderStatus', v_order.order_status,
    'paymentStatus', v_order.payment_status,
    'voidedAt', v_order.voided_at,
    'voidedBy', v_order.voided_by,
    'voidedByEmail', v_order.voided_by_email,
    'voidReason', v_order.void_reason,
    'stockRestoredAt', v_order.stock_restored_at,
    'restoredLines', v_restored_count
  );
end;
$$;

revoke all on function public.void_pos_order(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.void_pos_order(text, text, text, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 12. AUTHORIZED EXTERNAL PAYMENT VERIFICATION RPC (SERVICE_ROLE ONLY)
-- ------------------------------------------------------------------------------
drop function if exists public.verify_order_payment(text, text, text, text);

create or replace function public.verify_order_payment(
  p_order_reference text,
  p_payment_reference text default null,
  p_staff_user_id text default null,
  p_staff_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_ref text := upper(trim(coalesce(p_order_reference, '')));
  v_payment_ref text := nullif(trim(coalesce(p_payment_reference, '')), '');
  v_staff_id text := nullif(trim(coalesce(p_staff_user_id, '')), '');
  v_staff_email text := nullif(trim(coalesce(p_staff_email, '')), '');
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_order public.orders%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: verify_order_payment may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if v_staff_id is null then
    raise exception 'Individual staff attribution is required to verify a payment.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.order_reference = v_order_ref
  for update;

  if not found then
    raise exception 'Order "%" was not found.', v_order_ref using errcode = '22023';
  end if;

  if v_order.order_status in ('Cancelled', 'Voided', 'Refunded') then
    raise exception 'Cancelled, voided, or refunded orders (%) cannot be marked as Paid.', v_order_ref using errcode = '22023';
  end if;

  if v_order.payment_status = 'Paid' then
    return jsonb_build_object(
      'id', v_order.id,
      'orderReference', v_order.order_reference,
      'orderStatus', v_order.order_status,
      'paymentStatus', v_order.payment_status,
      'paymentVerifiedAt', v_order.payment_verified_at,
      'alreadyPaid', true
    );
  end if;

  update public.orders
  set
    payment_status = 'Paid',
    payment_verified_at = v_now,
    payment_verified_by = v_staff_id,
    payment_verified_by_email = v_staff_email,
    payment_reference = coalesce(v_payment_ref, v_order.payment_reference),
    order_status = case
      when v_order.sales_channel = 'pos' and v_order.order_status = 'Confirmed' then 'Completed'
      else v_order.order_status
    end
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'id', v_order.id,
    'orderReference', v_order.order_reference,
    'orderStatus', v_order.order_status,
    'paymentStatus', v_order.payment_status,
    'paymentReference', v_order.payment_reference,
    'paymentVerifiedAt', v_order.payment_verified_at,
    'paymentVerifiedBy', v_order.payment_verified_by,
    'paymentVerifiedByEmail', v_order.payment_verified_by_email,
    'alreadyPaid', false
  );
end;
$$;

revoke all on function public.verify_order_payment(text, text, text, text) from public, anon, authenticated;
grant execute on function public.verify_order_payment(text, text, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 13. UPGRADE create_checkout_order WITH CANONICAL RESOLVED-UUID LOCK ORDER
--     (Eliminates parent/variant drift & slug-vs-uuid deadlock inconsistency)
-- ------------------------------------------------------------------------------
drop function if exists public.create_checkout_order(text, text, text, text, text, text, text, jsonb, text, text);

create or replace function public.create_checkout_order(
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text default null,
  p_delivery_location text default '',
  p_delivery_address text default '',
  p_delivery_method text default 'Delivery',
  p_customer_notes text default null,
  p_items jsonb default '[]'::jsonb,
  p_client_request_id text default null,
  p_client_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_customer_name, ''));
  v_phone text := trim(coalesce(p_customer_phone, ''));
  v_phone_digits text := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  v_email text := nullif(trim(coalesce(p_customer_email, '')), '');
  v_method text := trim(coalesce(p_delivery_method, 'Delivery'));
  v_notes text := nullif(trim(coalesce(p_customer_notes, '')), '');
  v_req_id text := nullif(trim(coalesce(p_client_request_id, '')), '');
  v_norm_loc text;
  v_norm_addr text;
  v_norm_items jsonb;
  v_req_fingerprint text;
  v_location text;
  v_address text;
  v_config jsonb;
  v_currency text := '$';
  v_pickup_enabled boolean := true;
  v_delivery_fee numeric(14, 2) := 0.00;
  v_subtotal numeric(14, 2) := 0.00;
  v_total numeric(14, 2) := 0.00;
  v_item jsonb;
  v_qty integer;
  v_product_id_raw text;
  v_product_slug_raw text;
  v_variant_id_raw text;
  v_variant_name_raw text;
  v_variant_value_raw text;
  v_resolved_pid uuid;
  v_resolved_vid uuid;
  v_resolved_has_variants boolean;
  v_resolved_lines jsonb := '[]'::jsonb;
  v_product record;
  v_variant record;
  v_has_variants boolean;
  v_price_adj numeric(14, 2);
  v_unit_price numeric(14, 2);
  v_line_subtotal numeric(14, 2);
  v_selected_variant text;
  v_validated_items jsonb := '[]'::jsonb;
  v_existing_order record;
  v_existing_items jsonb;
  v_legacy_item_sum integer := 0;
  v_incoming_item_sum integer := 0;
  v_customer_id uuid;
  v_order_id uuid;
  v_order_ref text;
  v_persisted_items jsonb;
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_hdr_ip text := '';
  v_ip_source text;
  v_ip_bucket text;
  v_phone_bucket text;
  v_anon_bucket text;
  v_rl public.checkout_rate_limits%rowtype;
  v_stock_before integer;
begin
  if v_req_id is null or length(v_req_id) < 8 or length(v_req_id) > 128 then
    raise exception 'A valid client request ID (8-128 characters) is required for checkout.' using errcode = '22023';
  end if;

  if length(v_name) < 2 then
    raise exception 'Customer full name must be at least 2 characters.' using errcode = '22023';
  end if;

  if length(v_phone_digits) < 7 then
    raise exception 'Please provide a valid customer phone number (minimum 7 digits).' using errcode = '22023';
  end if;

  if v_method not in ('Delivery', 'Pickup') then
    raise exception 'Invalid delivery method. Must be Delivery or Pickup.' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must include at least one item.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'Order exceeds maximum permitted line items (50).' using errcode = '22023';
  end if;

  v_norm_loc := case
    when v_method = 'Pickup' then 'pickup:store-counter'
    else lower(trim(coalesce(p_delivery_location, '')))
  end;
  v_norm_addr := case
    when v_method = 'Pickup' then 'pickup:store-counter'
    else lower(trim(coalesce(p_delivery_address, '')))
  end;

  with norm_items as (
    select
      lower(trim(coalesce(elem->>'productId', ''))) as pid,
      lower(trim(coalesce(elem->>'slug', ''))) as slug,
      lower(trim(coalesce(elem->>'variantId', ''))) as vid,
      lower(trim(coalesce(elem->>'variantName', ''))) as vname,
      lower(trim(coalesce(elem->>'variantValue', ''))) as vval,
      coalesce((elem->>'quantity')::integer, 0) as qty
    from jsonb_array_elements(p_items) as elem
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'pid', pid,
          'slug', slug,
          'vid', vid,
          'vname', vname,
          'vval', vval,
          'qty', qty
        )
        order by pid, slug, vid, vname, vval, qty
      ),
      '[]'::jsonb
    ),
    coalesce(sum(qty), 0)::integer
  into v_norm_items, v_incoming_item_sum
  from norm_items;

  v_req_fingerprint := encode(
    sha256(
      convert_to(
        jsonb_build_array(
          lower(v_name),
          v_phone_digits,
          lower(coalesce(v_email, '')),
          v_method,
          v_norm_loc,
          v_norm_addr,
          lower(coalesce(v_notes, '')),
          v_norm_items
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform pg_advisory_xact_lock(7042, hashtext(v_req_id));

  select *
  into v_existing_order
  from public.orders o
  where o.client_request_id = v_req_id
  limit 1;

  if found then
    if v_existing_order.request_fingerprint is not null then
      if v_existing_order.request_fingerprint <> v_req_fingerprint then
        raise exception 'Conflicting order details submitted with an existing checkout request ID.' using errcode = '23505';
      end if;
    else
      select coalesce(sum(oi.quantity), 0)::integer
      into v_legacy_item_sum
      from public.order_items oi
      where oi.order_id = v_existing_order.id;

      if lower(trim(coalesce(v_existing_order.customer_name, ''))) <> lower(v_name)
         or regexp_replace(coalesce(v_existing_order.customer_phone, ''), '\D', '', 'g') <> v_phone_digits
         or lower(coalesce(nullif(trim(v_existing_order.customer_email), ''), '')) <> lower(coalesce(v_email, ''))
         or v_existing_order.delivery_method <> v_method
         or (v_method = 'Delivery' and (
              lower(trim(coalesce(v_existing_order.delivery_location, ''))) <> v_norm_loc
              or lower(trim(coalesce(v_existing_order.delivery_address, ''))) <> v_norm_addr
            ))
         or lower(coalesce(nullif(trim(v_existing_order.customer_notes), ''), '')) <> lower(coalesce(v_notes, ''))
         or v_legacy_item_sum <> v_incoming_item_sum then
        raise exception 'Conflicting order details submitted with an existing checkout request ID.' using errcode = '23505';
      end if;
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'orderId', oi.order_id,
          'productId', oi.product_id,
          'productName', oi.product_name,
          'selectedVariant', oi.selected_variant,
          'quantity', oi.quantity,
          'unitPrice', oi.unit_price,
          'subtotal', oi.subtotal
        )
      ),
      '[]'::jsonb
    )
    into v_existing_items
    from public.order_items oi
    where oi.order_id = v_existing_order.id;

    return jsonb_build_object(
      'id', v_existing_order.id,
      'orderReference', v_existing_order.order_reference,
      'customerId', v_existing_order.customer_id,
      'customerName', v_existing_order.customer_name,
      'customerPhone', v_existing_order.customer_phone,
      'customerEmail', v_existing_order.customer_email,
      'deliveryLocation', v_existing_order.delivery_location,
      'deliveryAddress', v_existing_order.delivery_address,
      'deliveryMethod', v_existing_order.delivery_method,
      'deliveryFee', v_existing_order.delivery_fee,
      'subtotal', v_existing_order.subtotal,
      'totalAmount', v_existing_order.total_amount,
      'currency', v_existing_order.currency,
      'orderStatus', v_existing_order.order_status,
      'paymentStatus', v_existing_order.payment_status,
      'customerNotes', v_existing_order.customer_notes,
      'createdAt', v_existing_order.created_at,
      'updatedAt', v_existing_order.updated_at,
      'idempotentReplay', true,
      'items', v_existing_items
    );
  end if;

  delete from public.checkout_rate_limits
  where bucket_key in (
    select crl.bucket_key
    from public.checkout_rate_limits crl
    where crl.window_started_at < v_now - interval '24 hours'
      and (crl.locked_until is null or crl.locked_until < v_now)
    limit 100
  );

  begin
    v_hdr_ip := coalesce(
      nullif(trim((current_setting('request.headers', true)::jsonb)->>'x-real-ip'), ''),
      nullif(trim(split_part(coalesce((current_setting('request.headers', true)::jsonb)->>'x-forwarded-for', ''), ',', 1)), ''),
      ''
    );
  exception when others then
    v_hdr_ip := '';
  end;

  v_ip_source := nullif(trim(coalesce(p_client_ip, '')), '');
  if v_ip_source is null and v_hdr_ip <> '' then
    v_ip_source := md5(v_hdr_ip);
  end if;

  v_phone_bucket := 'phone:' || md5(v_phone_digits);
  perform pg_advisory_xact_lock(7101, hashtext(v_phone_bucket));

  insert into public.checkout_rate_limits (bucket_key, scope, attempt_count, window_started_at, locked_until)
  values (v_phone_bucket, 'phone', 1, v_now, null)
  on conflict (bucket_key) do update
  set
    scope = 'phone',
    attempt_count = case
      when public.checkout_rate_limits.locked_until is not null
           and public.checkout_rate_limits.locked_until > v_now
        then public.checkout_rate_limits.attempt_count
      when public.checkout_rate_limits.window_started_at < v_now - interval '15 minutes'
           or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
        then 1
      else public.checkout_rate_limits.attempt_count + 1
    end,
    window_started_at = case
      when public.checkout_rate_limits.locked_until is not null
           and public.checkout_rate_limits.locked_until > v_now
        then public.checkout_rate_limits.window_started_at
      when public.checkout_rate_limits.window_started_at < v_now - interval '15 minutes'
           or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
        then v_now
      else public.checkout_rate_limits.window_started_at
    end,
    locked_until = case
      when public.checkout_rate_limits.locked_until is not null
           and public.checkout_rate_limits.locked_until > v_now
        then public.checkout_rate_limits.locked_until
      when (
        case
          when public.checkout_rate_limits.window_started_at < v_now - interval '15 minutes'
               or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
            then 1
          else public.checkout_rate_limits.attempt_count + 1
        end
      ) > 5 then v_now + interval '15 minutes'
      else null
    end
  returning * into v_rl;

  if v_rl.locked_until is not null and v_rl.locked_until > v_now then
    return jsonb_build_object(
      'rateLimited', true,
      'retryAfterSec', greatest(1, ceil(extract(epoch from (v_rl.locked_until - v_now)))::integer),
      'error', 'Too many checkout attempts from this phone number. Please wait before placing another order.'
    );
  end if;

  if v_ip_source is not null then
    v_ip_bucket := 'ip:' || v_ip_source;
    perform pg_advisory_xact_lock(7101, hashtext(v_ip_bucket));

    insert into public.checkout_rate_limits (bucket_key, scope, attempt_count, window_started_at, locked_until)
    values (v_ip_bucket, 'ip', 1, v_now, null)
    on conflict (bucket_key) do update
    set
      scope = 'ip',
      attempt_count = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.attempt_count
        when public.checkout_rate_limits.window_started_at < v_now - interval '10 minutes'
             or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
          then 1
        else public.checkout_rate_limits.attempt_count + 1
      end,
      window_started_at = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.window_started_at
        when public.checkout_rate_limits.window_started_at < v_now - interval '10 minutes'
             or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
          then v_now
        else public.checkout_rate_limits.window_started_at
      end,
      locked_until = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.locked_until
        when (
          case
            when public.checkout_rate_limits.window_started_at < v_now - interval '10 minutes'
                 or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
              then 1
            else public.checkout_rate_limits.attempt_count + 1
          end
        ) > 8 then v_now + interval '10 minutes'
        else null
      end
    returning * into v_rl;

    if v_rl.locked_until is not null and v_rl.locked_until > v_now then
      return jsonb_build_object(
        'rateLimited', true,
        'retryAfterSec', greatest(1, ceil(extract(epoch from (v_rl.locked_until - v_now)))::integer),
        'error', 'Too many checkout attempts from this network. Please wait before trying again.'
      );
    end if;
  elsif coalesce(auth.role(), '') <> 'service_role' then
    v_anon_bucket := 'anon:direct';
    perform pg_advisory_xact_lock(7101, hashtext(v_anon_bucket));

    insert into public.checkout_rate_limits (bucket_key, scope, attempt_count, window_started_at, locked_until)
    values (v_anon_bucket, 'anon_direct', 1, v_now, null)
    on conflict (bucket_key) do update
    set
      scope = 'anon_direct',
      attempt_count = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.attempt_count
        when public.checkout_rate_limits.window_started_at < v_now - interval '1 minute'
             or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
          then 1
        else public.checkout_rate_limits.attempt_count + 1
      end,
      window_started_at = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.window_started_at
        when public.checkout_rate_limits.window_started_at < v_now - interval '1 minute'
             or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
          then v_now
        else public.checkout_rate_limits.window_started_at
      end,
      locked_until = case
        when public.checkout_rate_limits.locked_until is not null
             and public.checkout_rate_limits.locked_until > v_now
          then public.checkout_rate_limits.locked_until
        when (
          case
            when public.checkout_rate_limits.window_started_at < v_now - interval '1 minute'
                 or (public.checkout_rate_limits.locked_until is not null and public.checkout_rate_limits.locked_until <= v_now)
              then 1
            else public.checkout_rate_limits.attempt_count + 1
          end
        ) > 10 then v_now + interval '1 minute'
        else null
      end
    returning * into v_rl;

    if v_rl.locked_until is not null and v_rl.locked_until > v_now then
      return jsonb_build_object(
        'rateLimited', true,
        'retryAfterSec', greatest(1, ceil(extract(epoch from (v_rl.locked_until - v_now)))::integer),
        'error', 'Too many checkout attempts. Please use the checkout page or wait a minute.'
      );
    end if;
  end if;

  -- Pre-resolve canonical product_id & variant_id UUIDs BEFORE acquiring any row locks,
  -- so online checkout and POS checkout lock products/variants in the exact same
  -- ascending (product_id::text, variant_id::text) order without slug/UUID deadlocks.
  for v_item in select value as elem from jsonb_array_elements(p_items) as elem
  loop
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty <= 0 or v_qty > 100 then
      raise exception 'Item quantity must be between 1 and 100.' using errcode = '22023';
    end if;

    v_product_id_raw := trim(coalesce(v_item->>'productId', ''));
    v_product_slug_raw := trim(coalesce(v_item->>'slug', ''));
    v_variant_id_raw := trim(coalesce(v_item->>'variantId', ''));
    v_variant_name_raw := trim(coalesce(v_item->>'variantName', ''));
    v_variant_value_raw := trim(coalesce(v_item->>'variantValue', ''));

    v_resolved_pid := null;
    if v_product_id_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select p.id into v_resolved_pid from public.products p where p.id = v_product_id_raw::uuid;
    end if;
    if v_resolved_pid is null and v_product_slug_raw <> '' then
      select p.id into v_resolved_pid from public.products p where p.slug = v_product_slug_raw;
    end if;
    if v_resolved_pid is null then
      raise exception 'Requested product was not found in the live catalog.' using errcode = '22023';
    end if;

    select exists(select 1 from public.product_variants pv where pv.product_id = v_resolved_pid)
    into v_resolved_has_variants;

    v_resolved_vid := null;
    if v_resolved_has_variants then
      if v_variant_id_raw = '' and v_variant_value_raw = '' then
        raise exception 'Please select a valid variant option for this product.' using errcode = '22023';
      end if;
      if v_variant_id_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select pv.id into v_resolved_vid
        from public.product_variants pv
        where pv.id = v_variant_id_raw::uuid and pv.product_id = v_resolved_pid;
      end if;
      if v_resolved_vid is null and v_variant_value_raw <> '' then
        select pv.id into v_resolved_vid
        from public.product_variants pv
        where pv.product_id = v_resolved_pid
          and lower(pv.variant_value) = lower(v_variant_value_raw)
          and (v_variant_name_raw = '' or lower(pv.variant_name) = lower(v_variant_name_raw));
      end if;
      if v_resolved_vid is null then
        raise exception 'Invalid variant selected for requested product.' using errcode = '22023';
      end if;
    else
      if v_variant_id_raw <> '' or v_variant_value_raw <> '' then
        raise exception 'This product does not support selectable variants.' using errcode = '22023';
      end if;
    end if;

    v_resolved_lines := v_resolved_lines || jsonb_build_array(
      jsonb_build_object(
        'productId', lower(v_resolved_pid::text),
        'variantId', coalesce(lower(v_resolved_vid::text), ''),
        'quantity', v_qty
      )
    );
  end loop;

  select setting_value
  into v_config
  from public.site_settings
  where setting_key = 'general_config'
  limit 1;

  v_currency := coalesce(nullif(trim(v_config->>'currency'), ''), '$');
  v_pickup_enabled := coalesce((v_config->>'pickupEnabled')::boolean, true);

  if v_method = 'Pickup' then
    if not v_pickup_enabled then
      raise exception 'Store counter pickup is currently disabled.' using errcode = '22023';
    end if;
    v_delivery_fee := 0.00;
    v_location := 'Store Counter (ELWA Roundabout)';
    v_address := 'NOVALUXE by Sennel Store Counter, GSA Road near ELWA Roundabout, Monrovia';
  else
    v_location := trim(coalesce(p_delivery_location, ''));
    v_address := trim(coalesce(p_delivery_address, ''));
    if length(v_location) < 2 or length(v_address) < 3 then
      raise exception 'Delivery location and street address are required for local delivery.' using errcode = '22023';
    end if;
    v_delivery_fee := greatest(0.00, coalesce((v_config->>'deliveryFee')::numeric(14, 2), 3.00));
  end if;

  v_order_ref := 'NVL-' || to_char(v_now, 'YYYY') || '-' || upper(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 6));

  insert into public.customers (full_name, phone, email)
  values (v_name, v_phone, v_email)
  returning id into v_customer_id;

  insert into public.orders (
    order_reference,
    customer_id,
    customer_name,
    customer_phone,
    customer_email,
    delivery_location,
    delivery_address,
    delivery_method,
    delivery_fee,
    subtotal,
    total_amount,
    currency,
    order_status,
    payment_status,
    payment_method,
    sales_channel,
    customer_notes,
    client_request_id,
    request_fingerprint
  ) values (
    v_order_ref,
    v_customer_id,
    v_name,
    v_phone,
    v_email,
    v_location,
    v_address,
    v_method,
    v_delivery_fee,
    0.00,
    0.00,
    v_currency,
    'Confirmed',
    'Pending Verification',
    'Online Checkout',
    'online',
    v_notes,
    v_req_id,
    v_req_fingerprint
  )
  returning id into v_order_id;

  -- Aggregate & iterate in strict canonical UUID order: (productId, variantId)
  for v_item in
    select
      elem->>'productId' as pid,
      elem->>'variantId' as vid,
      sum((elem->>'quantity')::integer)::integer as qty
    from jsonb_array_elements(v_resolved_lines) as elem
    group by 1, 2
    order by 1 asc, 2 asc
  loop
    v_qty := v_item.qty;
    if v_qty <= 0 or v_qty > 100 then
      raise exception 'Combined quantity for a line item exceeds maximum allowed per order (100).' using errcode = '22023';
    end if;

    select * into v_product
    from public.products p
    where p.id = (v_item.pid)::uuid
    for update;

    if v_product.id is null or not coalesce(v_product.is_available, false) then
      raise exception 'Product "%" is currently unavailable.', coalesce(v_product.name, v_item.pid) using errcode = '22023';
    end if;

    v_price_adj := 0.00;
    v_selected_variant := null;
    v_variant := null;

    select exists(
      select 1 from public.product_variants pv where pv.product_id = v_product.id
    ) into v_has_variants;

    if v_has_variants then
      if v_item.vid = '' then
        raise exception 'Please select a valid variant option for "%".', v_product.name using errcode = '22023';
      end if;

      select * into v_variant
      from public.product_variants pv
      where pv.id = (v_item.vid)::uuid and pv.product_id = v_product.id
      for update;

      if v_variant.id is null then
        raise exception 'Invalid variant selected for "%".', v_product.name using errcode = '22023';
      end if;

      if v_variant.stock_quantity < v_qty then
        raise exception 'Insufficient stock for "%" (%). Available: %.', v_product.name, v_variant.variant_value, v_variant.stock_quantity using errcode = '22023';
      end if;

      v_stock_before := v_variant.stock_quantity;
      v_price_adj := coalesce(v_variant.price_adjustment, 0.00);
      v_selected_variant := v_variant.variant_name || ': ' || v_variant.variant_value;

      -- Trigger trg_sync_parent_stock_from_variants atomically keeps products.stock_quantity = SUM(variants)
      update public.product_variants
      set stock_quantity = stock_quantity - v_qty
      where id = v_variant.id and stock_quantity >= v_qty;

      if not found then
        raise exception 'Insufficient variant stock for "%" (%).', v_product.name, v_variant.variant_value using errcode = '22023';
      end if;
    else
      if v_product.stock_quantity < v_qty then
        raise exception 'Insufficient stock for "%". Available: %.', v_product.name, v_product.stock_quantity using errcode = '22023';
      end if;

      v_stock_before := v_product.stock_quantity;

      update public.products
      set stock_quantity = stock_quantity - v_qty
      where id = v_product.id and stock_quantity >= v_qty;

      if not found then
        raise exception 'Insufficient stock for "%".', v_product.name using errcode = '22023';
      end if;
    end if;

    v_unit_price := round(v_product.price + v_price_adj, 2);
    if v_unit_price < 0 then
      raise exception 'Invalid calculated product price for "%".', v_product.name using errcode = '22023';
    end if;

    v_line_subtotal := round(v_unit_price * v_qty, 2);
    v_subtotal := round(v_subtotal + v_line_subtotal, 2);

    insert into public.inventory_movements (
      product_id,
      variant_id,
      product_name_snapshot,
      sku_snapshot,
      movement_type,
      quantity_delta,
      stock_before,
      stock_after,
      reference_type,
      reference_id,
      reference_code,
      reason,
      performed_by
    ) values (
      v_product.id,
      case when v_has_variants then v_variant.id else null end,
      v_product.name,
      coalesce(nullif(trim(case when v_has_variants then v_variant.sku else null end), ''), v_product.sku),
      'online_sale',
      -v_qty,
      v_stock_before,
      v_stock_before - v_qty,
      'order',
      v_order_id,
      v_order_ref,
      'Online store checkout',
      'customer-checkout'
    );

    v_validated_items := v_validated_items || jsonb_build_array(
      jsonb_build_object(
        'productId', v_product.id,
        'variantId', case when v_has_variants then v_variant.id else null end,
        'productName', v_product.name,
        'selectedVariant', v_selected_variant,
        'skuSnapshot', coalesce(nullif(trim(case when v_has_variants then v_variant.sku else null end), ''), v_product.sku),
        'barcodeSnapshot', coalesce(nullif(trim(case when v_has_variants then v_variant.barcode else null end), ''), v_product.barcode),
        'quantity', v_qty,
        'unitPrice', v_unit_price,
        'subtotal', v_line_subtotal
      )
    );
  end loop;

  v_total := round(v_subtotal + v_delivery_fee, 2);

  update public.orders
  set
    subtotal = v_subtotal,
    total_amount = v_total,
    base_subtotal_usd = v_subtotal,
    base_total_usd = v_total
  where id = v_order_id;

  insert into public.order_items (
    order_id,
    product_id,
    variant_id,
    product_name,
    selected_variant,
    sku_snapshot,
    barcode_snapshot,
    quantity,
    unit_price,
    subtotal
  )
  select
    v_order_id,
    (elem->>'productId')::uuid,
    nullif(elem->>'variantId', '')::uuid,
    elem->>'productName',
    nullif(elem->>'selectedVariant', ''),
    nullif(elem->>'skuSnapshot', ''),
    nullif(elem->>'barcodeSnapshot', ''),
    (elem->>'quantity')::integer,
    (elem->>'unitPrice')::numeric(14, 2),
    (elem->>'subtotal')::numeric(14, 2)
  from jsonb_array_elements(v_validated_items) as elem;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', oi.id,
        'orderId', oi.order_id,
        'productId', oi.product_id,
        'productName', oi.product_name,
        'selectedVariant', oi.selected_variant,
        'quantity', oi.quantity,
        'unitPrice', oi.unit_price,
        'subtotal', oi.subtotal
      )
    ),
    '[]'::jsonb
  )
  into v_persisted_items
  from public.order_items oi
  where oi.order_id = v_order_id;

  return jsonb_build_object(
    'id', v_order_id,
    'orderReference', v_order_ref,
    'customerId', v_customer_id,
    'customerName', v_name,
    'customerPhone', v_phone,
    'customerEmail', v_email,
    'deliveryLocation', v_location,
    'deliveryAddress', v_address,
    'deliveryMethod', v_method,
    'deliveryFee', v_delivery_fee,
    'subtotal', v_subtotal,
    'totalAmount', v_total,
    'currency', v_currency,
    'orderStatus', 'Confirmed',
    'paymentStatus', 'Pending Verification',
    'customerNotes', v_notes,
    'createdAt', v_now,
    'updatedAt', v_now,
    'idempotentReplay', false,
    'items', v_persisted_items
  );
end;
$$;

revoke all on function public.create_checkout_order(text, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.create_checkout_order(text, text, text, text, text, text, text, jsonb, text, text) to service_role;

-- ------------------------------------------------------------------------------
-- 14. ATOMIC PHYSICAL POS SALE RPC (SERVICE_ROLE ONLY, ROUNDING-STEP & NUMERIC(14,2))
-- ------------------------------------------------------------------------------
drop function if exists public.create_pos_sale(
  jsonb, text, text, numeric, numeric, text, text, text, text, text, text, text, text, text
);

create or replace function public.create_pos_sale(
  p_items jsonb,
  p_currency text default 'USD',
  p_payment_method text default 'Cash',
  p_amount_tendered numeric(14, 2) default 0.00,
  p_discount_amount numeric(14, 2) default 0.00,
  p_discount_reason text default null,
  p_payment_reference text default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_customer_notes text default null,
  p_staff_user_id text default null,
  p_staff_email text default null,
  p_staff_name text default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_currency text := upper(trim(coalesce(p_currency, 'USD')));
  v_payment_method text := trim(coalesce(p_payment_method, 'Cash'));
  v_payment_ref text := nullif(trim(coalesce(p_payment_reference, '')), '');
  v_discount_input numeric(14, 2) := round(greatest(0.00, coalesce(p_discount_amount, 0.00)), 2);
  v_discount_reason text := nullif(trim(coalesce(p_discount_reason, '')), '');
  v_tendered numeric(14, 2) := round(greatest(0.00, coalesce(p_amount_tendered, 0.00)), 2);
  v_cust_name text := coalesce(nullif(trim(coalesce(p_customer_name, '')), ''), 'Walk-In Customer');
  v_cust_phone text := nullif(trim(coalesce(p_customer_phone, '')), '');
  v_notes text := nullif(trim(coalesce(p_customer_notes, '')), '');
  v_staff_id text := nullif(trim(coalesce(p_staff_user_id, '')), '');
  v_staff_email text := nullif(trim(coalesce(p_staff_email, '')), '');
  v_staff_name text := coalesce(nullif(trim(coalesce(p_staff_name, '')), ''), nullif(trim(coalesce(p_staff_email, '')), ''), 'Store Staff');
  v_req_id text := nullif(trim(coalesce(p_client_request_id, '')), '');
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_rate numeric(12, 4);
  v_rounding_step integer := 5;
  v_config jsonb;
  v_norm_items jsonb;
  v_req_fingerprint text;
  v_existing_order record;
  v_existing_items jsonb;
  v_item jsonb;
  v_qty integer;
  v_product_id_raw text;
  v_variant_id_raw text;
  v_product record;
  v_variant record;
  v_has_variants boolean;
  v_unit_price_usd numeric(14, 2);
  v_unit_price numeric(14, 2);
  v_line_subtotal numeric(14, 2);
  v_line_subtotal_usd numeric(14, 2);
  v_subtotal numeric(14, 2) := 0.00;
  v_subtotal_usd numeric(14, 2) := 0.00;
  v_total numeric(14, 2) := 0.00;
  v_total_usd numeric(14, 2) := 0.00;
  v_discount_usd numeric(14, 2) := 0.00;
  v_change_due numeric(14, 2) := 0.00;
  v_payment_status text;
  v_order_status text;
  v_order_id uuid;
  v_order_ref text;
  v_customer_id uuid := null;
  v_selected_variant text;
  v_validated_items jsonb := '[]'::jsonb;
  v_persisted_items jsonb;
  v_stock_before integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: create_pos_sale may only be invoked by the authenticated backend server.' using errcode = '42501';
  end if;

  if v_staff_id is null then
    raise exception 'Individual staff user attribution is required for POS checkout.' using errcode = '22023';
  end if;

  if v_req_id is null or length(v_req_id) < 8 or length(v_req_id) > 128 then
    raise exception 'A valid client request ID (8-128 characters) is required to prevent duplicate POS sales.' using errcode = '22023';
  end if;

  if v_currency not in ('USD', 'LRD') then
    raise exception 'Unsupported POS currency "%". Select USD or LRD.', v_currency using errcode = '22023';
  end if;

  if v_payment_method not in ('Cash', 'Mobile Money', 'Card / POS Terminal', 'Bank Transfer') then
    raise exception 'Unsupported POS payment method "%".', v_payment_method using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'POS cart must include at least one item.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'POS transaction exceeds maximum permitted line items (100).' using errcode = '22023';
  end if;

  with aggregated as (
    select
      lower(trim(coalesce(elem->>'productId', ''))) as pid,
      lower(trim(coalesce(elem->>'variantId', ''))) as vid,
      sum(coalesce((elem->>'quantity')::integer, 0))::integer as qty
    from jsonb_array_elements(p_items) as elem
    group by 1, 2
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object('productId', pid, 'variantId', vid, 'quantity', qty)
        order by pid asc, vid asc
      ),
      '[]'::jsonb
    )
  into v_norm_items
  from aggregated;

  v_req_fingerprint := encode(
    sha256(
      convert_to(
        jsonb_build_array(
          'pos',
          v_currency,
          v_payment_method,
          v_tendered,
          v_discount_input,
          lower(coalesce(v_discount_reason, '')),
          lower(coalesce(v_payment_ref, '')),
          lower(v_cust_name),
          coalesce(v_cust_phone, ''),
          lower(coalesce(v_notes, '')),
          v_staff_id,
          v_norm_items
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform pg_advisory_xact_lock(7043, hashtext(v_req_id));

  select * into v_existing_order
  from public.orders o
  where o.client_request_id = v_req_id
  limit 1;

  if found then
    if v_existing_order.request_fingerprint is not null and v_existing_order.request_fingerprint <> v_req_fingerprint then
      raise exception 'Conflicting POS sale details submitted with an existing request ID.' using errcode = '23505';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'orderId', oi.order_id,
          'productId', oi.product_id,
          'variantId', oi.variant_id,
          'productName', oi.product_name,
          'selectedVariant', oi.selected_variant,
          'skuSnapshot', oi.sku_snapshot,
          'barcodeSnapshot', oi.barcode_snapshot,
          'quantity', oi.quantity,
          'unitPrice', oi.unit_price,
          'subtotal', oi.subtotal
        )
      ),
      '[]'::jsonb
    )
    into v_existing_items
    from public.order_items oi
    where oi.order_id = v_existing_order.id;

    return jsonb_build_object(
      'id', v_existing_order.id,
      'orderReference', v_existing_order.order_reference,
      'salesChannel', v_existing_order.sales_channel,
      'customerId', v_existing_order.customer_id,
      'customerName', v_existing_order.customer_name,
      'customerPhone', v_existing_order.customer_phone,
      'deliveryMethod', v_existing_order.delivery_method,
      'subtotal', v_existing_order.subtotal,
      'discountAmount', v_existing_order.discount_amount,
      'discountReason', v_existing_order.discount_reason,
      'totalAmount', v_existing_order.total_amount,
      'currency', v_existing_order.currency,
      'exchangeRateLrd', v_existing_order.exchange_rate_lrd,
      'lrdRoundingStep', v_existing_order.lrd_rounding_step,
      'baseSubtotalUsd', v_existing_order.base_subtotal_usd,
      'baseDiscountUsd', v_existing_order.base_discount_usd,
      'baseTotalUsd', v_existing_order.base_total_usd,
      'paymentMethod', v_existing_order.payment_method,
      'paymentReference', v_existing_order.payment_reference,
      'amountTendered', v_existing_order.amount_tendered,
      'changeDue', v_existing_order.change_due,
      'orderStatus', v_existing_order.order_status,
      'paymentStatus', v_existing_order.payment_status,
      'staffUserId', v_existing_order.staff_user_id,
      'staffEmail', v_existing_order.staff_email,
      'staffName', v_existing_order.staff_name,
      'customerNotes', v_existing_order.customer_notes,
      'createdAt', v_existing_order.created_at,
      'updatedAt', v_existing_order.updated_at,
      'idempotentReplay', true,
      'items', v_existing_items
    );
  end if;

  -- Load active administrator-configured USD -> LRD FX rate & rounding step from public.exchange_rates (sole authoritative source)
  select er.rate, coalesce(er.lrd_rounding_step, 5)
  into v_rate, v_rounding_step
  from public.exchange_rates er
  where er.base_currency = 'USD'
    and er.quote_currency = 'LRD'
    and er.is_active = true
  order by er.created_at desc
  limit 1;

  if v_rounding_step not in (1, 5, 10, 50, 100) then
    v_rounding_step := 5;
  end if;

  if v_currency = 'LRD' and (v_rate is null or v_rate <= 0) then
    raise exception 'No active USD to LRD exchange rate is configured. A Super Admin must set the official exchange rate in Business Settings before completing LRD transactions.' using errcode = '22023';
  end if;

  if v_currency = 'LRD' then
    v_discount_input := round(v_discount_input / v_rounding_step) * v_rounding_step;
  end if;

  v_order_ref := 'NVL-POS-' || to_char(v_now, 'YYYY') || '-' || upper(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 6));

  if v_cust_phone is not null or v_cust_name <> 'Walk-In Customer' then
    insert into public.customers (full_name, phone, email)
    values (v_cust_name, coalesce(v_cust_phone, 'Walk-In'), null)
    returning id into v_customer_id;
  end if;

  insert into public.orders (
    order_reference,
    customer_id,
    customer_name,
    customer_phone,
    delivery_location,
    delivery_address,
    delivery_method,
    delivery_fee,
    subtotal,
    total_amount,
    currency,
    order_status,
    payment_status,
    sales_channel,
    staff_user_id,
    staff_email,
    staff_name,
    payment_method,
    payment_reference,
    discount_amount,
    discount_reason,
    exchange_rate_lrd,
    lrd_rounding_step,
    amount_tendered,
    change_due,
    customer_notes,
    client_request_id,
    request_fingerprint
  ) values (
    v_order_ref,
    v_customer_id,
    v_cust_name,
    v_cust_phone,
    'Store Counter (ELWA Roundabout)',
    'NOVALUXE by Sennel Store Counter, GSA Road near ELWA Roundabout, Monrovia',
    'In-Store',
    0.00,
    0.00,
    0.00,
    v_currency,
    'Completed',
    'Pending Verification',
    'pos',
    v_staff_id,
    v_staff_email,
    v_staff_name,
    v_payment_method,
    v_payment_ref,
    v_discount_input,
    v_discount_reason,
    v_rate,
    case when v_currency = 'LRD' then v_rounding_step else null end,
    v_tendered,
    0.00,
    v_notes,
    v_req_id,
    v_req_fingerprint
  )
  returning id into v_order_id;

  -- Lock & deduct shared inventory in deterministic ascending (productId, variantId) order
  for v_item in
    select value as elem
    from jsonb_array_elements(v_norm_items) as elem
    order by elem->>'productId' asc, elem->>'variantId' asc
  loop
    v_product_id_raw := trim(coalesce(v_item->>'productId', ''));
    v_variant_id_raw := trim(coalesce(v_item->>'variantId', ''));
    v_qty := coalesce((v_item->>'quantity')::integer, 0);

    if v_qty <= 0 or v_qty > 500 then
      raise exception 'Item quantity must be between 1 and 500.' using errcode = '22023';
    end if;

    if v_product_id_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Each POS cart line must reference a valid product UUID.' using errcode = '22023';
    end if;

    select * into v_product
    from public.products p
    where p.id = v_product_id_raw::uuid
    for update;

    if v_product.id is null then
      raise exception 'Product "%" was not found in the live catalog.', v_product_id_raw using errcode = '22023';
    end if;

    if not coalesce(v_product.is_available, false) then
      raise exception 'Product "%" is marked unavailable for sale.', v_product.name using errcode = '22023';
    end if;

    v_variant := null;
    v_selected_variant := null;
    v_unit_price_usd := round(v_product.price, 2);

    select exists(
      select 1 from public.product_variants pv where pv.product_id = v_product.id
    ) into v_has_variants;

    if v_has_variants then
      if v_variant_id_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Please select a variant option for "%".', v_product.name using errcode = '22023';
      end if;

      select * into v_variant
      from public.product_variants pv
      where pv.id = v_variant_id_raw::uuid and pv.product_id = v_product.id
      for update;

      if v_variant.id is null then
        raise exception 'Invalid variant selected for "%".', v_product.name using errcode = '22023';
      end if;

      if v_variant.stock_quantity < v_qty then
        raise exception 'Insufficient stock for "%" (%). Available: %.', v_product.name, v_variant.variant_value, v_variant.stock_quantity using errcode = '22023';
      end if;

      v_stock_before := v_variant.stock_quantity;
      v_unit_price_usd := round(v_product.price + coalesce(v_variant.price_adjustment, 0.00), 2);
      v_selected_variant := v_variant.variant_name || ': ' || v_variant.variant_value;

      -- Trigger trg_sync_parent_stock_from_variants atomically syncs products.stock_quantity = SUM(variants)
      update public.product_variants
      set stock_quantity = stock_quantity - v_qty
      where id = v_variant.id and stock_quantity >= v_qty;

      if not found then
        raise exception 'Insufficient variant stock for "%".', v_product.name using errcode = '22023';
      end if;
    else
      if v_product.stock_quantity < v_qty then
        raise exception 'Insufficient stock for "%". Available: %.', v_product.name, v_product.stock_quantity using errcode = '22023';
      end if;

      v_stock_before := v_product.stock_quantity;

      update public.products
      set stock_quantity = stock_quantity - v_qty
      where id = v_product.id and stock_quantity >= v_qty;

      if not found then
        raise exception 'Insufficient stock for "%".', v_product.name using errcode = '22023';
      end if;
    end if;

    if v_unit_price_usd < 0 then
      raise exception 'Invalid unit price computed for "%".', v_product.name using errcode = '22023';
    end if;

    -- Apply authoritative LRD rounding step consistently across frontend and backend
    v_unit_price := case
      when v_currency = 'LRD' then round((v_unit_price_usd * v_rate) / v_rounding_step) * v_rounding_step
      else v_unit_price_usd
    end;

    v_line_subtotal := round(v_unit_price * v_qty, 2);
    v_line_subtotal_usd := round(v_unit_price_usd * v_qty, 2);
    v_subtotal := round(v_subtotal + v_line_subtotal, 2);
    v_subtotal_usd := round(v_subtotal_usd + v_line_subtotal_usd, 2);

    insert into public.inventory_movements (
      product_id,
      variant_id,
      product_name_snapshot,
      sku_snapshot,
      movement_type,
      quantity_delta,
      stock_before,
      stock_after,
      reference_type,
      reference_id,
      reference_code,
      reason,
      performed_by,
      performed_by_email
    ) values (
      v_product.id,
      case when v_has_variants then v_variant.id else null end,
      v_product.name,
      coalesce(nullif(trim(case when v_has_variants then v_variant.sku else null end), ''), v_product.sku),
      'pos_sale',
      -v_qty,
      v_stock_before,
      v_stock_before - v_qty,
      'pos_sale',
      v_order_id,
      v_order_ref,
      'Physical POS checkout',
      v_staff_id,
      v_staff_email
    );

    v_validated_items := v_validated_items || jsonb_build_array(
      jsonb_build_object(
        'productId', v_product.id,
        'variantId', case when v_has_variants then v_variant.id else null end,
        'productName', v_product.name,
        'selectedVariant', v_selected_variant,
        'skuSnapshot', coalesce(nullif(trim(case when v_has_variants then v_variant.sku else null end), ''), v_product.sku),
        'barcodeSnapshot', coalesce(nullif(trim(case when v_has_variants then v_variant.barcode else null end), ''), v_product.barcode),
        'quantity', v_qty,
        'unitPrice', v_unit_price,
        'subtotal', v_line_subtotal
      )
    );
  end loop;

  if v_discount_input > v_subtotal then
    raise exception 'Discount (%) cannot exceed the subtotal (%).', v_discount_input, v_subtotal using errcode = '22023';
  end if;

  v_total := case
    when v_currency = 'LRD' then round(greatest(0.00, v_subtotal - v_discount_input) / v_rounding_step) * v_rounding_step
    else round(greatest(0.00, v_subtotal - v_discount_input), 2)
  end;

  v_discount_usd := case
    when v_currency = 'LRD' then round(v_discount_input / v_rate, 2)
    else v_discount_input
  end;
  v_total_usd := round(greatest(0.00, v_subtotal_usd - v_discount_usd), 2);

  if v_payment_method = 'Cash' then
    if v_tendered < v_total then
      raise exception 'Cash received (%) is less than the final total (%).', v_tendered, v_total using errcode = '22023';
    end if;
    v_change_due := round(v_tendered - v_total, 2);
    v_payment_status := 'Paid';
    v_order_status := 'Completed';
  else
    -- External payment methods (Mobile Money, Card/POS Terminal, Bank Transfer)
    -- MUST remain Pending Verification until confirmed by an authorized staff check.
    v_change_due := 0.00;
    v_payment_status := 'Pending Verification';
    v_order_status := 'Confirmed';
  end if;

  update public.orders
  set
    subtotal = v_subtotal,
    discount_amount = v_discount_input,
    total_amount = v_total,
    base_subtotal_usd = v_subtotal_usd,
    base_discount_usd = v_discount_usd,
    base_total_usd = v_total_usd,
    amount_tendered = v_tendered,
    change_due = v_change_due,
    order_status = v_order_status,
    payment_status = v_payment_status,
    payment_verified_at = case when v_payment_status = 'Paid' then v_now else null end,
    payment_verified_by = case when v_payment_status = 'Paid' then v_staff_id else null end,
    payment_verified_by_email = case when v_payment_status = 'Paid' then v_staff_email else null end
  where id = v_order_id;

  insert into public.order_items (
    order_id,
    product_id,
    variant_id,
    product_name,
    selected_variant,
    sku_snapshot,
    barcode_snapshot,
    quantity,
    unit_price,
    subtotal
  )
  select
    v_order_id,
    (elem->>'productId')::uuid,
    nullif(elem->>'variantId', '')::uuid,
    elem->>'productName',
    nullif(elem->>'selectedVariant', ''),
    nullif(elem->>'skuSnapshot', ''),
    nullif(elem->>'barcodeSnapshot', ''),
    (elem->>'quantity')::integer,
    (elem->>'unitPrice')::numeric(14, 2),
    (elem->>'subtotal')::numeric(14, 2)
  from jsonb_array_elements(v_validated_items) as elem;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', oi.id,
        'orderId', oi.order_id,
        'productId', oi.product_id,
        'variantId', oi.variant_id,
        'productName', oi.product_name,
        'selectedVariant', oi.selected_variant,
        'skuSnapshot', oi.sku_snapshot,
        'barcodeSnapshot', oi.barcode_snapshot,
        'quantity', oi.quantity,
        'unitPrice', oi.unit_price,
        'subtotal', oi.subtotal
      )
    ),
    '[]'::jsonb
  )
  into v_persisted_items
  from public.order_items oi
  where oi.order_id = v_order_id;

  return jsonb_build_object(
    'id', v_order_id,
    'orderReference', v_order_ref,
    'salesChannel', 'pos',
    'customerId', v_customer_id,
    'customerName', v_cust_name,
    'customerPhone', v_cust_phone,
    'deliveryMethod', 'In-Store',
    'subtotal', v_subtotal,
    'discountAmount', v_discount_input,
    'discountReason', v_discount_reason,
    'totalAmount', v_total,
    'currency', v_currency,
    'exchangeRateLrd', v_rate,
    'lrdRoundingStep', case when v_currency = 'LRD' then v_rounding_step else null end,
    'baseSubtotalUsd', v_subtotal_usd,
    'baseDiscountUsd', v_discount_usd,
    'baseTotalUsd', v_total_usd,
    'paymentMethod', v_payment_method,
    'paymentReference', v_payment_ref,
    'amountTendered', v_tendered,
    'changeDue', v_change_due,
    'orderStatus', v_order_status,
    'paymentStatus', v_payment_status,
    'staffUserId', v_staff_id,
    'staffEmail', v_staff_email,
    'staffName', v_staff_name,
    'customerNotes', v_notes,
    'createdAt', v_now,
    'updatedAt', v_now,
    'idempotentReplay', false,
    'items', v_persisted_items
  );
end;
$$;

revoke all on function public.create_pos_sale(
  jsonb, text, text, numeric, numeric, text, text, text, text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.create_pos_sale(
  jsonb, text, text, numeric, numeric, text, text, text, text, text, text, text, text, text
) to service_role;

-- ------------------------------------------------------------------------------
-- 15. EXPLICIT SECURITY DEFINER OWNERSHIP ALIGNMENT
-- ------------------------------------------------------------------------------
do $$
begin
  alter function public.enforce_cross_table_barcode_uniqueness() owner to postgres;
  alter function public.is_novaluxe_admin() owner to postgres;
  alter function public.is_novaluxe_super_admin() owner to postgres;
  alter function public.is_novaluxe_pos_staff() owner to postgres;
  alter function public.is_novaluxe_inventory_staff() owner to postgres;
  alter function public.sync_parent_stock_from_variants() owner to postgres;
  alter function public.guard_parent_stock_when_variants_exist() owner to postgres;
  alter function public.set_active_exchange_rate(numeric, integer, text, text, text) owner to postgres;
  alter function public.save_product_with_images(
    uuid, text, text, text, numeric, text, uuid, text, text, integer,
    boolean, boolean, boolean, boolean, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
  ) owner to postgres;
  alter function public.adjust_product_stock(uuid, uuid, text, integer, integer, integer, text, text, text) owner to postgres;
  alter function public.cancel_online_order(text, text, text, text) owner to postgres;
  alter function public.void_pos_order(text, text, text, text, text) owner to postgres;
  alter function public.verify_order_payment(text, text, text, text) owner to postgres;
  alter function public.create_checkout_order(text, text, text, text, text, text, text, jsonb, text, text) owner to postgres;
  alter function public.create_pos_sale(
    jsonb, text, text, numeric, numeric, text, text, text, text, text, text, text, text, text
  ) owner to postgres;
exception when insufficient_privilege or undefined_object then
  raise notice 'Skipped explicit ALTER FUNCTION OWNER TO postgres (current role already owns functions).';
end $$;

commit;
