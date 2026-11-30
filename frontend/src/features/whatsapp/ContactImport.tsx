import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { api } from "@/lib/api";

export interface ImportedContact {
  name: string;
  phone: string;
}
interface ImportResult {
  contacts: ImportedContact[];
  invalid: { row: number; value: string; name: string }[];
  invalid_count: number;
  duplicates: number;
  total_rows: number;
  phone_column: string;
  name_column: string;
}

const SAMPLE = "Name,Phone\nRahul Sharma,9876543210\nPriya Patil,+91 91234 56780\n";

/** Upload a CSV/Excel list for a campaign; shows what was understood before anything is saved. */
export function ContactImport({ onChange, consent, onConsent }: {
  onChange: (contacts: ImportedContact[]) => void;
  consent: boolean;
  onConsent: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState("");
  const read = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api<ImportResult>("/whatsapp/campaigns/import-contacts/", { method: "POST", body: fd });
    },
    onSuccess: (r) => {
      setResult(r);
      onChange(r.contacts);
    },
    onError: () => {
      setResult(null);
      onChange([]);
    },
  });
  const pick = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    read.mutate(file);
  };
  const clear = () => {
    setResult(null);
    setFileName("");
    onChange([]);
  };
  const sample = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "contacts-sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {!result ? (
        <label
          className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong p-5 text-center hover:bg-surface"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}
        >
          <Upload className="size-6 text-muted" />
          <span className="text-[13px] font-medium">{read.isPending ? t("whatsapp.import.reading", { name: fileName }) : t("whatsapp.import.drop")}</span>
          <span className="text-xs text-muted">{t("whatsapp.import.hint")}</span>
          <input type="file" accept=".csv,.xlsx" className="sr-only" disabled={read.isPending}
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      ) : (
        <div className="space-y-2 rounded-lg border border-line p-3">
          <div className="flex items-center gap-2 text-[13px]">
            <FileSpreadsheet className="size-4 text-success-700" />
            <span className="min-w-0 flex-1 truncate font-medium">{fileName}</span>
            <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={clear} aria-label={t("whatsapp.import.remove")} />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-[13px]">
            <div className="rounded-md bg-success-50 p-2"><p className="text-lg font-bold text-success-700 tabular">{result.contacts.length}</p><p className="text-xs text-muted">{t("whatsapp.import.valid")}</p></div>
            <div className="rounded-md bg-surface p-2"><p className="text-lg font-bold tabular">{result.duplicates}</p><p className="text-xs text-muted">{t("whatsapp.import.duplicates")}</p></div>
            <div className="rounded-md bg-surface p-2"><p className={`text-lg font-bold tabular ${result.invalid_count ? "text-danger-700" : ""}`}>{result.invalid_count}</p><p className="text-xs text-muted">{t("whatsapp.import.invalid")}</p></div>
          </div>
          <p className="text-xs text-muted">{t("whatsapp.import.columns", { phone: result.phone_column, name: result.name_column || "—" })}</p>
          {result.invalid.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-danger-700">{t("whatsapp.import.showInvalid")}</summary>
              <ul className="mt-1 max-h-28 overflow-y-auto">
                {result.invalid.map((r) => <li key={r.row}>{t("whatsapp.import.row", { row: r.row })}: {r.name} <span className="font-mono">{r.value || "—"}</span></li>)}
              </ul>
            </details>
          )}
        </div>
      )}
      {read.isError && <InlineAlert>{errorMessage(read.error, t)}</InlineAlert>}
      <button type="button" onClick={sample} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
        <Download className="size-3.5" />{t("whatsapp.import.sample")}
      </button>
      {result && result.contacts.length > 0 && (
        <label className="flex items-start gap-2 rounded-md bg-surface p-3 text-[13px]">
          <input type="checkbox" className="mt-0.5 size-4 accent-[#25D366]" checked={consent} onChange={(e) => onConsent(e.target.checked)} />
          <span>
            <span className="font-medium">{t("whatsapp.import.consent")}</span>
            <span className="block text-xs text-muted">{t("whatsapp.import.consentHelp")}</span>
          </span>
        </label>
      )}
      {result && consent && (
        <p className="flex items-center gap-1.5 text-xs text-success-700"><CheckCircle2 className="size-3.5" />{t("whatsapp.import.ready", { count: result.contacts.length })}</p>
      )}
    </div>
  );
}
