import React, { useEffect, useState, useCallback } from 'react';
import { X, Award, CheckCircle2, Printer, AlertCircle, Copy } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { usePrinter } from '../contexts/PrinterContext';

interface BillingModalProps {
  sessionId?: string | null;
  orderId?: string | null;
  title: string;
  onClose: () => void;
  onPaid: () => void;
}

interface PreparedBill {
  bill: {
    id: string;
    bill_number: string;
    subtotal: number;
    discount_amount: number;
    reward_discount: number;
    tax_label: string;
    tax_rate_percent: number;
    tax_amount: number;
    final_amount: number;
  };
  items: Array<{
    id: string;
    item_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

export const BillingModal: React.FC<BillingModalProps> = ({ sessionId, orderId, title, onClose, onPaid }) => {
  const { status: printerStatus, statusLabel: printerStatusLabel, reprintPrintJob } = usePrinter();
  const [prepared, setPrepared] = useState<PreparedBill | null>(null);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [rewardsLookup, setRewardsLookup] = useState<{
    customer: { masked_mobile: string; points_balance: number; isNew?: boolean };
    pointsToUnlock: number;
    eligibleDishes: Array<{ id: string; name: string; price: number }>;
  } | null>(null);
  const [redeemItemId, setRedeemItemId] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'split'>('cash');
  const [cashAmount, setCashAmount] = useState('0');
  const [upiAmount, setUpiAmount] = useState('0');
  const [upiVerified, setUpiVerified] = useState(false);
  const [upiReference, setUpiReference] = useState('');

  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [receiptResult, setReceiptResult] = useState<{
    printJobId: string;
    receiptText: string;
    rewards: { maskedMobile: string; pointsEarned: number; pointsBalance: number } | null;
  } | null>(null);

  const prepareBill = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<PreparedBill>('/api/billing/prepare', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sessionId || undefined,
          orderId: orderId || undefined,
          discountAmount: Number(discountAmount || 0),
          discountReason,
          customerMobile: customerMobile.trim() || undefined,
          redeemMenuItemId: redeemItemId || undefined,
        }),
      });
      setPrepared(data);
      const total = data.bill.final_amount;
      if (paymentMethod === 'cash') {
        setCashAmount(String(total));
        setUpiAmount('0');
      } else if (paymentMethod === 'upi') {
        setCashAmount('0');
        setUpiAmount(String(total));
      } else {
        const half = Number((total / 2).toFixed(2));
        setCashAmount(String(half));
        setUpiAmount(String(Number((total - half).toFixed(2))));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [sessionId, orderId, discountAmount, discountReason, customerMobile, redeemItemId, paymentMethod]);

  useEffect(() => {
    prepareBill();
  }, [prepareBill]);

  const handleLookupRewards = async () => {
    if (customerMobile.replace(/\D/g, '').length < 10) {
      setError('Enter a 10-digit mobile number for MOW Rewards');
      return;
    }
    setError('');
    try {
      const res = await apiFetch<typeof rewardsLookup>(`/api/rewards/lookup?mobile=${encodeURIComponent(customerMobile)}`);
      setRewardsLookup(res);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleConfirmPayment = async () => {
    if (!prepared) return;
    setError('');
    setPaying(true);
    try {
      const idempotencyKey = `pay_${prepared.bill.id}_${Date.now()}`;
      const res = await apiFetch<{
        printJobId: string;
        receiptText: string;
        rewards: { maskedMobile: string; pointsEarned: number; pointsBalance: number } | null;
      }>(`/api/billing/${prepared.bill.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod,
          cashAmount: Number(cashAmount || 0),
          upiAmount: Number(upiAmount || 0),
          upiVerified,
          upiReference,
          idempotencyKey,
          redeemMenuItemId: redeemItemId || undefined,
        }),
      });
      setReceiptResult({ printJobId: res.printJobId, receiptText: res.receiptText, rewards: res.rewards });
      onPaid();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPaying(false);
    }
  };

  const handleMethodChange = (method: 'cash' | 'upi' | 'split') => {
    setPaymentMethod(method);
    const total = prepared?.bill.final_amount || 0;
    if (method === 'cash') {
      setCashAmount(String(total));
      setUpiAmount('0');
    } else if (method === 'upi') {
      setCashAmount('0');
      setUpiAmount(String(total));
    } else {
      const half = Number((total / 2).toFixed(2));
      setCashAmount(String(half));
      setUpiAmount(String(Number((total - half).toFixed(2))));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-[#1C1C1C] border border-white/10">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Counter Billing · {title}</h2>
            {prepared && <p className="font-mono-num text-xs text-[#A3A3A3]">{prepared.bill.bill_number}</p>}
          </div>
          <button onClick={onClose} className="text-[#A3A3A3] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#FCA5A5]">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{error}</span>
            </div>
          )}

          {receiptResult ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 p-4 text-[#22C55E]">
                <CheckCircle2 className="h-6 w-6 shrink-0" />
                <div>
                  <div className="font-semibold text-white">Payment Confirmed &amp; Table Released</div>
                  {receiptResult.rewards && (
                    <div className="text-xs text-[#A3A3A3] mt-0.5">
                      MOW Rewards ({receiptResult.rewards.maskedMobile}): +{receiptResult.rewards.pointsEarned} pt · Balance:{' '}
                      {receiptResult.rewards.pointsBalance} pts
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-[#111111] border border-white/10 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <span className="text-xs font-semibold text-[#FACC15]">Customer Receipt Preview</span>
                    <span className="ml-2 text-[11px] text-[#A3A3A3]">· {printerStatusLabel}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {printerStatus === 'connected' && (
                      <button
                        type="button"
                        onClick={() => reprintPrintJob(receiptResult.printJobId)}
                        className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:border-[#FACC15]"
                      >
                        <Copy className="h-3.5 w-3.5 text-[#FACC15]" />
                        <span>Duplicate Reprint</span>
                      </button>
                    )}
                    <button
                      onClick={() => window.print()}
                      className="flex items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Browser Print</span>
                    </button>
                  </div>
                </div>
                <pre className="font-mono-num text-xs text-white whitespace-pre-wrap leading-relaxed overflow-x-auto">
                  {receiptResult.receiptText}
                </pre>
              </div>

              <button
                onClick={onClose}
                className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-semibold text-white hover:bg-white/15"
              >
                Done &amp; Close
              </button>
            </div>
          ) : loading && !prepared ? (
            <div className="h-48 rounded-xl bg-[#111111] animate-pulse" />
          ) : prepared ? (
            <>
              {/* Itemized Bill Summary */}
              <div className="rounded-xl bg-[#111111] border border-white/10 p-4">
                <h3 className="text-xs font-semibold text-[#A3A3A3] mb-3">Verified Items (Cancelled Excluded)</h3>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {prepared.items.map((it) => (
                    <div key={it.id} className="flex justify-between text-sm">
                      <span className="text-white">
                        {it.quantity} × {it.item_name}
                      </span>
                      <span className="font-mono-num text-white">₹{it.line_total.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-sm">
                  <div className="flex justify-between text-[#A3A3A3]">
                    <span>Subtotal</span>
                    <span className="font-mono-num text-white">₹{prepared.bill.subtotal.toFixed(2)}</span>
                  </div>
                  {prepared.bill.discount_amount > 0 && (
                    <div className="flex justify-between text-[#22C55E]">
                      <span>Discount</span>
                      <span className="font-mono-num">-₹{prepared.bill.discount_amount.toFixed(2)}</span>
                    </div>
                  )}
                  {prepared.bill.reward_discount > 0 && (
                    <div className="flex justify-between text-[#FACC15]">
                      <span>MOW Rewards Redemption</span>
                      <span className="font-mono-num">-₹{prepared.bill.reward_discount.toFixed(2)}</span>
                    </div>
                  )}
                  {prepared.bill.tax_amount > 0 && (
                    <div className="flex justify-between text-[#A3A3A3]">
                      <span>
                        {prepared.bill.tax_label} ({prepared.bill.tax_rate_percent}%)
                      </span>
                      <span className="font-mono-num text-white">₹{prepared.bill.tax_amount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-white/10 text-base font-bold">
                    <span>Final Payable</span>
                    <span className="font-mono-num text-xl text-[#FACC15]">₹{prepared.bill.final_amount.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Discount + MOW Rewards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#111111] border border-white/10 p-4 space-y-2.5">
                  <label className="block text-xs font-semibold text-[#A3A3A3]">Authorized Discount (₹)</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value)}
                      className="w-24 rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-1.5 text-sm font-mono-num text-white"
                    />
                    <input
                      type="text"
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder="Reason"
                      className="flex-1 rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-1.5 text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={prepareBill}
                    className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
                  >
                    Apply Discount
                  </button>
                </div>

                <div className="rounded-xl bg-[#111111] border border-white/10 p-4 space-y-2.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[#FACC15]">
                    <Award className="h-3.5 w-3.5" />
                    <span>MOW Rewards (Optional with Consent)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={customerMobile}
                      onChange={(e) => setCustomerMobile(e.target.value)}
                      placeholder="10-digit mobile"
                      className="flex-1 rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-1.5 text-sm font-mono-num text-white"
                    />
                    <button
                      type="button"
                      onClick={handleLookupRewards}
                      className="rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-[#111111]"
                    >
                      Check
                    </button>
                  </div>
                  {rewardsLookup && (
                    <div className="text-xs text-[#A3A3A3] space-y-1.5">
                      <div>
                        Member: <span className="text-white">{rewardsLookup.customer.masked_mobile}</span> · Points:{' '}
                        <span className="font-bold text-[#FACC15]">{rewardsLookup.customer.points_balance}</span>
                      </div>
                      {rewardsLookup.customer.points_balance >= rewardsLookup.pointsToUnlock && (
                        <select
                          value={redeemItemId}
                          onChange={(e) => setRedeemItemId(e.target.value)}
                          className="w-full rounded-lg border border-[#FACC15]/40 bg-[#1C1C1C] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="">Do not redeem reward on this bill</option>
                          {rewardsLookup.eligibleDishes.map((d) => (
                            <option key={d.id} value={d.id}>
                              Redeem 10 pts: {d.name} (₹{d.price})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Payment Method & Verification */}
              <div className="rounded-xl bg-[#111111] border border-white/10 p-4 space-y-3">
                <label className="block text-xs font-semibold text-[#A3A3A3]">Counter Payment Method</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['cash', 'upi', 'split'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleMethodChange(m)}
                      className={`rounded-xl py-2.5 text-xs font-bold uppercase ${
                        paymentMethod === m
                          ? 'bg-[#FACC15] text-[#111111]'
                          : 'bg-[#1C1C1C] text-[#A3A3A3] border border-white/10 hover:text-white'
                      }`}
                    >
                      {m === 'upi' ? 'Physical UPI QR' : m}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {(paymentMethod === 'cash' || paymentMethod === 'split') && (
                    <div>
                      <label className="block text-xs text-[#A3A3A3] mb-1">Cash Amount (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={cashAmount}
                        onChange={(e) => setCashAmount(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-2 text-sm font-mono-num text-white"
                      />
                    </div>
                  )}
                  {(paymentMethod === 'upi' || paymentMethod === 'split') && (
                    <div>
                      <label className="block text-xs text-[#A3A3A3] mb-1">UPI Amount (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={upiAmount}
                        onChange={(e) => setUpiAmount(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-2 text-sm font-mono-num text-white"
                      />
                    </div>
                  )}
                </div>

                {(paymentMethod === 'upi' || paymentMethod === 'split') && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={upiReference}
                      onChange={(e) => setUpiReference(e.target.value)}
                      placeholder="UPI Transaction Ref / Last 4 digits (Optional)"
                      className="w-full rounded-lg border border-white/10 bg-[#1C1C1C] px-3 py-2 text-xs text-white"
                    />
                    <label className="flex items-center gap-2 text-xs text-[#FACC15] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiVerified}
                        onChange={(e) => setUpiVerified(e.target.checked)}
                        className="h-4 w-4 accent-[#FACC15]"
                      />
                      <span>I have manually verified the physical UPI QR payment receipt</span>
                    </label>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleConfirmPayment}
                  disabled={paying}
                  className="w-full rounded-xl bg-[#22C55E] py-3 text-sm font-bold text-[#111111] hover:bg-[#22C55E]/90 disabled:opacity-50"
                >
                  {paying ? 'Confirming Payment...' : `Confirm Payment · ₹${prepared.bill.final_amount.toFixed(2)}`}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
