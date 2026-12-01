import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";

import type {
  Festival,
  FestivalPoster,
  PosterBrandSettings,
  PosterScope,
  PosterTemplate,
} from "./types";

export function posterBasePath(scope: PosterScope): string {
  return scope === "platform" ? "/platform/posters" : "/posters";
}

export function orgQuery(scope: PosterScope, orgId?: string | null): Record<string, string> | undefined {
  return scope === "platform" && orgId ? { organization_id: orgId } : undefined;
}

export function usePosterWorkspace(scope: PosterScope, orgId?: string | null) {
  const session = useSession();
  const base = posterBasePath(scope);
  const query = orgQuery(scope, orgId);
  const scopeKey = scope === "platform" ? ["platform", "posters", orgId || "self"] : session.key("posters");

  const festivals = useQuery({
    queryKey: [...scopeKey, "festivals"],
    queryFn: () => api<Festival[]>(`${base}/festivals/`, { query }),
  });

  const templates = useQuery({
    queryKey: [...scopeKey, "templates"],
    queryFn: () => api<PosterTemplate[]>(`${base}/templates/`, { query }),
  });

  const posters = useQuery({
    queryKey: [...scopeKey, "items"],
    queryFn: () => api<FestivalPoster[]>(`${base}/items/`, { query }),
  });

  const settings = useQuery({
    queryKey: [...scopeKey, "settings"],
    queryFn: () => api<PosterBrandSettings>(`${base}/settings/`, { query }),
  });

  return { base, query, scopeKey, festivals, templates, posters, settings };
}

export function useInvalidatePosters(scope: PosterScope, orgId?: string | null) {
  const qc = useQueryClient();
  const session = useSession();
  const scopeKey = scope === "platform" ? ["platform", "posters", orgId || "self"] : session.key("posters");
  return () => qc.invalidateQueries({ queryKey: scopeKey });
}

export function usePosterMutations(scope: PosterScope, orgId?: string | null) {
  const base = posterBasePath(scope);
  const query = orgQuery(scope, orgId);
  const invalidate = useInvalidatePosters(scope, orgId);

  const updatePoster = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<FestivalPoster> }) =>
      api<FestivalPoster>(`${base}/items/${id}/`, { method: "PATCH", body, query }),
    onSuccess: invalidate,
  });

  const createPoster = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<FestivalPoster>(`${base}/items/`, { method: "POST", body: { ...body, ...(orgId ? { organization_id: orgId } : {}) }, query }),
    onSuccess: invalidate,
  });

  const deletePoster = useMutation({
    mutationFn: (id: string) => api(`${base}/items/${id}/`, { method: "DELETE", query }),
    onSuccess: invalidate,
  });

  const uploadPosterLogo = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const fd = new FormData();
      fd.append("image", file);
      return api<FestivalPoster>(`${base}/items/${id}/logo/`, { method: "POST", body: fd, query });
    },
    onSuccess: invalidate,
  });

  const autoGenerate = useMutation({
    mutationFn: (body: { festival?: string | null; all_templates?: boolean; force?: boolean }) =>
      api<{ created: number; updated: number; total: number; results: FestivalPoster[] }>(`${base}/items/auto-generate/`, {
        method: "POST",
        body: { ...body, ...(orgId ? { organization_id: orgId } : {}) },
        query,
      }),
    onSuccess: invalidate,
  });

  const updateSettings = useMutation({
    mutationFn: (body: Partial<PosterBrandSettings>) =>
      api<PosterBrandSettings>(`${base}/settings/`, { method: "PATCH", body, query }),
    onSuccess: invalidate,
  });

  const uploadBrandLogo = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("image", file);
      return api<PosterBrandSettings>(`${base}/settings/logo/`, { method: "POST", body: fd, query });
    },
    onSuccess: invalidate,
  });

  const createFestival = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Festival>(`${base}/festivals/`, { method: "POST", body, query }),
    onSuccess: invalidate,
  });

  const deleteFestival = useMutation({
    mutationFn: (id: string) => api(`${base}/festivals/${id}/`, { method: "DELETE", query }),
    onSuccess: invalidate,
  });

  const createTemplate = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<PosterTemplate>(`${base}/templates/`, { method: "POST", body, query }),
    onSuccess: invalidate,
  });

  const updateTemplate = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<PosterTemplate> }) =>
      api<PosterTemplate>(`${base}/templates/${id}/`, { method: "PATCH", body, query }),
    onSuccess: invalidate,
  });

  const deleteTemplate = useMutation({
    mutationFn: (id: string) => api(`${base}/templates/${id}/`, { method: "DELETE", query }),
    onSuccess: invalidate,
  });

  const attachWhatsApp = useMutation({
    mutationFn: async ({
      id,
      template_name,
      message,
      bannerFile,
    }: {
      id: string;
      template_name: string;
      message: string;
      bannerFile?: File | null;
    }) => {
      if (bannerFile) {
        const fd = new FormData();
        fd.append("template_name", template_name);
        fd.append("message", message);
        fd.append("image", bannerFile);
        return api<{ poster: FestivalPoster; whatsapp_template: { id: string; name: string } }>(
          `/posters/items/${id}/whatsapp-template/`,
          { method: "POST", body: fd },
        );
      }
      return api<{ poster: FestivalPoster; whatsapp_template: { id: string; name: string } }>(
        `/posters/items/${id}/whatsapp-template/`,
        { method: "POST", body: { template_name, message } },
      );
    },
    onSuccess: invalidate,
  });

  return {
    updatePoster,
    createPoster,
    deletePoster,
    uploadPosterLogo,
    autoGenerate,
    updateSettings,
    uploadBrandLogo,
    createFestival,
    deleteFestival,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    attachWhatsApp,
  };
}
