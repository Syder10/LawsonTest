-- ============================================================================
-- 0018: Dispatch "Details" — who the load was for, in the dispatcher's words
--
-- The Stock Office's Daily Distribution Analysis names each load the way the
-- business's template does: "Esther and Anastasia (Elvis Ofori) Techiman",
-- "Two Q's (Anim Emmanuel) Takoradi", "Linda Achiaa (Float)". The customer or
-- float-team name was nowhere in the dispatch record, so the dispatch form gets
-- a Details box (business decision, 2026-11-25).
--
-- Optional: loads recorded before this have none, and the sheet falls back to
-- "(Driver) Destination". Free text, capped at 300 characters (DISPATCH_DETAILS_MAX
-- in lib/domain/dispatch.ts) — a technical limit, not a business figure.
--
-- record_dispatch() gains p_details as its LAST parameter, with a default, so
-- every existing call (positional or named) keeps working. Postgres would treat a
-- new parameter list as a separate overload, so the old signature is dropped
-- first rather than left to make calls ambiguous. Self-contained (own grants).
-- ============================================================================

alter table public.dispatches
  add column if not exists details text
  check (details is null or length(details) <= 300);

comment on column public.dispatches.details is
  'Who the load was for, as the dispatcher wrote it (customer / float team). Optional; '
  'the Daily Distribution Analysis shows it in DETAILS. (0018)';

drop function if exists public.record_dispatch(date, public.shift_type, text, text, text, jsonb, text, text);

create or replace function public.record_dispatch(
  p_date        date,
  p_shift       public.shift_type,
  p_vehicle     text,
  p_driver      text,
  p_destination text,
  p_lines       jsonb,               -- [{"product":"Bitters","cartons":120}, …]
  p_waybill     text default null,
  p_remarks     text default null,
  p_details     text default null
)
returns public.dispatches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row   public.dispatches;
  v_line  jsonb;
  v_count int := 0;
begin
  if not public.can_write_stock() then
    raise exception 'insufficient_privilege: recording a dispatch requires the stock role'
      using errcode = '42501';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'a dispatch needs at least one product line'
      using errcode = '22023';
  end if;

  insert into public.dispatches
      (date, shift, vehicle_reg, driver_name, destination, waybill_number, remarks,
       details, released_by, user_id)
  values
      (p_date, p_shift, trim(p_vehicle), trim(p_driver), trim(p_destination),
       nullif(trim(coalesce(p_waybill, '')), ''), p_remarks,
       -- Blank is "not given", stored as NULL like the waybill.
       nullif(trim(coalesce(p_details, '')), ''),
       (select coalesce(full_name, email) from public.profiles where id = auth.uid()),
       auth.uid())
  returning * into v_row;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    -- Skipped rather than rejected: a form offering both products sends a zero for
    -- the one not loaded, and that is not an error. The v_count check below is what
    -- enforces FR-13, so an all-zero submission still fails.
    if coalesce((v_line ->> 'cartons')::numeric, 0) > 0 then
      insert into public.dispatch_lines (dispatch_id, product, cartons)
      values (v_row.id, (v_line ->> 'product')::public.product_type,
              (v_line ->> 'cartons')::numeric);
      v_count := v_count + 1;
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'a dispatch needs at least one product with cartons greater than zero'
      using errcode = '22023';
  end if;

  return v_row;
end;
$$;

comment on function public.record_dispatch(date, public.shift_type, text, text, text, jsonb, text, text, text) is
  'Insert a dispatch and its product lines in one transaction. Enforces FR-13 '
  '(at least one positive line) and is gated to can_write_stock(). p_details (0018) '
  'is optional free text; blank is stored as NULL.';

-- Postgres grants EXECUTE to PUBLIC on every new function, and anon is in PUBLIC.
revoke execute on function public.record_dispatch(date, public.shift_type, text, text, text, jsonb, text, text, text)
  from public, anon;
grant execute on function public.record_dispatch(date, public.shift_type, text, text, text, jsonb, text, text, text)
  to authenticated, service_role;
