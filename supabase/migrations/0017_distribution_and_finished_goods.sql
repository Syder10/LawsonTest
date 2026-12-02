-- ============================================================================
-- 0017: Float destination + one finished-goods formula (donations, spoilage)
--
-- For the Stock Office's Daily Distribution Analysis (confirmed 2026-11-25):
--
-- 1. FLOAT becomes a dispatch destination, beside the ten branches of 0010.
--    The distribution sheet has one column per destination, and the business
--    issues stock to a float that is not a branch.
--
-- 2. THE FINISHED-GOODS BALANCE NOW SUBTRACTS DONATIONS AND SPOILED RETURNS.
--    Until now finished_goods_stock() was  produced − dispatched + returned,
--    which (a) never deducted donations, although the donations table says it
--    "deducts from warehouse stock", and (b) put spoiled returned cartons back
--    into sellable stock. The monthly stock report already excluded both, so the
--    two disagreed. The business chose (2026-11-25) to fix the balance itself:
--
--        available = Σ produced − Σ dispatched + Σ returned − Σ spoiled − Σ donated
--
--    "returned − spoiled" is the returned cartons that are sellable again. It is
--    written that way, not as Σ repack_cartons, because the distribution sheet
--    shows ALL returned cartons under Returns and writes the spoiled ones off
--    under "Donation, leakages & sampling" — this keeps the balance equal to the
--    sheet's closing figure by construction. (In recorded data
--    cartons = repack + spoilage, so it equals the monthly report's repack sum.)
--
--    The formula lives in ONE function, finished_goods_balance_asof(); the
--    existing finished_goods_stock() now reads from it, so the two cannot drift.
--
-- Balances stay derived on read; nothing is stored. Self-contained (own grants).
-- ============================================================================

-- ── 1. Float as a dispatch destination ──────────────────────────────────────
-- NOT VALID, as in 0010: historical destinations are facts and are not re-checked.
alter table public.dispatches drop constraint if exists dispatches_destination_branch_check;
alter table public.dispatches add constraint dispatches_destination_branch_check
  check (destination in (
    'Head Office', 'Accra', 'Bolgatanga', 'Cape Coast', 'Ho & Togo',
    'Koforidua', 'Takoradi', 'Tarkwa', 'Techiman', 'Wa', 'Float'
  )) not valid;

-- ── 2. The finished-goods formula, once ─────────────────────────────────────
-- Balance per product through p_date INCLUSIVE; NULL means everything on record.
-- The opening balance of a sheet starting on day D is this function at D − 1.
--
-- SECURITY INVOKER: it reads through the caller's own RLS, so it widens nobody's
-- access. (finished_goods_stock() below stays SECURITY DEFINER, as it always has
-- been, so managers and procurement keep getting the all-time balance.)
create or replace function public.finished_goods_balance_asof(p_date date)
returns table (
  product    public.product_type,
  produced   numeric,
  dispatched numeric,
  returned   numeric,
  spoiled    numeric,
  donated    numeric,
  available  numeric
)
language sql
stable
set search_path = public
as $$
  -- Each source is aggregated on its own before joining; joining raw movements
  -- would multiply every figure when a product has several rows.
  with production as (
    select p.product, sum(p.quantity_cartons_produced) as n
    from public.packaging_daily_records p
    where p_date is null or p.date <= p_date
    group by p.product
  ), dispatch as (
    select l.product, sum(l.cartons) as n
    from public.dispatch_lines l
    join public.dispatches d on d.id = l.dispatch_id
    where p_date is null or d.date <= p_date
    group by l.product
  ), returns as (
    select r.product, sum(r.cartons) as n, sum(r.spoilage_cartons) as spoiled
    from public.product_returns r
    where p_date is null or r.date <= p_date
    group by r.product
  ), donation as (
    select g.product, sum(g.cartons) as n
    from public.donations g
    where p_date is null or g.date <= p_date
    group by g.product
  )
  select products.product,
         coalesce(p.n, 0),
         coalesce(d.n, 0),
         coalesce(r.n, 0),
         coalesce(r.spoiled, 0),
         coalesce(g.n, 0),
         coalesce(p.n, 0) - coalesce(d.n, 0) + coalesce(r.n, 0) - coalesce(r.spoiled, 0) - coalesce(g.n, 0)
  from unnest(enum_range(null::public.product_type)) as products(product)
  left join production p on p.product = products.product
  left join dispatch   d on d.product = products.product
  left join returns    r on r.product = products.product
  left join donation   g on g.product = products.product;
$$;

comment on function public.finished_goods_balance_asof(date) is
  'Finished-goods cartons per product through p_date inclusive (NULL = all on record): '
  'produced − dispatched + returned − spoiled − donated. The ONE definition of the '
  'balance; finished_goods_stock() reads it. SECURITY INVOKER. (0017)';

revoke execute on function public.finished_goods_balance_asof(date) from public, anon;
grant  execute on function public.finished_goods_balance_asof(date) to authenticated, service_role;

-- ── 3. finished_goods_stock() reads the one formula ─────────────────────────
-- Same result shape as before (product, available, total_produced, total_loaded),
-- so every existing caller keeps working; only `available` changes meaning.
create or replace function public.finished_goods_stock()
returns table (product public.product_type, available numeric, total_produced numeric, total_loaded numeric)
language sql
stable
security definer
set search_path = public
as $$
  select b.product, b.available, b.produced, b.dispatched
  from public.finished_goods_balance_asof(null) b;
$$;

revoke execute on function public.finished_goods_stock() from public, anon;
grant  execute on function public.finished_goods_stock() to authenticated, service_role;

comment on function public.finished_goods_stock() is
  'All-time finished-goods balance per product: produced − dispatched + returned − '
  'spoiled − donated, via finished_goods_balance_asof(NULL) (0017). SECURITY DEFINER '
  'so every reader of the balance gets it without row access to the movement tables.';
