-- ============================================================================
-- 0016: Production rollups — cartons produced, summed in Postgres
--
-- WHY THIS EXISTS
-- ---------------
-- The manager overview used to read packaging_daily_records row by row and add
-- them up in the route. PostgREST caps every response (Supabase default: 1000
-- rows) and truncates SILENTLY — no error, just a short array. Packaging files
-- up to 6 rows a day (3 shifts × 2 products, one per the unique index in 0004),
-- so an all-time or full-year read crosses 1000 rows within months, and every
-- total after that would read low with nothing to say so.
--
-- These functions return already-summed rows, so the response stays small no
-- matter how much history accumulates:
--   • cartons_produced_by_period — at most one row per day / month / year.
--   • cartons_produced_by_crew   — at most 3 shifts × 5 crews.
--
-- Both are SECURITY INVOKER (the default): the caller's own RLS on
-- packaging_daily_records applies, exactly as if they had read the table. They
-- widen nobody's access. No table, column or stored total is added — the
-- figures are derived on every read (never store what you can derive).
--
-- Self-contained (own grants) so it can be applied alone to a live database.
-- ============================================================================

-- ── Per period ───────────────────────────────────────────────────────────────
-- p_from / p_to are inclusive and either may be NULL for "unbounded", so
-- (null, null, 'year') is the all-time summary and the list of years on record.
--
-- first_date / last_date are the earliest and latest packaging record dates in
-- the period. The all-time "average produced per day" divides by the CALENDAR
-- days from the first record to today (the same basis as the old 7-day
-- "/day avg", which divided by 7 calendar days); that span needs the first date
-- on record, and an all-time day-grain read to find it would hit the row cap
-- this migration exists to avoid.
create or replace function public.cartons_produced_by_period(
  p_from  date,
  p_to    date,
  p_grain text
)
returns table (
  period     date,
  bitters    numeric,
  ginger     numeric,
  total      numeric,
  first_date date,
  last_date  date
)
language plpgsql
stable
set search_path = public
as $$
begin
  -- Whitelisted, never interpolated: p_grain is passed to date_trunc as a value,
  -- but rejecting anything else keeps the contract explicit.
  if p_grain is null or p_grain not in ('day', 'month', 'year') then
    raise exception 'grain must be one of day, month, year'
      using errcode = '22023';
  end if;

  return query
    select date_trunc(p_grain, p.date::timestamp)::date                                            as period,
           coalesce(sum(p.quantity_cartons_produced) filter (where p.product = 'Bitters'), 0) as bitters,
           coalesce(sum(p.quantity_cartons_produced) filter (where p.product = 'Ginger'), 0)  as ginger,
           coalesce(sum(p.quantity_cartons_produced), 0)                                  as total,
           min(p.date)                                                                    as first_date,
           max(p.date)                                                                    as last_date
    from public.packaging_daily_records p
    where (p_from is null or p.date >= p_from)
      and (p_to   is null or p.date <= p_to)
    group by 1
    order by 1;
end;
$$;

comment on function public.cartons_produced_by_period(date, date, text) is
  'Cartons produced per day/month/year with a Bitters/Ginger split and the first and '
  'last record date in each period. NULL bounds are unbounded. SECURITY '
  'INVOKER — the caller''s RLS applies. (0016)';

-- ── Per shift and crew ───────────────────────────────────────────────────────
-- The crew rule, declared once: a part-time row is "Part Time" whatever its
-- group_number; otherwise "Group N". Every submission carries a group
-- (confirmed 2026-11-24, part-timers included), but group_number is nullable in
-- the schema, so a row with neither lands in "Unassigned" rather than vanishing:
-- the crews always sum to the period total, and the UI shows the bucket only if
-- it is ever non-zero.
create or replace function public.cartons_produced_by_crew(
  p_from date,
  p_to   date
)
returns table (
  shift   public.shift_type,
  crew    text,
  bitters numeric,
  ginger  numeric,
  total   numeric
)
language sql
stable
set search_path = public
as $$
  select p.shift,
         case
           when p.is_part_time           then 'Part Time'
           when p.group_number is not null then 'Group ' || p.group_number
           else                               'Unassigned'
         end                                                                             as crew,
         coalesce(sum(p.quantity_cartons_produced) filter (where p.product = 'Bitters'), 0) as bitters,
         coalesce(sum(p.quantity_cartons_produced) filter (where p.product = 'Ginger'), 0)  as ginger,
         coalesce(sum(p.quantity_cartons_produced), 0)                                  as total
  from public.packaging_daily_records p
  where (p_from is null or p.date >= p_from)
    and (p_to   is null or p.date <= p_to)
  group by 1, 2
  order by 1, 2;
$$;

comment on function public.cartons_produced_by_crew(date, date) is
  'Cartons produced per shift × crew (Group 1–3, Part Time, Unassigned) with a '
  'Bitters/Ginger split. NULL bounds are unbounded. SECURITY INVOKER — the '
  'caller''s RLS applies. (0016)';

-- These read through the caller's RLS, so anon reaching them would still see
-- nothing — but the revoke stays for consistency with every other function here.
revoke execute on function public.cartons_produced_by_period(date, date, text) from public, anon;
revoke execute on function public.cartons_produced_by_crew(date, date)          from public, anon;
grant  execute on function public.cartons_produced_by_period(date, date, text) to authenticated, service_role;
grant  execute on function public.cartons_produced_by_crew(date, date)          to authenticated, service_role;
