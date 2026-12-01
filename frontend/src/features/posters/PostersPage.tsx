import { useTranslation } from "react-i18next";

import { PageHeader } from "@/components/ui/PageHeader";

import { FestivalPostersWorkspace } from "./FestivalPostersWorkspace";

export function PostersPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t("posters.title")} description={t("posters.subtitle")} />
      <FestivalPostersWorkspace scope="organization" />
    </>
  );
}
