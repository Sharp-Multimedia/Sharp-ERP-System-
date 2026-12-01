import { useQuery } from "@tanstack/react-query";
import { Building2, Sparkles } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Card, CardBody } from "@/components/ui/Card";
import { Select } from "@/components/ui/Form";
import { FestivalPostersWorkspace } from "@/features/posters/FestivalPostersWorkspace";
import { api } from "@/lib/api";

interface OrgOption {
  id: string;
  name: string;
  slug: string;
}

/** Super admin: auto-created festival posters for Sharp ERP or any customer business on the platform. */
export function PlatformPosters() {
  const { t } = useTranslation();
  const [orgId, setOrgId] = useState<string>("");
  const orgs = useQuery({
    queryKey: ["platform", "organizations", "picker"],
    queryFn: () => api<{ results: OrgOption[] }>("/platform/organizations/", { query: { page_size: 100 } }),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-lg bg-brand-50 text-brand-700">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">{t("platform.posters.targetTitle")}</p>
              <p className="text-xs text-muted">{t("platform.posters.targetHelp")}</p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-muted">
            <Building2 className="size-4" />
            <Select
              aria-label={t("platform.posters.targetTitle")}
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              className="w-64"
            >
              <option value="">{t("platform.posters.sharpBrand")}</option>
              {(orgs.data?.results ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          </label>
        </CardBody>
      </Card>

      <FestivalPostersWorkspace key={orgId || "platform"} scope="platform" orgId={orgId || null} />
    </div>
  );
}
