import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { Paginated } from "@/types/api";

import { api, type Query } from "./api";

export interface Sort {
  key: string;
  dir: "asc" | "desc";
}

export function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Server-side paginated/searchable/sortable list backed by a DRF endpoint. */
export function useList<T>(
  key: readonly unknown[],
  path: string,
  opts: { filters?: Query; initialSort?: Sort; pageSize?: number; initialSearch?: string } = {},
) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(opts.initialSearch ?? "");
  const [sort, setSort] = useState<Sort | undefined>(opts.initialSort);
  const pageSize = opts.pageSize ?? 25;
  const debouncedSearch = useDebounced(search);
  const filters = opts.filters ?? {};

  // Reset to the first page whenever the result set changes shape.
  const filterKey = JSON.stringify(filters);
  useEffect(() => setPage(1), [debouncedSearch, sort?.key, sort?.dir, filterKey]);

  const query = useQuery({
    queryKey: [...key, { page, pageSize, search: debouncedSearch, sort, filters }],
    queryFn: ({ signal }) =>
      api<Paginated<T>>(path, {
        signal,
        query: {
          page,
          page_size: pageSize,
          search: debouncedSearch,
          ordering: sort ? `${sort.dir === "desc" ? "-" : ""}${sort.key}` : undefined,
          ...filters,
        },
      }),
    placeholderData: keepPreviousData,
  });

  return { query, page, setPage, pageSize, search, setSearch, sort, setSort };
}
