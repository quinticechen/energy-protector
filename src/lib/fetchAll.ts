/** PostgREST returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;

/** Reads every page of a query, `parallel` at a time; `page` must return rows in a stable order. */
export async function fetchAll<Row>(
  page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: Error | null }>,
  parallel = 1,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += parallel * PAGE_SIZE) {
    const starts = Array.from({ length: parallel }, (_, index) => from + index * PAGE_SIZE);
    const pages = await Promise.all(starts.map((start) => page(start, start + PAGE_SIZE - 1)));
    for (const { data, error } of pages) {
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) return rows;
    }
  }
}
