import React, { useEffect, useState } from 'react';
import { Award, Search } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface LoyaltyCustomer {
  id: string;
  masked_mobile: string;
  name: string;
  points_balance: number;
  total_visits: number;
  total_spent: number;
  created_at: string;
}

interface LoyaltyLedgerRow {
  id: string;
  masked_mobile: string;
  entry_type: string;
  points_delta: number;
  balance_after: number;
  notes: string;
  created_at: string;
}

export const RewardsPage: React.FC = () => {
  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [ledger, setLedger] = useState<LoyaltyLedgerRow[]>([]);
  const [lookupMobile, setLookupMobile] = useState('');
  const [lookupResult, setLookupResult] = useState<string>('');

  useEffect(() => {
    apiFetch<{ customers: LoyaltyCustomer[]; ledger: LoyaltyLedgerRow[] }>('/api/rewards/customers').then((res) => {
      setCustomers(res.customers);
      setLedger(res.ledger);
    });
  }, []);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ customer: { masked_mobile: string; points_balance: number }; pointsToUnlock: number }>(
        `/api/rewards/lookup?mobile=${encodeURIComponent(lookupMobile)}`
      );
      setLookupResult(
        `Member ${res.customer.masked_mobile}: ${res.customer.points_balance} pts (${
          res.customer.points_balance >= res.pointsToUnlock ? 'Reward Unlocked!' : `${res.pointsToUnlock - res.customer.points_balance} more pts to unlock`
        })`
      );
    } catch (err) {
      setLookupResult((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Programme Banner */}
      <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#FACC15]">
            <Award className="h-5 w-5" />
            <h2 className="font-display text-lg font-bold text-white">MOW Rewards · Eat. Earn. Repeat.</h2>
          </div>
          <p className="mt-1 text-xs text-[#A3A3A3]">
            Optional loyalty program · 1 point per eligible paid visit ≥ ₹100 · 10 points unlock 1 eligible dish up to ₹100.
          </p>
        </div>

        <form onSubmit={handleLookup} className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#A3A3A3]" />
            <input
              type="tel"
              value={lookupMobile}
              onChange={(e) => setLookupMobile(e.target.value)}
              placeholder="Lookup 10-digit mobile"
              className="rounded-xl border border-white/10 bg-[#111111] pl-8 pr-3 py-2 text-xs font-mono-num text-white"
            />
          </div>
          <button type="submit" className="rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#111111]">
            Lookup
          </button>
        </form>
      </div>

      {lookupResult && (
        <div className="rounded-xl bg-[#FACC15]/10 border border-[#FACC15]/30 px-4 py-2.5 text-xs font-semibold text-[#FACC15]">
          {lookupResult}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 font-display text-sm font-bold text-white">
            Enrolled Members ({customers.length})
          </div>
          {customers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#A3A3A3]">
              Members appear automatically when customers opt in at counter billing.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[#A3A3A3]">
                <tr>
                  <th className="px-4 py-2.5">Mobile</th>
                  <th className="px-4 py-2.5 text-right">Points</th>
                  <th className="px-4 py-2.5 text-right">Visits</th>
                  <th className="px-4 py-2.5 text-right">Total Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5 font-mono-num text-white">{c.masked_mobile}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold text-[#FACC15]">{c.points_balance}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#A3A3A3]">{c.total_visits}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-white">₹{c.total_spent.toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 font-display text-sm font-bold text-white">
            Points &amp; Redemption Ledger
          </div>
          {ledger.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#A3A3A3]">No loyalty transactions yet.</div>
          ) : (
            <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
              {ledger.map((row) => (
                <div key={row.id} className="px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-mono-num text-white font-semibold">{row.masked_mobile}</span>
                    <span className="mx-2 text-[#A3A3A3]">·</span>
                    <span className="capitalize text-[#A3A3A3]">{row.entry_type}</span>
                    <p className="text-[11px] text-[#A3A3A3] mt-0.5">{row.notes}</p>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className={row.points_delta >= 0 ? 'text-[#22C55E] font-bold' : 'text-[#FACC15] font-bold'}>
                      {row.points_delta >= 0 ? `+${row.points_delta}` : row.points_delta} pts
                    </div>
                    <div className="text-[11px] text-[#A3A3A3]">Bal: {row.balance_after}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
