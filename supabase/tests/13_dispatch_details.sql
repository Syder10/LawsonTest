-- ============================================================================
-- 13_dispatch_details.sql — migration 0018.
--   • record_dispatch() stores p_details, trimmed; blank becomes NULL.
--   • Existing callers (8 arguments, positional) still work, with NULL details.
--   • Only one record_dispatch exists, so no call is ambiguous.
--   • Details over 300 characters are rejected.
-- Rolled back.
-- ============================================================================
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f4000000-0000-0000-0000-000000000001', 'details-stock@lawson.test', '{"full_name":"Details Stock","role":"stock"}');

do $$
declare v public.dispatches;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', 'f4000000-0000-0000-0000-000000000001', true);

  v := public.record_dispatch(
    '2033-02-01', 'Morning', 'GR-552-22', 'Elvis Ofori', 'Techiman',
    '[{"product":"Bitters","cartons":400}]'::jsonb, null, null, '  Esther and Anastasia  '
  );
  assert v.details = 'Esther and Anastasia', format('details must be stored trimmed, got %L', v.details);

  v := public.record_dispatch(
    '2033-02-01', 'Morning', 'GR-552-23', 'Elvis Ofori', 'Float',
    '[{"product":"Bitters","cartons":10}]'::jsonb, null, null, '   '
  );
  assert v.details is null, 'blank details must be stored as NULL';

  -- An existing 8-argument positional call, exactly as before 0018.
  v := public.record_dispatch(
    '2033-02-01', 'Afternoon', 'GT-1111-20', 'Ama Boateng', 'Takoradi',
    '[{"product":"Ginger","cartons":5}]'::jsonb, 'WB-0018-1', 'old caller'
  );
  assert v.details is null and v.waybill_number = 'WB-0018-1', 'an 8-argument call must still work, with NULL details';

  reset role;
  raise notice 'PASS record_dispatch stores details (trimmed, blank → NULL) and old callers still work';
end $$;

do $$
declare n int; rejected boolean := false;
begin
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'record_dispatch';
  assert n = 1, format('exactly one record_dispatch must exist (no overload ambiguity), found %s', n);

  begin
    insert into public.dispatches (date, shift, vehicle_reg, driver_name, destination, details)
    values ('2033-02-02', 'Morning', 'GT-9', 'Long Text', 'Wa', repeat('x', 301));
  exception when check_violation then rejected := true;
  end;
  assert rejected, 'details longer than 300 characters must be rejected';

  assert not has_function_privilege('anon', 'public.record_dispatch(date, public.shift_type, text, text, text, jsonb, text, text, text)', 'execute'),
    'anon must not execute record_dispatch';
  assert (select p.prosecdef from pg_proc p where p.proname = 'record_dispatch'),
    'record_dispatch stays SECURITY DEFINER';
  raise notice 'PASS one record_dispatch, 300-character cap, anon blocked, still SECURITY DEFINER';
end $$;

rollback;
