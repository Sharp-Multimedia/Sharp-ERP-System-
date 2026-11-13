import { CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { WhatsAppBillButton } from "@/features/whatsapp/WhatsAppBillButton";
import type { POSInvoice } from "@/types/api";

interface ReceiptModalProps {
  invoice: POSInvoice | null;
  onClose: () => void;
  onNewSale: () => void;
}

export function ReceiptModal({ invoice, onClose, onNewSale }: ReceiptModalProps) {

  if (!invoice) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      open={!!invoice}
      onClose={onClose}
      title=""
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <div className="flex items-center gap-2">
            <WhatsAppBillButton invoiceId={invoice.id} phone={invoice.customer_phone} />
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={handlePrint}>
              Print Receipt
            </Button>
            <Button onClick={onNewSale}>
              New Order
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Success Banner */}
        <div className="flex items-center gap-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-900">
          <CheckCircle2 className="size-6 text-emerald-600 shrink-0" />
          <div>
            <p className="font-semibold text-sm">Order Completed Successfully</p>
            <p className="text-xs text-emerald-700">
              Invoice <span className="font-mono font-bold">{invoice.number}</span>
            </p>
          </div>
        </div>

        {/* Printable 80mm Receipt Slip */}
        <div
          id="pos-thermal-receipt"
          className="mx-auto max-w-[340px] rounded-lg border border-dashed border-line bg-white p-4 font-mono text-[11px] leading-tight text-black shadow-sm"
        >
          {/* Store Header */}
          <div className="text-center pb-2 border-b border-dashed border-zinc-300">
            <h2 className="text-base font-bold uppercase tracking-wide">{invoice.store_name}</h2>
            <p className="text-xs font-semibold">{invoice.store_code}</p>
            <p className="mt-1 text-[10px] text-zinc-600">Tax Invoice / Cash Memo</p>
          </div>

          {/* Meta Info */}
          <div className="py-2 border-b border-dashed border-zinc-300 space-y-0.5 text-[11px]">
            <div className="flex justify-between">
              <span>Inv No:</span>
              <span className="font-bold">{invoice.number}</span>
            </div>
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{new Date(invoice.billed_at).toLocaleString("en-IN")}</span>
            </div>
            <div className="flex justify-between">
              <span>Counter:</span>
              <span>{invoice.counter_code || "C1"} · Cashier: {invoice.cashier_name || "Cashier"}</span>
            </div>
            {invoice.customer_name && (
              <div className="flex justify-between pt-1 border-t border-dotted border-zinc-200">
                <span>Customer:</span>
                <span className="font-semibold">{invoice.customer_name} {invoice.customer_phone ? `(${invoice.customer_phone})` : ""}</span>
              </div>
            )}
          </div>

          {/* Items Table */}
          <div className="py-2 border-b border-dashed border-zinc-300">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-zinc-300 pb-1 text-[10px] uppercase text-zinc-600">
                  <th className="py-1">Item</th>
                  <th className="py-1 text-center">Qty</th>
                  <th className="py-1 text-right">Rate</th>
                  <th className="py-1 text-right">Amt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dotted divide-zinc-200">
                {invoice.items.map((it) => (
                  <tr key={it.id} className="align-top">
                    <td className="py-1.5 pr-1">
                      <div className="font-medium text-[11px]">{it.product_name}</div>
                      <div className="text-[9px] text-zinc-500">GST {it.tax_rate}% · {it.unit_code}</div>
                      {!!it.serial_numbers?.length && (
                        <div className="font-mono text-[9px] text-zinc-700">
                          IMEI/SN: {it.serial_numbers.join(", ")}
                          {!!it.warranty_months && <span className="block font-sans">Warranty: {it.warranty_months} months</span>}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 text-center font-semibold">{Number(it.quantity)}</td>
                    <td className="py-1.5 text-right">₹{Number(it.unit_price).toFixed(2)}</td>
                    <td className="py-1.5 text-right font-semibold">₹{Number(it.line_total).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="py-2 border-b border-dashed border-zinc-300 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span>Items Subtotal:</span>
              <span>₹{Number(invoice.items_total).toFixed(2)}</span>
            </div>
            {Number(invoice.discount_total) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Total Discount:</span>
                <span>-₹{Number(invoice.discount_total).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-[10px] text-zinc-600">
              <span>CGST:</span>
              <span>₹{Number(invoice.cgst_total).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[10px] text-zinc-600">
              <span>SGST:</span>
              <span>₹{Number(invoice.sgst_total).toFixed(2)}</span>
            </div>
            {Number(invoice.round_off) !== 0 && (
              <div className="flex justify-between text-[10px] text-zinc-600">
                <span>Round Off:</span>
                <span>₹{Number(invoice.round_off).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 border-t border-zinc-300 text-sm font-bold">
              <span>GRAND TOTAL:</span>
              <span>₹{Number(invoice.grand_total).toFixed(2)}</span>
            </div>
          </div>

          {/* Payment Details */}
          <div className="py-2 border-b border-dashed border-zinc-300 space-y-0.5 text-[11px]">
            <div className="flex justify-between">
              <span>Payment Mode:</span>
              <span className="font-bold uppercase">
                {invoice.payments.map((p) => p.method).join(", ") || "CREDIT"}
              </span>
            </div>
            {Number(invoice.credit_total) > 0 && (
              <>
                <div className="flex justify-between">
                  <span>Paid Now:</span>
                  <span>₹{(Number(invoice.grand_total) - Number(invoice.credit_total)).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-red-700">
                  <span>BALANCE DUE:</span>
                  <span>₹{Number(invoice.credit_total).toFixed(2)}</span>
                </div>
              </>
            )}
            {Number(invoice.cash_tendered) > 0 && (
              <>
                <div className="flex justify-between">
                  <span>Cash Received:</span>
                  <span>₹{Number(invoice.cash_tendered).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>Change Given:</span>
                  <span>₹{Number(invoice.change_given).toFixed(2)}</span>
                </div>
              </>
            )}
          </div>

          {/* Footer Note */}
          <div className="pt-3 text-center text-[10px] text-zinc-500 space-y-1">
            <p>Thank you for shopping with us!</p>
            <p>*** Please visit again ***</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
