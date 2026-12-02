// ============================================================================
// Read EVERY row of a query, page by page.
//
// PostgREST caps each response (Supabase default 1000 rows) and truncates
// silently — no error, just a short array. A screen that sums or lists a long
// window ("All time") from one request therefore reads LOW once the history
// outgrows the cap. This walks the query in pages until an empty one comes back.
//
// Two details matter:
//   • it stops on an EMPTY page, not a short one, and advances by the rows
//     actually returned — if the project's cap is ever set below `pageSize`, a
//     short page is normal and stepping by `pageSize` would skip rows;
//   • `build` must apply a TOTAL order (end with a unique column such as `id`),
//     or rows can repeat or vanish between pages.
// ============================================================================

export interface PageResult<T> {
  data: T[] | null
  error: { message: string } | null
}

export async function fetchAllPages<T>(
  build: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = 1000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const all: T[] = []
  for (let offset = 0; ; ) {
    const { data, error } = await build(offset, offset + pageSize - 1)
    if (error) return { data: all, error }
    if (!data || data.length === 0) break
    all.push(...data)
    offset += data.length
  }
  return { data: all, error: null }
}
