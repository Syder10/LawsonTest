-- ============================================================================
-- 11_production_rollups.sql — cartons_produced_by_period / _by_crew (0016).
-- Proves the sums, the Bitters/Ginger split, the first/last record dates,
-- the crew rule, unbounded windows, the grain whitelist, and that the functions
-- read through the caller's RLS. Dated 2031 so no other suite's rows land in the
-- window. Rolled back.
-- ============================================================================
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f2000000-0000-0000-0000-000000000001', 'roll-manager@lawson.test', '{"full_name":"Roll Manager","role":"manager"}'),
  ('f2000000-0000-0000-0000-000000000002', 'roll-pack@lawson.test',    '{"full_name":"Roll Pack","role":"supervisor","department":"Packaging","group_number":"3"}'),
  ('f2000000-0000-0000-0000-000000000003', 'roll-blow@lawson.test',    '{"full_name":"Roll Blow","role":"supervisor","department":"Blowing","group_number":"1"}');

-- January: one day with both products, a part-time shift, and a zero-output
-- row on the 7th (still a record, so it still bounds the month's last_date).
-- February: an ungrouped row and a row owned by the Packaging supervisor.
insert into public.packaging_daily_records
  (date, shift, department, product, quantity_cartons_produced, group_number, is_part_time, user_id) values
  ('2031-01-06', 'Morning',   'Packaging', 'Bitters', 100, 1,    false, null),
  ('2031-01-06', 'Morning',   'Packaging', 'Ginger',   50, 1,    false, null),
  ('2031-01-06', 'Afternoon', 'Packaging', 'Bitters',  30, 2,    true,  null),
  ('2031-01-07', 'Night',     'Packaging', 'Bitters',   0, 2,    false, null),
  ('2031-02-03', 'Morning',   'Packaging', 'Ginger',   70, null, false, null),
  ('2031-02-04', 'Morning',   'Packaging', 'Bitters',  20, 3,    false, 'f2000000-0000-0000-0000-000000000002');

-- ── Month grain: sums, split, first/last record dates ───────────────────────
do $$
declare jan record; feb record; n int;
begin
  select count(*) into n from public.cartons_produced_by_period('2031-01-01', '2031-12-31', 'month');
  assert n = 2, format('only months with records come back, got %s', n);

  select * into jan from public.cartons_produced_by_period('2031-01-01', '2031-12-31', 'month') where period = '2031-01-01';
  assert jan.bitters = 130 and jan.ginger = 50 and jan.total = 180,
    format('January sums wrong: %s / %s / %s', jan.bitters, jan.ginger, jan.total);
  assert jan.first_date = '2031-01-06' and jan.last_date = '2031-01-07',
    format('January spans its first and last record, got %s..%s', jan.first_date, jan.last_date);

  select * into feb from public.cartons_produced_by_period('2031-01-01', '2031-12-31', 'month') where period = '2031-02-01';
  assert feb.bitters = 20 and feb.ginger = 70 and feb.total = 90
     and feb.first_date = '2031-02-03' and feb.last_date = '2031-02-04',
    format('February wrong: %s / %s / %s, %s..%s', feb.bitters, feb.ginger, feb.total, feb.first_date, feb.last_date);
  raise notice 'PASS month grain: sums, product split, first/last record dates';
end $$;

-- ── Day and year grain, unbounded windows ───────────────────────────────────
do $$
declare d record; y record;
begin
  select * into d from public.cartons_produced_by_period('2031-01-01', '2031-01-31', 'day') where period = '2031-01-07';
  assert d.total = 0 and d.first_date = '2031-01-07', 'a zero-output day still appears, with total 0';

  select * into y from public.cartons_produced_by_period(null, null, 'year') where period = '2031-01-01';
  assert y.total = 270 and y.first_date = '2031-01-06' and y.last_date = '2031-02-04',
    format('unbounded year grain must include all of 2031: %s ctn, %s..%s', y.total, y.first_date, y.last_date);

  select * into y from public.cartons_produced_by_period('2031-02-01', null, 'year') where period = '2031-01-01';
  assert y.total = 90, format('an open upper bound still honours the lower bound, got %s', y.total);
  raise notice 'PASS day and year grains; NULL bounds are unbounded';
end $$;

-- ── Grain whitelist ─────────────────────────────────────────────────────────
do $$
declare rejected boolean := false;
begin
  begin
    perform public.cartons_produced_by_period('2031-01-01', '2031-12-31', 'week');
  exception when invalid_parameter_value then
    rejected := true;
  end;
  assert rejected, 'an unlisted grain must be rejected with 22023';
  raise notice 'PASS grain is whitelisted';
end $$;

-- ── Crew rule ───────────────────────────────────────────────────────────────
do $$
declare s numeric; v numeric;
begin
  select total into v from public.cartons_produced_by_crew('2031-01-01', '2031-12-31')
   where shift = 'Afternoon' and crew = 'Part Time';
  assert v = 30, format('part-time wins over group_number, got %s', v);

  assert not exists (select 1 from public.cartons_produced_by_crew('2031-01-01', '2031-12-31')
                      where shift = 'Afternoon' and crew = 'Group 2'),
    'a part-time row must not also count under its group';

  select total into v from public.cartons_produced_by_crew('2031-01-01', '2031-12-31')
   where shift = 'Morning' and crew = 'Unassigned';
  assert v = 70, format('a row with no group and not part-time is Unassigned, got %s', v);

  select total into v from public.cartons_produced_by_crew('2031-01-01', '2031-12-31')
   where shift = 'Morning' and crew = 'Group 1';
  assert v = 150, format('Group 1 Morning, got %s', v);

  select sum(total) into s from public.cartons_produced_by_crew('2031-01-01', '2031-12-31');
  assert s = 270, format('crews must sum to the period total, got %s', s);
  raise notice 'PASS crew rule: Part Time > Group N > Unassigned, crews sum to total';
end $$;

-- ── Access: the caller's RLS applies, anon cannot execute ───────────────────
create function pg_temp.year_total(uid text) returns numeric language plpgsql as $$
declare v numeric;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', uid, true);
  select coalesce(sum(total), 0) into v from public.cartons_produced_by_period('2031-01-01', '2031-12-31', 'year');
  reset role;
  return v;
end $$;

do $$
begin
  assert pg_temp.year_total('f2000000-0000-0000-0000-000000000001') = 270, 'manager sees every packaging row';
  assert pg_temp.year_total('f2000000-0000-0000-0000-000000000002') = 20,  'a supervisor sees only their own rows';
  assert pg_temp.year_total('f2000000-0000-0000-0000-000000000003') = 0,   'another department''s supervisor sees nothing';
  assert not has_function_privilege('anon', 'public.cartons_produced_by_period(date, date, text)', 'execute'),
    'anon must not execute cartons_produced_by_period';
  assert not has_function_privilege('anon', 'public.cartons_produced_by_crew(date, date)', 'execute'),
    'anon must not execute cartons_produced_by_crew';
  assert not (select prosecdef from pg_proc where proname = 'cartons_produced_by_period'),
    'cartons_produced_by_period must be SECURITY INVOKER';
  assert not (select prosecdef from pg_proc where proname = 'cartons_produced_by_crew'),
    'cartons_produced_by_crew must be SECURITY INVOKER';
  raise notice 'PASS rollups read through the caller''s RLS; anon has no execute';
end $$;

rollback;
