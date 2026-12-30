import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, History, LockKeyhole, Plus, RefreshCw, Save, ShieldAlert, Trash2 } from 'lucide-react';
import axios from 'axios';
import { Toaster, toast } from 'sonner';
import { useHRMSAuth } from '../../contexts/HRMSAuthContext';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/hrms/salary`;
const employeeAPI = `${process.env.REACT_APP_BACKEND_URL}/api/hrms/employees`;
const earningCodes = ['BASIC', 'HRA', 'CONVEYANCE', 'SPECIAL_ALLOWANCE', 'MEDICAL_ALLOWANCE', 'OTHER_ALLOWANCE', 'BONUS', 'INCENTIVE', 'OVERTIME'];
const deductionCodes = ['PF', 'ESI', 'PROFESSIONAL_TAX', 'TDS', 'LOAN', 'ADVANCE', 'OTHER_DEDUCTION', 'LWF'];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const blankComponent = (componentType, code) => ({ name: code, component_type: componentType, code, amount: 0, percentage: null, calculation_base: null, is_variable: false });
const getApiErrorMessage = (error, fallback) => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => {
      const location = Array.isArray(item?.loc) ? item.loc.join('.') : '';
      const message = typeof item?.msg === 'string' ? item.msg : 'Invalid value';
      return location ? `${location}: ${message}` : message;
    }).join('; ');
  }
  if (typeof detail?.message === 'string') return detail.message;
  if (typeof error?.response?.data?.message === 'string') return error.response.data.message;
  return fallback;
};
const monthlyEarningValues = (earnings) => {
  const bases = Object.fromEntries(earnings.filter((item) => item.percentage === null || item.percentage === undefined).map((item) => [item.code, Number(item.amount || 0)]));
  bases.GROSS = Object.values(bases).reduce((total, amount) => total + amount, 0);
  return earnings.map((item) => item.percentage === null || item.percentage === undefined ? Number(item.amount || 0) : (bases[item.calculation_base] || 0) * Number(item.percentage || 0) / 100);
};
const componentAmount = (component, earnings, earningsValues) => {
  const bases = earningsValues ? Object.fromEntries(earnings.map((item, index) => [item.code, earningsValues[index]])) : Object.fromEntries(earnings.filter((item) => item.percentage === null || item.percentage === undefined).map((item) => [item.code, Number(item.amount || 0)]));
  bases.GROSS = earningsValues ? earningsValues.reduce((total, amount) => total + amount, 0) : Object.values(bases).reduce((total, amount) => total + amount, 0);
  if (component.code === 'ESI' && Number(bases.BASIC || 0) >= 21000) return 0;
  if (component.percentage === null || component.percentage === undefined || component.percentage === '') return Number(component.amount || 0);
  if (component.code === 'PF') return Math.min(Number(bases.BASIC || 0), 25000) * Number(component.percentage || 0) / 100;
  const base = bases[component.calculation_base] || 0;
  if (component.code === 'LWF') return Math.min((bases.GROSS || 0) * 0.2 / 100, 35);
  return base * Number(component.percentage || 0) / 100;
};

const ComponentEditor = ({ title, type, codes, components, onChange }) => {
  const availableCodes = codes.filter((code) => !components.some((item) => item.code === code));
  const updateComponent = (index, updates) => onChange(components.map((item, itemIndex) => itemIndex === index ? { ...item, ...updates } : item));
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-gray-900">{title}</h3>{availableCodes.length > 0 && <button type="button" onClick={() => onChange([...components, blankComponent(type, availableCodes[0])])} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"><Plus className="h-3.5 w-3.5" />Add</button>}</div>
      {components.map((item, index) => <div key={`${type}-${index}`} className="grid gap-2 rounded-md border border-gray-200 p-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1.2fr_auto] lg:items-end">
        <label className="block text-xs font-medium text-gray-600">Component<select value={item.code} onChange={(event) => {
          const code = event.target.value;
          updateComponent(index, code === 'LWF'
            ? { code, name: code, amount: 0, percentage: 0.2, calculation_base: 'GROSS' }
            : { code, name: code, ...(item.code === 'LWF' ? { amount: 0, percentage: null, calculation_base: null } : {}) });
        }} className="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-sm text-gray-900">{codes.map((code) => <option key={code} value={code}>{code.replaceAll('_', ' ')}</option>)}</select></label>
        <label className="block text-xs font-medium text-gray-600">Calculation<select disabled={item.code === 'LWF'} value={item.percentage === null || item.percentage === undefined ? 'fixed' : 'percentage'} onChange={(event) => updateComponent(index, event.target.value === 'fixed' ? { percentage: null, calculation_base: null } : { amount: 0, percentage: 0, calculation_base: type === 'deduction' ? 'GROSS' : 'BASIC' })} className="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-sm text-gray-900 disabled:bg-gray-100"><option value="fixed">Fixed amount</option><option value="percentage">Percentage</option></select></label>
        <label className="block text-xs font-medium text-gray-600">{item.percentage === null || item.percentage === undefined ? 'Monthly amount (INR)' : 'Rate (%)'}<input type="number" min="0" step="0.01" disabled={item.code === 'LWF'} value={item.percentage === null || item.percentage === undefined ? item.amount : item.percentage} onChange={(event) => updateComponent(index, item.percentage === null || item.percentage === undefined ? { amount: Number(event.target.value) } : { percentage: Number(event.target.value) })} className="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-sm text-gray-900 disabled:bg-gray-100" /></label>
        {item.percentage !== null && item.percentage !== undefined && <label className="block text-xs font-medium text-gray-600">Based on<select disabled={item.code === 'LWF'} value={item.calculation_base || ''} onChange={(event) => updateComponent(index, { calculation_base: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-sm text-gray-900 disabled:bg-gray-100"><option value="">Choose base</option>{(type === 'earning' ? ['BASIC', 'GROSS', ...earningCodes.filter((code) => code !== 'BASIC')] : ['GROSS', ...earningCodes]).map((code) => <option key={code} value={code}>{code}</option>)}</select></label>}
        {item.code === 'LWF' && <p className="text-xs text-gray-500 sm:col-span-2 lg:col-span-4">0.2% of gross salary, capped at ₹35 per month.</p>}
        <button type="button" aria-label={`Remove ${item.code}`} title="Remove component" onClick={() => onChange(components.filter((_, itemIndex) => itemIndex !== index))} className="flex h-9 w-9 items-center justify-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
      </div>)}
      {components.length === 0 && <p className="text-sm text-gray-500">No {title.toLowerCase()} configured.</p>}
    </section>
  );
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const printPayslip = (payslip) => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;
  const rows = (items) => items.map((item) => `<tr><td>${escapeHtml(item.name || item.code.replaceAll('_', ' '))}</td><td>${currency.format(Number(item.amount || 0))}</td></tr>`).join('');
  printWindow.document.write(`<!doctype html><html><head><title>Payslip ${escapeHtml(payslip.period)}</title><style>body{font:14px Arial,sans-serif;color:#18212f;margin:40px}header{display:flex;justify-content:space-between;border-bottom:2px solid #e86c16;padding-bottom:18px}h1{font-size:24px;margin:0}h2{font-size:16px;margin:28px 0 8px}p{margin:6px 0;color:#526070}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.summary div{border:1px solid #dfe3e8;padding:14px}.summary strong{display:block;font-size:18px;margin-top:8px}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #e5e7eb}td:last-child{text-align:right}.net{font-size:18px;font-weight:bold;text-align:right;margin-top:22px}@media print{body{margin:20mm}}</style></head><body><header><div><h1>HD MONKS</h1><p>Salary payslip</p></div><div style="text-align:right"><strong>${escapeHtml(payslip.period)}</strong><p>Generated ${escapeHtml(new Date(payslip.generated_at).toLocaleDateString('en-IN'))}</p></div></header><section class="summary"><div>Employee<strong>${escapeHtml(payslip.employee_name)}</strong></div><div>Employee ID<strong>${escapeHtml(payslip.employee_code)}</strong></div><div>Payable days<strong>${escapeHtml(payslip.payable_days)} / ${escapeHtml(payslip.eligible_days || payslip.period_days)}</strong></div></section><h2>Earnings</h2><table>${rows(payslip.earnings || [])}<tr><td><strong>Gross earnings</strong></td><td><strong>${currency.format(payslip.gross_pay)}</strong></td></tr></table><h2>Deductions</h2><table>${rows(payslip.deductions || [])}<tr><td><strong>Total deductions</strong></td><td><strong>${currency.format(payslip.total_deductions)}</strong></td></tr></table><p class="net">Net pay: ${currency.format(payslip.net_pay)}</p><p>Unpaid time: ${escapeHtml(payslip.unpaid_days)} day(s). Payroll basis: calendar days.</p><script>window.onload=()=>window.print();</script></body></html>`);
  printWindow.document.close();
};

const SalaryManagement = () => {
  const { token, roles, hasPermission, user, refreshKey } = useHRMSAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [employees, setEmployees] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [salary, setSalary] = useState(null);
  const [history, setHistory] = useState([]);
  const [payslips, setPayslips] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [monthlySummary, setMonthlySummary] = useState([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryRefresh, setSummaryRefresh] = useState(0);
  const [salaryView, setSalaryView] = useState('overview');
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [form, setForm] = useState({ template_id: '', effective_date: '', ctc: '', change_type: 'initial', change_reason: '', earnings: [blankComponent('earning', 'BASIC')], deductions: [] });
  const [template, setTemplate] = useState({ name: '', description: '', earnings: [blankComponent('earning', 'BASIC')], deductions: [] });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const canManage = hasPermission('salary.create') || hasPermission('salary.update');
  const canCreateTemplate = hasPermission('salary.create');
  const canCalculatePayroll = hasPermission('payroll.calculate');
  const canViewAny = hasPermission('salary.view');
  const canAccessSalary = canViewAny || roles.includes('employee');
  const earningsValues = monthlyEarningValues(form.earnings);
  const calculatedGross = earningsValues.reduce((total, amount) => total + amount, 0);
  const calculatedDeductions = form.deductions.reduce((total, item) => total + componentAmount(item, form.earnings, earningsValues), 0);

  const loadSalary = useCallback(async (employeeId) => {
    if (!employeeId) return;
    setLoading(true);
    try {
      const [salaryResponse, historyResponse, payslipResponse] = await Promise.all([
        axios.get(`${API}/employees/${employeeId}`, { headers }),
        axios.get(`${API}/employees/${employeeId}/history`, { headers }),
        axios.get(`${API}/employees/${employeeId}/payslips`, { headers }),
      ]);
      setSalary(salaryResponse.data.data);
      setHistory(historyResponse.data.data || []);
      setPayslips(payslipResponse.data.data || []);
    } catch (loadError) { setError(getApiErrorMessage(loadError, 'Unable to load salary information.')); }
    finally { setLoading(false); }
  }, [headers]);

  useEffect(() => {
    const load = async () => {
      if (!canAccessSalary) return;
      try {
        const employeeResponse = await axios.get(`${employeeAPI}?page_size=100`, { headers });
        const list = employeeResponse.data.data || [];
        if (canViewAny) {
          setEmployees(list);
          if (list[0]) setSelectedEmployee((current) => current || list[0].id);
          const templateResponse = await axios.get(`${API}/templates`, { headers });
          setTemplates(templateResponse.data.data || []);
        } else {
          const own = list.find((employee) => employee.user_id === user?.id);
          if (own) setSelectedEmployee(own.id);
        }
      } catch (loadError) { setError(getApiErrorMessage(loadError, 'Unable to load salary workspace.')); }
    };
    load();
  }, [headers, canAccessSalary, canViewAny, user, refreshKey]);

  useEffect(() => {
    if (!selectedEmployee) return;
    setSalary(null);
    setHistory([]);
    setPayslips([]);
    loadSalary(selectedEmployee);
  }, [selectedEmployee, loadSalary]);

  useEffect(() => {
    if (!canViewAny || !period) return;
    let active = true;
    setSummaryLoading(true);
    axios.get(`${API}/monthly-summary/${period}`, { headers })
      .then((response) => { if (active) setMonthlySummary(response.data.data || []); })
      .catch((loadError) => { if (active) setError(getApiErrorMessage(loadError, 'Unable to load monthly salary summary.')); })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, [headers, canViewAny, period, refreshKey, summaryRefresh]);

  const saveAssignment = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if ([...form.earnings, ...form.deductions].some((item) => item.percentage !== null && item.percentage !== undefined && !item.calculation_base)) {
      setError('Choose a calculation base for every percentage component.');
      return;
    }
    try {
      const path = salary ? `${API}/employees/${selectedEmployee}/revision` : `${API}/employees/${selectedEmployee}`;
      const changeType = salary && form.change_type === 'initial' ? 'revision' : form.change_type;
      await axios.post(path, { ...form, change_type: changeType, template_id: form.template_id || null, ctc: Number(form.ctc), gross_salary: Number(calculatedGross.toFixed(2)), net_salary: Number((calculatedGross - calculatedDeductions).toFixed(2)) }, { headers });
      const successMessage = salary ? 'Salary revision saved.' : 'Salary assigned.';
      setMessage(successMessage);
      toast.success(successMessage);
      setSummaryRefresh((current) => current + 1);
      await loadSalary(selectedEmployee);
    } catch (saveError) {
      const errorMessage = getApiErrorMessage(saveError, 'Unable to save salary.');
      setError(errorMessage);
      toast.error(errorMessage);
    }
  };

  const saveTemplate = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await axios.post(`${API}/templates`, template, { headers });
      setMessage('Salary template saved.');
      toast.success('Salary template saved.');
      const response = await axios.get(`${API}/templates`, { headers });
      setTemplates(response.data.data || []);
      setTemplate({ name: '', description: '', earnings: [blankComponent('earning', 'BASIC')], deductions: [] });
    } catch (templateError) {
      const errorMessage = getApiErrorMessage(templateError, 'Unable to save salary template.');
      setError(errorMessage);
      toast.error(errorMessage);
    }
  };

  const applyTemplate = (templateId) => {
    const selected = templates.find((item) => item.id === templateId);
    setForm({ ...form, template_id: templateId, earnings: selected?.earnings || [], deductions: selected?.deductions || [] });
  };

  const generatePayslip = async () => {
    setError('');
    setMessage('');
    try {
      const response = await axios.post(`${API}/employees/${selectedEmployee}/payslips/${period}`, {}, { headers });
      setPayslips((current) => [response.data.data, ...current]);
      setMessage(`Payslip generated for ${period}.`);
      toast.success(`Payslip generated for ${period}.`);
    } catch (generateError) {
      const errorMessage = getApiErrorMessage(generateError, 'Unable to generate payslip.');
      setError(errorMessage);
      toast.error(errorMessage);
    }
  };

  return (
    <section className="space-y-6">
      <Toaster position="top-right" richColors />
      <div><p className="text-sm font-semibold uppercase tracking-wider text-orange-600">HRMS / Payroll</p><h2 className="mt-1 text-2xl font-bold text-gray-900">Salary and payslips</h2><p className="mt-2 max-w-3xl text-sm text-gray-600">Payroll adjusts recorded absent or half-day attendance and approved unpaid leave; missing punches are not treated as absences. Statutory rates, eligibility, caps, and tax rules must be verified for the employee's location before payroll is processed.</p></div>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}{message && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {!canAccessSalary && <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-5 text-red-800"><LockKeyhole className="h-5 w-5" /><p>Salary access is restricted for your role.</p></div>}
      {!canViewAny && canAccessSalary && <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800"><LockKeyhole className="h-5 w-5" /><p>Showing your personal salary and payslips.</p></div>}
      {canViewAny && <div role="tablist" aria-label="Salary views" className="flex w-fit gap-1 rounded-md border border-gray-200 bg-gray-50 p-1">
        {[['overview', 'Monthly overview'], ['employee', 'Employee details']].map(([view, label]) => <button key={view} type="button" role="tab" aria-selected={salaryView === view} onClick={() => setSalaryView(view)} className={`rounded px-3 py-2 text-sm font-medium ${salaryView === view ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>{label}</button>)}
      </div>}

      {canViewAny && salaryView === 'overview' && <section className="rounded-lg border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><h3 className="text-lg font-semibold">All employees · monthly salary</h3><p className="mt-1 text-sm text-gray-600">Live payroll estimates for active employees use the selected month’s attendance. The saved salary structure remains unchanged; paid leave does not reduce salary.</p></div><div className="flex flex-wrap items-end gap-2"><label className="text-sm font-medium">Pay period<input type="month" max={new Date().toISOString().slice(0, 7)} value={period} onChange={(event) => setPeriod(event.target.value)} className="mt-1 block rounded-md border border-gray-300 px-3 py-2" /></label><button type="button" disabled={summaryLoading} onClick={() => setSummaryRefresh((current) => current + 1)} className="inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw className="h-4 w-4" />Refresh payroll</button></div></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="px-3 py-3 font-semibold">Employee</th><th className="px-3 py-3 font-semibold">Monthly gross</th><th className="px-3 py-3 font-semibold">Leave taken</th><th className="px-3 py-3 font-semibold">Unpaid leave</th><th className="px-3 py-3 font-semibold">Leave deduction</th><th className="px-3 py-3 font-semibold">Gross payable</th><th className="px-3 py-3 font-semibold">Net pay</th></tr></thead>
          <tbody className="divide-y divide-gray-100">{monthlySummary.map((item) => <tr key={item.employee_id} className="hover:bg-gray-50"><td className="px-3 py-3"><button type="button" onClick={() => { setSelectedEmployee(item.employee_id); setSalaryView('employee'); }} className="text-left font-medium text-gray-900 hover:text-orange-700">{item.employee_name || 'Unnamed employee'}<span className="mt-0.5 block text-xs font-normal text-gray-500">{item.employee_code}</span></button>{!item.has_salary && <span className="mt-1 block text-xs text-amber-700">No salary assignment</span>}</td><td className="whitespace-nowrap px-3 py-3">{currency.format(Number(item.monthly_gross || 0))}</td><td className="px-3 py-3">{Number(item.leave_days_taken || 0)}</td><td className="px-3 py-3">{Number(item.unpaid_leave_days || 0)}</td><td className="whitespace-nowrap px-3 py-3">{currency.format(Number(item.leave_deduction || 0))}</td><td className="whitespace-nowrap px-3 py-3">{currency.format(Number(item.gross_pay || 0))}</td><td className="whitespace-nowrap px-3 py-3 font-semibold">{currency.format(Number(item.net_pay || 0))}</td></tr>)}</tbody>
        </table>{summaryLoading && <p className="py-4 text-sm text-gray-500">Loading monthly salary summary…</p>}{!summaryLoading && monthlySummary.length === 0 && <p className="py-4 text-sm text-gray-500">No active employees found for this period.</p>}</div>
      </section>}

      {canViewAny && salaryView === 'employee' && <label className="block max-w-xl text-sm"><span className="mb-1 block font-medium">Employee</span><select value={selectedEmployee} onChange={(event) => setSelectedEmployee(event.target.value)} className="w-full rounded-md border border-gray-300 bg-white px-3 py-2.5">{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name} · {employee.employee_code}</option>)}</select></label>}

      {canAccessSalary && selectedEmployee && (!canViewAny || salaryView === 'employee') && <>
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-orange-600" /><h3 className="text-lg font-semibold">Current salary structure</h3></div>
          {salary ? <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">{[['Annual CTC', salary.ctc], ['Monthly gross', salary.gross_salary], ['Estimated monthly net', salary.net_salary]].map(([label, amount]) => <div key={label} className="rounded-md bg-gray-50 p-3"><p className="text-xs uppercase text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold">{currency.format(amount)}</p></div>)}</div>
            <div className="mt-5 grid gap-5 md:grid-cols-2">{[['Monthly earnings', salary.earnings || []], ['Monthly deductions', salary.deductions || []]].map(([title, components]) => <div key={title}><h4 className="mb-2 text-sm font-semibold">{title}</h4>{components.map((item, index) => <div key={`${item.code}-${index}`} className="flex justify-between border-b border-gray-100 py-2 text-sm"><span>{item.name || item.code.replaceAll('_', ' ')}</span><span>{item.code === 'LWF' ? '0.2% of GROSS' : item.percentage ? `${item.percentage}% of ${item.calculation_base}` : currency.format(item.amount)}</span></div>)}</div>)}</div>
          </> : <p className="mt-4 text-sm text-gray-600">{loading ? 'Loading salary details…' : 'No salary assignment exists for this employee.'}</p>}
        </section>

        {canManage && <form onSubmit={saveAssignment} className="space-y-5 rounded-lg border border-gray-200 bg-white p-5">
          <div><h3 className="text-lg font-semibold">{salary ? 'Create salary revision' : 'Assign salary'}</h3><p className="mt-1 text-sm text-gray-600">Set monthly components; gross and estimated net are calculated from the values below.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {templates.length > 0 && <label className="block text-sm font-medium">Apply template<select value={form.template_id} onChange={(event) => applyTemplate(event.target.value)} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2"><option value="">Choose template</option>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            <label className="block text-sm font-medium">Effective date<input required type="date" value={form.effective_date} onChange={(event) => setForm({ ...form, effective_date: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label>
            <label className="block text-sm font-medium">Annual CTC (INR)<input required type="number" min="0" step="0.01" value={form.ctc} onChange={(event) => setForm({ ...form, ctc: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label>
            <label className="block text-sm font-medium">Change type<select value={salary && form.change_type === 'initial' ? 'revision' : form.change_type} onChange={(event) => setForm({ ...form, change_type: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2">{!salary && <option value="initial">Initial</option>}<option value="revision">Revision</option><option value="increment">Increment</option><option value="promotion">Promotion</option></select></label>
          </div>
          <ComponentEditor title="Earnings" type="earning" codes={earningCodes} components={form.earnings} onChange={(earnings) => setForm({ ...form, earnings })} />
          <ComponentEditor title="Deductions" type="deduction" codes={deductionCodes} components={form.deductions} onChange={(deductions) => setForm({ ...form, deductions })} />
          <label className="block text-sm font-medium">Change reason<textarea value={form.change_reason} onChange={(event) => setForm({ ...form, change_reason: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" rows="2" /></label>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4"><div className="text-sm"><span className="mr-4">Monthly gross: <strong>{currency.format(calculatedGross)}</strong></span><span>Estimated net: <strong>{currency.format(calculatedGross - calculatedDeductions)}</strong></span></div><button type="submit" className="inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"><Save className="h-4 w-4" />Save salary structure</button></div>
        </form>}

        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-end justify-between gap-4"><div><h3 className="text-lg font-semibold">Monthly payroll</h3><p className="mt-1 text-sm text-gray-600">Each employee and month can have one generated payslip.</p></div>{canCalculatePayroll && <div className="flex flex-wrap items-end gap-2">{!canViewAny && <label className="text-sm font-medium">Pay period<input type="month" max={new Date().toISOString().slice(0, 7)} value={period} onChange={(event) => setPeriod(event.target.value)} className="mt-1 block rounded-md border border-gray-300 px-3 py-2" /></label>}<button type="button" disabled={!salary || !period} onClick={generatePayslip} className="inline-flex items-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><FileText className="h-4 w-4" />Generate payslip</button></div>}</div>
          <div className="mt-4 divide-y divide-gray-100">{payslips.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-medium">{item.period} <span className="ml-2 text-xs font-normal text-gray-500">{item.payable_days}/{item.eligible_days || item.period_days} payable days</span></p><p className="mt-1 text-sm text-gray-600">Gross {currency.format(item.gross_pay)} · Deductions {currency.format(item.total_deductions)} · Net <strong className="text-gray-900">{currency.format(item.net_pay)}</strong></p></div><button type="button" onClick={() => printPayslip(item)} className="inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"><Download className="h-4 w-4" />Print / Save PDF</button></div>)}{payslips.length === 0 && <p className="py-4 text-sm text-gray-500">No payslips have been generated.</p>}</div>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-5"><h3 className="flex items-center gap-2 text-lg font-semibold"><History className="h-5 w-5 text-orange-600" />Salary history</h3><div className="mt-3 divide-y divide-gray-100">{history.map((item) => <div key={item.id} className="grid gap-1 py-3 text-sm sm:grid-cols-4"><span>{item.effective_date} · {item.change_type}</span><span>CTC {currency.format(item.ctc)}</span><span>Gross {currency.format(item.gross_salary)}</span><span>Net {currency.format(item.net_salary)}</span></div>)}{history.length === 0 && <p className="py-3 text-sm text-gray-500">No salary history.</p>}</div></section>

        {canCreateTemplate && <form onSubmit={saveTemplate} className="space-y-5 rounded-lg border border-gray-200 bg-white p-5"><div><h3 className="text-lg font-semibold">Salary templates</h3><p className="mt-1 text-sm text-gray-600">Save reusable component structures with amounts or configured rates.</p></div><div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Template name<input required value={template.name} onChange={(event) => setTemplate({ ...template, name: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label><label className="block text-sm font-medium">Description<input value={template.description} onChange={(event) => setTemplate({ ...template, description: event.target.value })} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label></div><ComponentEditor title="Template earnings" type="earning" codes={earningCodes} components={template.earnings} onChange={(earnings) => setTemplate({ ...template, earnings })} /><ComponentEditor title="Template deductions" type="deduction" codes={deductionCodes} components={template.deductions} onChange={(deductions) => setTemplate({ ...template, deductions })} /><button type="submit" className="inline-flex items-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white"><Save className="h-4 w-4" />Save template</button><div className="space-y-2">{templates.map((item) => <p key={item.id} className="rounded-md border border-gray-200 px-3 py-2 text-sm">{item.name} · {item.earnings?.length || 0} earnings · {item.deductions?.length || 0} deductions</p>)}</div></form>}
      </>}
    </section>
  );
};

export default SalaryManagement;
