import React, { useEffect, useState, useCallback } from 'react';
import { UserPlus } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface StaffRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role_name: string;
  role_label: string;
  salary_monthly: number;
  is_active: number;
  last_login_at: string | null;
}

interface AuditLogRow {
  id: string;
  staff_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  created_at: string;
}

export const StaffPage: React.FC = () => {
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [roles, setRoles] = useState<Array<{ id: string; name: string; label: string; permissions_json: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleName, setRoleName] = useState<'manager' | 'cashier'>('cashier');
  const [salary, setSalary] = useState('12000');
  const [msg, setMsg] = useState('');

  const loadData = useCallback(async () => {
    const [sRes, aRes] = await Promise.all([
      apiFetch<{ staff: StaffRow[]; roles: typeof roles }>('/api/staff'),
      apiFetch<{ logs: AuditLogRow[] }>('/api/audit-logs'),
    ]);
    setStaffList(sRes.staff);
    setRoles(sRes.roles);
    setAuditLogs(aRes.logs);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, roleName, salaryMonthly: Number(salary) }),
      });
      setName('');
      setEmail('');
      setPassword('');
      setMsg('Staff account created.');
      await loadData();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const toggleActive = async (row: StaffRow) => {
    await apiFetch(`/api/staff/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !row.is_active }),
    });
    await loadData();
  };

  return (
    <div className="space-y-6">
      {msg && <div className="rounded-xl bg-[#FACC15]/15 border border-[#FACC15]/40 px-4 py-2.5 text-xs text-[#FACC15]">{msg}</div>}

      {/* Create Staff Form */}
      <form onSubmit={handleCreateStaff} className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
        <div>
          <label className="block text-[#A3A3A3] mb-1">Full Name</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Email</label>
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Password</label>
          <input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white" />
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Role</label>
          <select value={roleName} onChange={(e) => setRoleName(e.target.value as 'manager' | 'cashier')} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 text-white">
            <option value="cashier">Cashier</option>
            <option value="manager">Manager</option>
          </select>
        </div>
        <div>
          <label className="block text-[#A3A3A3] mb-1">Monthly Salary ₹</label>
          <input type="number" value={salary} onChange={(e) => setSalary(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111111] px-3 py-2 font-mono-num text-white" />
        </div>
        <button type="submit" className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] py-2.5 font-bold text-[#111111]">
          <UserPlus className="h-4 w-4" />
          <span>Create Staff</span>
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 font-display text-sm font-bold text-white">
            Staff Directory ({staffList.length})
          </div>
          <div className="divide-y divide-white/10 text-xs">
            {staffList.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">
                    {s.name} · <span className="text-[#FACC15] capitalize">{s.role_name}</span>
                  </div>
                  <div className="text-[#A3A3A3]">{s.email}</div>
                </div>
                {s.role_name !== 'owner' && (
                  <button
                    onClick={() => toggleActive(s)}
                    className={`rounded-lg px-3 py-1 font-semibold ${
                      s.is_active ? 'bg-[#22C55E]/15 text-[#22C55E]' : 'bg-[#EF4444]/15 text-[#EF4444]'
                    }`}
                  >
                    {s.is_active ? 'Active' : 'Disabled'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[#1C1C1C] border border-white/10 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 font-display text-sm font-bold text-white">
            Security &amp; Operations Audit Log
          </div>
          <div className="divide-y divide-white/10 max-h-96 overflow-y-auto text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex justify-between gap-2">
                <div>
                  <span className="font-semibold text-white">{log.action}</span>
                  <div className="text-[11px] text-[#A3A3A3]">
                    {log.staff_name} · {log.entity_type}
                  </div>
                </div>
                <span className="font-mono-num text-[11px] text-[#A3A3A3] shrink-0">
                  {new Date(log.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
