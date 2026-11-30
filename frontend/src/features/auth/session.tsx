import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import i18n, { LANGUAGES, type Lang } from "@/i18n";
import { api, isAuthError, setTenantHeaders } from "@/lib/api";
import { identifyVisitor } from "@/features/website/track";
import type { Me, MembershipStore, MembershipSummary } from "@/types/api";

const ORG_KEY = "sharp.org";
const HAD_SESSION_KEY = "sharp.hadSession";

/** True if someone has been signed in on this browser before (until they sign out). */
export function likelySignedIn() {
  return read(HAD_SESSION_KEY) === "1";
}
const storeKey = (orgId: string) => `sharp.store.${orgId}`;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

export interface Session {
  me: Me;
  membership: MembershipSummary | null;
  store: MembershipStore | null;
  permissions: ReadonlySet<string>;
  can: (code: string) => boolean;
  /** Prefix for tenant-scoped query keys so caches never mix organizations or stores. */
  key: (...parts: unknown[]) => unknown[];
  selectOrganization: (id: string) => void;
  selectStore: (id: string | null) => void;
  refresh: () => Promise<unknown>;
}

interface AuthState {
  status: "loading" | "anonymous" | "authenticated" | "error";
  session: Session | null;
  error: unknown;
  setMe: (me: Me | null) => void;
}

// Kept on globalThis so a dev hot-reload of this module (e.g. after a translation edit, via "@/i18n") reuses the
// same context; otherwise screens loaded afterwards look for a new context the mounted AuthProvider never provides
// ("useAuth must be used inside AuthProvider"). In production the module runs once, so this changes nothing.
const g = globalThis as typeof globalThis & { __sharpAuthContext?: React.Context<AuthState | null> };
const AuthContext = (g.__sharpAuthContext ??= createContext<AuthState | null>(null));

export const ME_KEY = ["me"] as const;

export function applyPreferredLanguage(me: Me) {
  const lang = me.user.preferred_language;
  if ((LANGUAGES as readonly string[]).includes(lang) && i18n.language !== lang) {
    void i18n.changeLanguage(lang as Lang);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const meQuery = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api<Me>("/auth/me/");
      } catch (e) {
        if (isAuthError(e)) return null;
        throw e;
      }
    },
    retry: (count, e) => !isAuthError(e) && count < 2,
    staleTime: 60_000,
  });

  const [orgId, setOrgId] = useState<string | null>(() => read(ORG_KEY));
  const [storeIds, setStoreIds] = useState<Record<string, string | null>>({});

  const me = meQuery.data ?? null;
  const membership = useMemo(() => {
    if (!me || me.memberships.length === 0) return null;
    return me.memberships.find((m) => m.organization.id === orgId) ?? me.memberships[0];
  }, [me, orgId]);

  const store = useMemo(() => {
    if (!membership) return null;
    const orgKey = membership.organization.id;
    const wanted = orgKey in storeIds ? storeIds[orgKey] : read(storeKey(orgKey));
    const found = membership.stores.find((s) => s.id === wanted);
    if (found) return found;
    // A member limited to a single store always works in that store.
    if (!membership.all_stores && membership.stores.length === 1) return membership.stores[0];
    return null;
  }, [membership, storeIds]);

  // Set synchronously so child queries never fire with stale tenant headers.
  setTenantHeaders(membership?.organization.id ?? null, store?.id ?? null);

  const clearTenantCache = useCallback(() => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] === "t" });
  }, [qc]);

  const selectOrganization = useCallback(
    (id: string) => {
      write(ORG_KEY, id);
      setOrgId(id);
      clearTenantCache();
    },
    [clearTenantCache],
  );

  const selectStore = useCallback(
    (id: string | null) => {
      if (!membership) return;
      const orgKey = membership.organization.id;
      write(storeKey(orgKey), id);
      setStoreIds((s) => ({ ...s, [orgKey]: id }));
    },
    [membership],
  );

  const session = useMemo<Session | null>(() => {
    if (!me) return null;
    const perms = new Set(store ? store.permissions : (membership?.permissions ?? []));
    const orgKey = membership?.organization.id ?? null;
    return {
      me,
      membership,
      store,
      permissions: perms,
      can: (code) => perms.has(code),
      key: (...parts) => ["t", orgKey, store?.id ?? null, ...parts],
      selectOrganization,
      selectStore,
      refresh: () => qc.invalidateQueries({ queryKey: ME_KEY }),
    };
  }, [me, membership, store, selectOrganization, selectStore, qc]);

  const setMe = useCallback(
    (next: Me | null) => {
      clearTenantCache();
      qc.setQueryData(ME_KEY, next);
      if (next) applyPreferredLanguage(next);
    },
    [qc, clearTenantCache],
  );

  const state: AuthState = {
    status: meQuery.isPending
      ? "loading"
      : meQuery.isError
        ? "error"
        : me
          ? "authenticated"
          : "anonymous",
    session,
    error: meQuery.error,
    setMe,
  };

  useEffect(() => {
    if (state.status === "authenticated") write(HAD_SESSION_KEY, "1");
    else if (state.status === "anonymous") write(HAD_SESSION_KEY, null);
  }, [state.status]);

  // Someone who first came through the website and now signs in: their earlier visits get their name in the super-admin console.
  const userId = me?.user.id;
  useEffect(() => {
    if (userId) identifyVisitor(userId, (visitor_id) => api("/marketing/identify/", { method: "POST", body: { visitor_id } }));
  }, [userId]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** For screens rendered only when signed in. */
export function useSession(): Session {
  const { session } = useAuth();
  if (!session) throw new Error("useSession requires an authenticated session");
  return session;
}
