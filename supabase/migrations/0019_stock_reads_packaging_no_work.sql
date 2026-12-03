-- ============================================================================
-- 0019: The stock office may read PACKAGING's no-work records
--
-- The stock office got the Packaging analysis on 2026-12-03 (analysisScopeFor in
-- lib/domain/roles.ts, STOCK_ANALYSIS_DEPARTMENT = 'Packaging'). Its monthly
-- Packaging matrix marks the days Packaging did not work, read straight from
-- no_work_records — but that table's read policy (0010) admits only the manager
-- and the supervisor who filed the record, so the stock office saw no "No work"
-- days at all. The business chose to give it those records (2026-12-03).
--
-- This ADDS one narrow read policy; nothing existing changes. Policies of the
-- same command are OR-ed, so the manager and supervisors keep exactly what they
-- had, and the stock role gains SELECT on rows whose department is 'Packaging' —
-- no other department's no-work records, and no write of any kind.
-- Self-contained, so it can be applied alone.
-- ============================================================================

drop policy if exists no_work_packaging_read_stock on public.no_work_records;

create policy no_work_packaging_read_stock on public.no_work_records
  for select to authenticated
  using (public.current_user_role() = 'stock' and department = 'Packaging');

comment on policy no_work_packaging_read_stock on public.no_work_records is
  'The stock office reads Packaging''s no-work records for its Packaging analysis '
  '(0019). Mirrors STOCK_ANALYSIS_DEPARTMENT in lib/domain/roles.ts.';
