import React, { useEffect, useState, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';

const EXPENSE_CATEGORIES = [
  'Ingredients',
  'LPG',
  'Electricity',
  'Salaries',
  'Transport',
  'Packaging',
  'Maintenance',
  'Delivery commissions',
  'Capital Expenditure',
  'Other expenses',
];

interface ExpenseRow {
  id: string;
  category: string;
  description: string;
  amount: number;
  expense_date: string;
  payment_mode: string;
  is_capex: number;
}

export const ExpensesPage: React.FC = () => {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [category, setCategory] = useState('LPG');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState('cash');

  const loadExpenses = useCallback(async () => {
    const res = await apiFetch<{ expenses: ExpenseRow[] }>('/api/expenses');
    setExpenses(res.expenses);
  }, []);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        category,
        description,
        amount: Number(amount),
        expenseDate,
        paymentMode,
        isCapex: category === 'Capital Expenditure',
      }),
    });
    setDescription('');
    setAmount('');
    await loadExpenses();
  };

  const totalOpex = expenses.filter((e) => !e.is_capex).reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
        <div className="sm:col-span-2">
          <label className="block text-[#A3A3A3] mb-1">Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white">
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[#A3A3A3] mb-1">Description</label>
          <input required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Commercial LPG refill" className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Amount ₹</label>
          <input required type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
        </div>
        <button type="submit" className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-2.5 font-bold text-[#111111]">
          <Plus className="h-4 w-4" />
          <span>Add Expense</span>
        </button>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Date</label>
          <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Payment Mode</label>
          <select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white">
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank">Bank</option>
          </select>
        </div>
      </form>

      <div className="flex items-center justify-between text-xs text-[#A3A3A3]">
        <span>Total Operating Expenses Recorded:</span>
        <span className="font-mono-num text-lg font-bold text-[#FACC15]">₹{totalOpex.toFixed(2)}</span>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-[#1C1C1C] border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-[#A3A3A3]">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Mode</th>
              <th className="px-4 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {expenses.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-[#A3A3A3]">No expenses logged yet.</td></tr>
            ) : (
              expenses.map((ex) => (
                <tr key={ex.id}>
                  <td className="px-4 py-3 font-mono-num text-[#A3A3A3]">{ex.expense_date}</td>
                  <td className="px-4 py-3 font-semibold text-white">
                    {ex.category} {ex.is_capex === 1 ? '(CapEx)' : ''}
                  </td>
                  <td className="px-4 py-3 text-[#A3A3A3]">{ex.description}</td>
                  <td className="px-4 py-3 uppercase text-[#A3A3A3]">{ex.payment_mode}</td>
                  <td className="px-4 py-3 text-right font-mono-num font-bold text-white">₹{ex.amount.toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
