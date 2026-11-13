import { useQuery } from "@tanstack/react-query";

import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import type { Organization, Paginated, Role, Store } from "@/types/api";

export function useOrganization() {
  const session = useSession();
  return useQuery({
    queryKey: session.key("organization"),
    queryFn: () => api<Organization>("/organization/"),
  });
}

export function useRoles(enabled = true) {
  const session = useSession();
  return useQuery({
    queryKey: session.key("roles"),
    queryFn: () => api<Role[]>("/roles/"),
    enabled,
  });
}

/** All accessible active stores (small lists; used by pickers). */
export function useStoreOptions(enabled = true) {
  const session = useSession();
  return useQuery({
    queryKey: session.key("stores", "options"),
    queryFn: () =>
      api<Paginated<Store>>("/stores/", { query: { page_size: 200, is_active: true }, storeId: null }),
    select: (d) => d.results,
    enabled,
  });
}
