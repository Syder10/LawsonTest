-- ============================================================================
-- 12_distribution_and_finished_goods.sql — migration 0017.
--   • Float is an accepted dispatch destination; an unlisted one still is not.
--   • finished_goods_balance_asof() = produced − dispatched + returned − spoiled
--     − donated, through a date inclusive.
--   • finished_goods_stock() reads that same formula.
--   • Access: invoker (caller's RLS), anon cannot execute.
-- Movements are dated 2032 and measured as DELTAS across the year, so rows any
-- other suite leaves behind cannot move the figures. Rolled back.
-- ============================================================================
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f3000000-0000-0000-0000-000000000001', 'dist-stock@lawson.test',   '{"full_name":"Dist Stock","role":"stock"}'),
  ('f3000000-0000-0000-0000-000000000002', 'dist-super@lawson.test',   '{"full_name":"Dist Sup","role":"supervisor","department":"Blowing","group_number":"1"}');

-- ── Float destination ───────────────────────────────────────────────────────
do $$
declare rejected boolean := false;
begin
  insert into public.dispatches (date, shift, vehicle_reg, driver_name, destination)
  values ('2032-01-05', 'Morning', 'GT-0001-32', 'Float Driver', 'Float');

  begin
    insert into public.dispatches (date, shift, vehicle_reg, driver_name, destination)
    values ('2032-01-05', 'Morning', 'GT-0002-32', 'Somebody', 'Nowhere Town');
  exception when check_violation then rejected := true;
  end;
  assert rejected, 'an unlisted destination must still be rejected';
  raise notice 'PASS Float is a dispatch destination; unlisted destinations are still rejected';
end $$;

-- ── Movements, Bitters, Jan 2032 ────────────────────────────────────────────
--   produced 1000 (5th) + 500 (7th)
--   dispatched 300 (6th, to Float)
--   returned 40 (6th), of which 15 spoiled
--   donated 10 (7th)
insert into public.packaging_daily_records (date, shift, department, product, quantity_cartons_produced, group_number)
values ('2032-01-05', 'Morning', 'Packaging', 'Bitters', 1000, 1),
       ('2032-01-07', 'Morning', 'Packaging', 'Bitters',  500, 1);

do $$
declare d uuid;
begin
  insert into public.dispatches (date, shift, vehicle_reg, driver_name, destination)
  values ('2032-01-06', 'Morning', 'GT-0003-32', 'Linda Achiaa', 'Float') returning id into d;
  insert into public.dispatch_lines (dispatch_id, product, cartons) values (d, 'Bitters', 300);
end $$;

insert into public.product_returns (date, shift, product, cartons, repack_cartons, spoilage_cartons, returned_from)
values ('2032-01-06', 'Morning', 'Bitters', 40, 25, 15, 'Accra');

insert into public.donations (date, shift, product, cartons, recipient)
values ('2032-01-07', 'Morning', 'Bitters', 10, 'Festival sampling');

-- Helper: one product's figures through a date, as the caller.
create function pg_temp.bal(p_date date)
returns table (produced numeric, dispatched numeric, returned numeric, spoiled numeric, donated numeric, available numeric)
language sql as $$
  select b.produced, b.dispatched, b.returned, b.spoiled, b.donated, b.available
  from public.finished_goods_balance_asof(p_date) b where b.product = 'Bitters'
$$;

-- ── The formula, as deltas over 2032 ────────────────────────────────────────
do $$
declare before record; mid record; after record;
begin
  select * into before from pg_temp.bal('2031-12-31');
  select * into mid    from pg_temp.bal('2032-01-06');
  select * into after  from pg_temp.bal('2032-01-31');

  assert after.produced   - before.produced   = 1500, format('produced Δ %s', after.produced - before.produced);
  assert after.dispatched - before.dispatched = 300,  format('dispatched Δ %s', after.dispatched - before.dispatched);
  assert after.returned   - before.returned   = 40,   format('returned Δ %s', after.returned - before.returned);
  assert after.spoiled    - before.spoiled    = 15,   format('spoiled Δ %s', after.spoiled - before.spoiled);
  assert after.donated    - before.donated    = 10,   format('donated Δ %s', after.donated - before.donated);

  -- 1500 − 300 + 40 − 15 − 10 = 1215
  assert after.available - before.available = 1215,
    format('available must be produced − dispatched + returned − spoiled − donated; Δ %s', after.available - before.available);

  -- Through the 6th: 1000 − 300 + 40 − 15 = 725 (the 7th's production and donation excluded).
  assert mid.available - before.available = 725,
    format('the as-of date is inclusive and later days are excluded; Δ %s', mid.available - before.available);
  raise notice 'PASS balance = produced − dispatched + returned − spoiled − donated, as of a date inclusive';
end $$;

-- ── finished_goods_stock() reads the same formula ───────────────────────────
do $$
declare s record; b record;
begin
  select * into s from public.finished_goods_stock() where product = 'Bitters';
  select * into b from pg_temp.bal(null);
  assert s.available = b.available,
    format('finished_goods_stock (%s) must equal finished_goods_balance_asof(NULL) (%s)', s.available, b.available);
  assert s.total_produced = b.produced and s.total_loaded = b.dispatched,
    'finished_goods_stock keeps its produced / loaded columns';
  raise notice 'PASS finished_goods_stock() and finished_goods_balance_asof() agree';
end $$;

-- ── Access ──────────────────────────────────────────────────────────────────
create function pg_temp.avail_as(uid text) returns numeric language plpgsql as $$
declare v numeric;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', uid, true);
  select b.available into v from public.finished_goods_balance_asof('2032-01-31') b where b.product = 'Bitters';
  reset role;
  return v;
end $$;

do $$
declare super_sees numeric; stock_sees numeric; all_rows numeric;
begin
  select b.available into all_rows from pg_temp.bal('2032-01-31') b;
  stock_sees := pg_temp.avail_as('f3000000-0000-0000-0000-000000000001');
  super_sees := pg_temp.avail_as('f3000000-0000-0000-0000-000000000002');
  assert stock_sees = all_rows, format('the stock office reads every movement (%s vs %s)', stock_sees, all_rows);
  assert super_sees <> all_rows, 'invoker: a supervisor without row access must not get the full balance';
  assert not has_function_privilege('anon', 'public.finished_goods_balance_asof(date)', 'execute'),
    'anon must not execute finished_goods_balance_asof';
  assert not (select prosecdef from pg_proc where proname = 'finished_goods_balance_asof'),
    'finished_goods_balance_asof must be SECURITY INVOKER';
  assert (select prosecdef from pg_proc where proname = 'finished_goods_stock'),
    'finished_goods_stock stays SECURITY DEFINER';
  raise notice 'PASS access: invoker reads through RLS, anon has no execute, finished_goods_stock still definer';
end $$;

rollback;
