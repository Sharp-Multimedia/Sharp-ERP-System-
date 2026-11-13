import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/features/auth/session";
import { downloadFile, uploadFile } from "@/lib/download";
import type { ImportResult } from "@/types/api";

export function ImportPage() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const run = useMutation({
    mutationFn: ({ f, commit }: { f: File; commit: boolean }) =>
      uploadFile<ImportResult>("/products/import/", "file", f, { commit }),
    onSuccess: async (r) => {
      setResult(r);
      if (r.applied) {
        toast.success(t("import.done", { created: r.created, updated: r.updated }));
        await qc.invalidateQueries({ queryKey: session.key("products") });
        await qc.invalidateQueries({ queryKey: session.key("categories") });
        await qc.invalidateQueries({ queryKey: session.key("brands") });
        navigate("/products");
      }
    },
    onError: (e) => {
      setResult(null);
      toast.error(errorMessage(e, t));
    },
  });

  const valid = result && result.errors.length === 0 && !result.applied;

  return (
    <>
      <PageHeader
        title={t("import.title")}
        description={t("import.subtitle")}
        crumbs={[{ label: t("nav.products"), to: "/products" }, { label: t("products.import") }]}
      />
      <div className="grid max-w-4xl gap-6">
        <Card>
          <CardHeader title={t("import.step1")} description={t("import.templateHelp")} />
          <CardBody>
            <Button
              variant="secondary"
              icon={<Download className="size-4" />}
              onClick={() => downloadFile("/products/import-template/").catch((e) => toast.error(errorMessage(e, t)))}
            >
              {t("import.downloadTemplate")}
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("import.step2")} description={t("import.fileHint")} />
          <CardBody className="space-y-4">
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} onClick={() => input.current?.click()}>
                {t("import.chooseFile")}
              </Button>
              {file && <span className="text-[13px] text-muted">{file.name}</span>}
              <Button disabled={!file} loading={run.isPending && !run.variables?.commit} onClick={() => file && run.mutate({ f: file, commit: false })}>
                {t("import.validate")}
              </Button>
            </div>

            {result && result.errors.length > 0 && (
              <>
                <InlineAlert>{t("import.resultErrors", { count: result.errors.length })}</InlineAlert>
                <div className="max-h-96 overflow-auto rounded-md border border-line">
                  <table className="w-full text-left text-[13px]">
                    <thead className="sticky top-0 bg-surface">
                      <tr>
                        <th className="px-3 py-2 font-semibold">{t("import.row")}</th>
                        <th className="px-3 py-2 font-semibold">{t("import.field")}</th>
                        <th className="px-3 py-2 font-semibold">{t("import.message")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.errors.map((er, i) => (
                        <tr key={i} className="border-t border-line">
                          <td className="tabular px-3 py-2">{er.row}</td>
                          <td className="px-3 py-2 font-mono">{er.field || "—"}</td>
                          <td className="px-3 py-2">{er.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {valid && (
              <div className="flex items-center gap-2 rounded-md border border-success-700/20 bg-success-50 px-3 py-2.5 text-[13px] text-success-700">
                <CheckCircle2 className="size-4" aria-hidden />
                {t("import.resultValid", { rows: result.rows, created: result.created, updated: result.updated })}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("import.step3")} />
          <CardBody>
            <Button disabled={!valid || !file} loading={run.isPending && run.variables?.commit} onClick={() => file && run.mutate({ f: file, commit: true })}>
              {t("import.commit", { rows: result?.rows ?? 0 })}
            </Button>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
