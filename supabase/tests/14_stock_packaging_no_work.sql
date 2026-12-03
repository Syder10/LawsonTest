-- ============================================================================
-- 14_stock_packaging_no_work.sql — migration 0019.
--   • The stock role reads Packaging's no-work records, and no other department's.
--   • It still cannot write them.
--   • Procurement gains nothing; the manager and the filing supervisor keep theirs.
-- Rolled back.
-- ============================================================================
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f5000000-0000-0000-0000-000000000001', 'nw-stock@lawson.test',   '{"full_name":"NW Stock","role":"stock"}'),
  ('f5000000-0000-0000-0000-000000000002', 'nw-proc@lawson.test',    '{"full_name":"NW Proc","role":"procurement"}'),
  ('f5000000-0000-0000-0000-000000000003', 'nw-manager@lawson.test', '{"full_name":"NW Manager","role":"manager"}'),
  ('f5000000-0000-0000-0000-000000000004', 'nw-pack@lawson.test',    '{"full_name":"NW Pack","role":"supervisor","department":"Packaging","group_number":"1"}');

insert into public.no_work_records (date, shift, department, reason, user_id) values
  ('2034-03-01', 'Morning', 'Packaging', 'Power outage',  'f5000000-0000-0000-0000-000000000004'),
  ('2034-03-01', 'Morning', 'Blowing',   'Machine fault', null);

create function pg_temp.seen(uid text, dept text) returns int language plpgsql as $$
declare n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', uid, true);
  select count(*) into n from public.no_work_records where date = '2034-03-01' and department = dept;
  reset role;
  return n;
end $$;

do $$
begin
  assert pg_temp.seen('f5000000-0000-0000-0000-000000000001', 'Packaging') = 1, 'stock must read Packaging no-work records';
  assert pg_temp.seen('f5000000-0000-0000-0000-000000000001', 'Blowing') = 0,   'stock must NOT read another department''s';
  assert pg_temp.seen('f5000000-0000-0000-0000-000000000002', 'Packaging') = 0, 'procurement gains nothing';
  assert pg_temp.seen('f5000000-0000-0000-0000-000000000003', 'Blowing') = 1,   'the manager still reads every department';
  assert pg_temp.seen('f5000000-0000-0000-0000-000000000004', 'Packaging') = 1, 'the filing supervisor still reads their own';
  raise notice 'PASS stock reads Packaging no-work only; manager and supervisor unchanged; procurement none';
end $$;

do $$
declare blocked boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', 'f5000000-0000-0000-0000-000000000001', true);
  begin
    insert into public.no_work_records (date, shift, department, reason, user_id)
    values ('2034-03-02', 'Morning', 'Packaging', 'not allowed', 'f5000000-0000-0000-0000-000000000001');
  exception when insufficient_privilege then blocked := true;
  end;
  reset role;
  assert blocked, 'the read policy must not let the stock office write no-work records';
  raise notice 'PASS the stock office still cannot write no-work records';
end $$;

rollback;
