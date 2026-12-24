/** PostgREST returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;

/** Reads every page of a query; `page` must return rows in a stable order. */
export async function fetchAll<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: Error | null }>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}
