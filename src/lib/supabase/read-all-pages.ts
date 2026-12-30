interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export async function readAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<PageResult<T>>,
  pageSize = 500
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) return { data: [], error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { data: rows, error: null };
    offset += pageSize;
  }
}
