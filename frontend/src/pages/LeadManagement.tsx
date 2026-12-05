import React, { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import {
  Users, AlertTriangle, XCircle, Search, Plus, Trash2,
  RefreshCw, Globe, ChevronLeft, ChevronRight, Filter,
  X, Loader2, Mail, Phone, MapPin,
  TrendingDown, BarChart3, Zap, ChevronDown, Eye, Upload, HelpCircle
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { leadsService } from '../services/leads.service';
import type { Lead } from '../services/leads.service';
import { Lead360Drawer } from '../components/Lead360Drawer';
import { ImportLeadsModal } from '../components/ImportLeadsModal';
import { BounceGuideModal } from '../components/BounceGuideModal';

// ─── Types ────────────────────────────────────────────────────────────────────
interface ManagementStats {
  totalLeads: number;
  bouncedLeads: number;
  failedLeads: number;
  noWebsiteLeads: number;
}

interface MessageSendInfo {
  id: number;
  status: string;
  channel: string;
  failureReason: string | null;
  bouncedAt: string | null;
  failedAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

interface LeadWithMessages extends Lead {
  messageSends?: MessageSendInfo[];
}

interface ApiResponse {
  message: string;
  stats: ManagementStats;
  data: LeadWithMessages[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

type Tab = 'all' | 'bounced' | 'failed' | 'nowebsite';

const SALES_STAGES = ['New', 'Contacted', 'Follow-up', 'Qualified', 'Negotiation', 'Client Won', 'Client Lost', 'Do Not Contact'];

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt = (n: number) => n.toLocaleString('en-IN');
const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';



// ─── Add Lead Modal ────────────────────────────────────────────────────────────
interface AddLeadModalProps { open: boolean; onClose: () => void; onCreated: () => void; }

const AddLeadModal: React.FC<AddLeadModalProps> = ({ open, onClose, onCreated }) => {
  const [form, setForm] = useState({ name: '', email: '', phone: '', city: '', state: '', salesStage: 'New', source: 'MANUAL' });
  const [loading, setLoading] = useState(false);

  const handle = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Lead name required'); return; }
    setLoading(true);
    try {
      await leadsService.createLead(form);
      toast.success('Lead added successfully!');
      setForm({ name: '', email: '', phone: '', city: '', state: '', salesStage: 'New', source: 'MANUAL' });
      onCreated();
      onClose();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to create lead';
      toast.error(msg);
    }
    finally { setLoading(false); }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden animate-[fadeIn_0.2s_ease]">
        <div className="bg-gradient-to-r from-blue-600 to-blue-700 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <Plus className="h-4 w-4 text-white" />
            </div>
            <h2 className="text-white font-semibold text-lg">Add New Lead</h2>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Name *</label>
            <input name="name" value={form.name} onChange={handle} placeholder="Company / Person Name"
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Email</label>
              <input name="email" value={form.email} onChange={handle} placeholder="email@domain.com" type="email"
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Phone</label>
              <input name="phone" value={form.phone} onChange={handle} placeholder="+91 XXXXX XXXXX"
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">City</label>
              <input name="city" value={form.city} onChange={handle} placeholder="Mumbai"
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">State</label>
              <input name="state" value={form.state} onChange={handle} placeholder="Maharashtra"
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Sales Stage</label>
              <select name="salesStage" value={form.salesStage} onChange={handle}
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all">
                {SALES_STAGES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Source</label>
              <select name="source" value={form.source} onChange={handle}
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all">
                <option value="MANUAL">Manual</option>
                <option value="IMPORT">Import</option>
                <option value="WEBSITE">Website</option>
                <option value="REFERRAL">Referral</option>
              </select>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold hover:bg-slate-50 transition-all">
              Cancel
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 text-white text-sm font-semibold hover:from-blue-700 hover:to-blue-800 transition-all disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-blue-200">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {loading ? 'Adding...' : 'Add Lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ─── Reason Badge with Tooltip ─────────────────────────────────────────────────
const ReasonBadge: React.FC<{ reason?: string | null; type: 'bounce' | 'fail'; date?: string | null }> = ({ reason, type, date }) => {
  const [show, setShow] = useState(false);
  const color = type === 'bounce'
    ? 'bg-amber-50 text-amber-700 border-amber-200'
    : 'bg-red-50 text-red-700 border-red-200';
  const label = reason
    ? reason
    : (type === 'bounce' ? 'Email Bounced' : 'Send Failed');

  return (
    <div className="relative" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      <div className={`inline-flex items-start gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-xl border ${color} cursor-help select-none whitespace-normal text-left break-words`}>
        {type === 'bounce' ? <AlertTriangle className="h-3 w-3 mt-0.5 flex-shrink-0" /> : <XCircle className="h-3 w-3 mt-0.5 flex-shrink-0" />}
        <span>{label}</span>
      </div>
      {date && <p className="text-xs text-slate-400 mt-0.5">{fmtDate(date)}</p>}
      {show && reason && (
        <div className="absolute z-50 bottom-full left-0 mb-2 w-72 bg-gray-900 text-white text-xs rounded-xl p-3 shadow-2xl leading-relaxed pointer-events-none">
          <p className="font-semibold mb-1 text-amber-300">{type === 'bounce' ? '⚡ Bounce Reason' : '❌ Failure Reason'}</p>
          <p className="text-gray-200">{reason}</p>
          <div className="absolute top-full left-4 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-900" />
        </div>
      )}
    </div>
  );
};

// ─── Main Page ─────────────────────────────────────────────────────────────────
export const LeadManagement: React.FC = () => {
  const [stats, setStats] = useState<ManagementStats>({ totalLeads: 0, bouncedLeads: 0, failedLeads: 0, noWebsiteLeads: 0 });
  const [leads, setLeads] = useState<LeadWithMessages[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 });
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [salesStageFilter, setSalesStageFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('All');
  const [bounceReasonFilter, setBounceReasonFilter] = useState('All');
  const [loading, setLoading] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [scrapingId, setScrapingId] = useState<number | null>(null);
  const [scrapingMode, setScrapingMode] = useState<'email' | 'phone' | 'both' | null>(null);
  const [bulkScraping, setBulkScraping] = useState(false);
  const [isFindingWebsites, setIsFindingWebsites] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [states, setStates] = useState<string[]>([]);
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pageSize, setPageSize] = useState(50);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    leadsService.getFilterOptions().then(opts => setStates(opts.states || [])).catch(() => { });
  }, []);

  const getErrMsg = (err: unknown, fallback: string): string => {
    if (err && typeof err === 'object') {
      const e = err as any;
      return e?.response?.data?.message || e?.message || fallback;
    }
    return fallback;
  };

  const fetchData = useCallback(async (pg = 1, resetSel = false) => {
    setLoading(true);
    if (resetSel) setSelected(new Set());
    try {
      const res = await apiClient.get<ApiResponse>('/leads/management/stats', {
        params: {
          tab, page: pg, limit: pageSize,
          search: search || undefined,
          salesStage: salesStageFilter !== 'All' ? salesStageFilter : undefined,
          state: stateFilter !== 'All' ? stateFilter : undefined,
          bounceReason: bounceReasonFilter !== 'All' ? bounceReasonFilter : undefined,
        }
      });
      setStats(res.data.stats);
      setLeads(res.data.data);
      setPagination(res.data.pagination);
    } catch (err) { toast.error(getErrMsg(err, 'Failed to load leads')); }
    finally { setLoading(false); }
  }, [tab, search, salesStageFilter, stateFilter, bounceReasonFilter, pageSize]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => { fetchData(1, true); }, 500);
    return () => clearTimeout(searchTimer.current);
  }, [search, salesStageFilter, stateFilter, bounceReasonFilter, tab, pageSize]);

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this lead? This cannot be undone.')) return;
    setDeletingId(id);
    try {
      await leadsService.deleteLead(id);
      toast.success('Lead deleted');
      fetchData(pagination.page, true);
    } catch (err) { toast.error(getErrMsg(err, 'Failed to delete lead')); }
    finally { setDeletingId(null); }
  };

  const handleBulkDelete = async () => {
    if (!selected.size || !window.confirm(`Delete ${selected.size} leads?`)) return;
    let success = 0;
    let lastErr = '';
    for (const id of Array.from(selected)) {
      try { await leadsService.deleteLead(id); success++; }
      catch (err) { lastErr = getErrMsg(err, 'Delete failed'); }
    }
    if (success > 0) toast.success(`Deleted ${success} leads`);
    if (lastErr) toast.error(`Some deletions failed: ${lastErr}`);
    fetchData(1, true);
  };

  const handleScrape = async (id: number, mode: 'email' | 'phone' | 'both' = 'both') => {
    setScrapingId(id);
    setScrapingMode(mode);
    try {
      const res = await leadsService.scrapeLead(id, mode);
      if (res.emailFound || res.phoneFound) {
        const found = [
          res.emailFound && `📧 ${res.emailFound}`,
          res.phoneFound && `📞 ${res.phoneFound}`,
        ].filter(Boolean).join('  ');
        toast.success(`✅ New info found! ${found}`);
      } else {
        // Show what was skipped
        const skipped = [
          res.skippedEmails?.length && `${res.skippedEmails.length} email(s) already saved`,
          res.skippedPhones?.length && `${res.skippedPhones.length} phone(s) already saved`,
        ].filter(Boolean).join(', ');
        toast(skipped ? `Nothing new — ${skipped}.` : res.message || 'No contact info found.', {
          icon: 'ℹ️',
          style: { background: '#f8fafc', color: '#475569', border: '1px solid #e2e8f0' },
        });
      }
      fetchData(pagination.page);
    } catch (err) { toast.error(getErrMsg(err, 'Scraping failed')); }
    finally { setScrapingId(null); setScrapingMode(null); }
  };

  const handleBulkRescrape = async () => {
    setBulkScraping(true);
    try {
      const ids = selected.size > 0 ? Array.from(selected) : undefined;
      const type = tab === 'failed' ? 'failed' : 'bounced';
      const res = await leadsService.rescrapeBouncedLeads(ids, type);
      toast.success(`Re-scraped! Found ${res.data.newEmailsFoundCount} new emails from ${res.data.rescrapedCount} leads`);
      fetchData(1, true);
    } catch (err) { toast.error(getErrMsg(err, 'Bulk re-scrape failed')); }
    finally { setBulkScraping(false); }
  };

  const handleBulkFindWebsites = async () => {
    const ids = selected.size > 0 ? Array.from(selected) : leads.map(l => l.id);
    if (ids.length === 0) {
      toast.error('No leads available on this page to search.');
      return;
    }
    if (!window.confirm(`Are you sure you want to search websites for ${ids.length} leads?`)) return;
    setIsFindingWebsites(true);
    try {
      const res = await leadsService.bulkFindWebsites(ids);
      toast.success(res.message);
      fetchData();
    } catch (err) { toast.error(getErrMsg(err, 'Bulk find websites failed')); }
    finally { setIsFindingWebsites(false); }
  };

  const allChecked = leads.length > 0 && leads.every(l => selected.has(l.id));
  const toggleAll = () => allChecked ? setSelected(new Set()) : setSelected(new Set(leads.map(l => l.id)));
  const toggleOne = (id: number) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const TAB_CONFIG = [
    { key: 'all' as Tab, label: 'All Leads', count: stats.totalLeads, icon: <Users className="h-4 w-4" />, activeClass: 'text-blue-700 border-blue-600 bg-blue-50/70', badgeClass: 'bg-blue-100 text-blue-700' },
    { key: 'bounced' as Tab, label: 'Bounced', count: stats.bouncedLeads, icon: <AlertTriangle className="h-4 w-4" />, activeClass: 'text-amber-700 border-amber-500 bg-amber-50/70', badgeClass: 'bg-amber-100 text-amber-700' },
    { key: 'failed' as Tab, label: 'Failed', count: stats.failedLeads, icon: <XCircle className="h-4 w-4" />, activeClass: 'text-red-700 border-red-500 bg-red-50/70', badgeClass: 'bg-red-100 text-red-700' },
    { key: 'nowebsite' as Tab, label: 'No Website', count: stats.noWebsiteLeads, icon: <Globe className="h-4 w-4" />, activeClass: 'text-indigo-700 border-indigo-500 bg-indigo-50/70', badgeClass: 'bg-indigo-100 text-indigo-700' },
  ];

  const pct = (n: number) => stats.totalLeads > 0 ? ((n / stats.totalLeads) * 100).toFixed(1) : '0';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/20 to-slate-100 p-4 lg:p-6">
      <AddLeadModal open={addModalOpen} onClose={() => setAddModalOpen(false)} onCreated={() => fetchData(1, true)} />

      {/* Lead360 Drawer */}
      <Lead360Drawer
        isOpen={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDrawerLead(null); }}
        lead={drawerLead}
        onEdit={() => { }}
        onLeadUpdated={(updated) => {
          setLeads(prev => prev.map(l => l.id === updated.id ? { ...l, ...updated } as LeadWithMessages : l));
          setDrawerLead(updated);
        }}
      />

      {/* Import Modal */}
      <ImportLeadsModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onSuccess={() => fetchData(1, true)}
      />

      {/* Bounce Guide Modal */}
      <BounceGuideModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
      />

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-lg shadow-blue-200">
              <BarChart3 className="h-5 w-5 text-white" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">Lead Management</h1>
          </div>
          <p className="text-sm text-slate-500 ml-12">Manage all leads — add, edit, track bounced & failed</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 text-slate-600 px-5 py-2.5 rounded-xl text-sm font-semibold shadow-sm transition-all hover:-translate-y-0.5 active:translate-y-0">
            <Upload className="h-4 w-4 text-emerald-500" />
            Import Leads
          </button>
          <button onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-2 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white px-5 py-2.5 rounded-xl text-sm font-semibold shadow-lg shadow-blue-200 transition-all hover:-translate-y-0.5 active:translate-y-0">
            <Plus className="h-4 w-4" />
            Add Lead
          </button>
        </div>
      </div>

      {/* ── Stats Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {/* Total Leads */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 hover:shadow-md transition-all group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full -translate-y-16 translate-x-16 opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="flex items-start justify-between relative">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Leads</p>
              <p className="text-4xl font-extrabold text-slate-800 mt-1 leading-none">{fmt(stats.totalLeads)}</p>
              <p className="text-xs text-slate-400 mt-2">All leads in database</p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center shadow-inner">
              <Users className="h-6 w-6 text-blue-600" />
            </div>
          </div>
          <div className="mt-4 h-1.5 bg-blue-50 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-blue-400 to-blue-600 rounded-full w-full" />
          </div>
        </div>

        {/* Bounced */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 hover:shadow-md transition-all group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-50 rounded-full -translate-y-16 translate-x-16 opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="flex items-start justify-between relative">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Bounced Leads</p>
              <p className="text-4xl font-extrabold text-slate-800 mt-1 leading-none">{fmt(stats.bouncedLeads)}</p>
              <p className="text-xs text-slate-400 mt-2">{pct(stats.bouncedLeads)}% of total</p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-50 to-amber-100 flex items-center justify-center shadow-inner">
              <AlertTriangle className="h-6 w-6 text-amber-500" />
            </div>
          </div>
          <div className="mt-4 h-1.5 bg-amber-50 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-amber-300 to-amber-500 rounded-full transition-all duration-700"
              style={{ width: `${pct(stats.bouncedLeads)}%` }} />
          </div>
          <div className="mt-3 flex items-center justify-between">
            {stats.bouncedLeads > 0 ? (
              <div className="flex items-center gap-1 text-xs text-amber-600 font-medium">
                <TrendingDown className="h-3 w-3" /> Re-scrape to recover
              </div>
            ) : <div />}
            <button onClick={() => setGuideModalOpen(true)}
              className="flex items-center gap-1 text-[10px] uppercase font-bold text-slate-400 hover:text-blue-600 bg-slate-50 hover:bg-blue-50 px-2 py-1 rounded-lg transition-colors border border-slate-100 shadow-sm relative z-10">
              <HelpCircle className="h-3 w-3" /> What do these reasons mean?
            </button>
          </div>
        </div>

        {/* Failed */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 hover:shadow-md transition-all group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-red-50 rounded-full -translate-y-16 translate-x-16 opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="flex items-start justify-between relative">
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Failed Sends</p>
              <p className="text-4xl font-extrabold text-slate-800 mt-1 leading-none">{fmt(stats.failedLeads)}</p>
              <p className="text-xs text-slate-400 mt-2">{pct(stats.failedLeads)}% of total</p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-red-50 to-red-100 flex items-center justify-center shadow-inner">
              <XCircle className="h-6 w-6 text-red-500" />
            </div>
          </div>
          <div className="mt-4 h-1.5 bg-red-50 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-red-300 to-red-500 rounded-full transition-all duration-700"
              style={{ width: `${pct(stats.failedLeads)}%` }} />
          </div>
          {stats.failedLeads > 0 && (
            <div className="mt-2 flex items-center gap-1 text-xs text-red-600 font-medium">
              <XCircle className="h-3 w-3" /> Check reasons below
            </div>
          )}
        </div>
      </div>

      {/* ── Main Table Card ── */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">

        {/* Tab Bar */}
        <div className="flex items-center border-b border-slate-100 overflow-x-auto">
          {TAB_CONFIG.map(t => (
            <button key={t.key} onClick={() => { setTab(t.key); setSelected(new Set()); }}
              className={`flex items-center gap-2 px-5 py-3.5 text-sm font-semibold border-b-2 transition-all whitespace-nowrap flex-shrink-0 ${tab === t.key
                ? `${t.activeClass} border-b-2`
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}>
              {t.icon}
              {t.label}
              <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${tab === t.key ? t.badgeClass : 'bg-slate-100 text-slate-500'}`}>
                {fmt(t.count)}
              </span>
            </button>
          ))}
          <div className="flex-1" />
          <button onClick={() => fetchData(pagination.page)}
            className="mr-3 p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all flex-shrink-0" title="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap gap-3 items-center p-4 border-b border-slate-50 bg-slate-50/50">
          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search name, email, phone, city..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all" />
          </div>

          {/* Sales Stage Filter */}
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <select value={salesStageFilter} onChange={e => setSalesStageFilter(e.target.value)}
              className="pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all appearance-none cursor-pointer">
              <option value="All">All Stages</option>
              {SALES_STAGES.map(s => <option key={s}>{s}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
          </div>

          {/* State Filter */}
          <div className="relative">
            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <select value={stateFilter} onChange={e => setStateFilter(e.target.value)}
              className="pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all appearance-none cursor-pointer">
              <option value="All">All States</option>
              {states.map(s => <option key={s}>{s}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
          </div>

          {/* Bounce Reason Filter (Only for Bounced/Failed tabs) */}
          {(tab === 'bounced' || tab === 'failed') && (
            <div className="relative">
              <AlertTriangle className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <select value={bounceReasonFilter} onChange={e => setBounceReasonFilter(e.target.value)}
                className="pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all appearance-none cursor-pointer">
                <option value="All">All Reasons</option>
                <option value="Unknown Bounce">Unknown Bounce</option>
                <option value="Hard Bounce - Domain Not Found">Hard Bounce - Domain Not Found</option>
                <option value="Hard Bounce - Address Not Found">Hard Bounce - Address Not Found</option>
                <option value="Soft Bounce - Mailbox Full">Soft Bounce - Mailbox Full</option>
                <option value="Blocked - Spam or Policy">Blocked - Spam or Policy</option>
                <option value="Rejected">Rejected</option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            </div>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {/* Bulk Actions when items selected */}
            {selected.size > 0 && (
              <>
                <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg">
                  {selected.size} selected
                </span>
                {(tab === 'bounced' || tab === 'failed') && (
                  <button onClick={handleBulkRescrape} disabled={bulkScraping}
                    className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-100 text-amber-700 hover:bg-amber-200 transition-all disabled:opacity-60">
                    {bulkScraping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                    Re-Scrape Selected
                  </button>
                )}
                {tab === 'nowebsite' && (
                  <button onClick={handleBulkFindWebsites} disabled={isFindingWebsites}
                    className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition-all disabled:opacity-60">
                    {isFindingWebsites ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                    Find Websites
                  </button>
                )}
                <button onClick={handleBulkDelete}
                  className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-red-100 text-red-700 hover:bg-red-200 transition-all">
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected
                </button>
              </>
            )}
            {/* Bulk Rescrape All for bounced/failed tab */}
            {(tab === 'bounced' || tab === 'failed') && selected.size === 0 && (tab === 'bounced' ? stats.bouncedLeads > 0 : stats.failedLeads > 0) && (
              <button onClick={handleBulkRescrape} disabled={bulkScraping}
                className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-white hover:from-amber-600 hover:to-amber-700 transition-all shadow-lg shadow-amber-100 disabled:opacity-60">
                {bulkScraping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                {bulkScraping ? 'Re-Scraping...' : `Re-Scrape All ${tab === 'bounced' ? 'Bounced' : 'Failed'}`}
              </button>
            )}
            
            {/* Bulk Find Websites All for nowebsite tab */}
            {tab === 'nowebsite' && selected.size === 0 && stats.noWebsiteLeads > 0 && (
              <button onClick={handleBulkFindWebsites} disabled={isFindingWebsites}
                className="flex items-center gap-2 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white px-5 py-2 rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition-all active:translate-y-0.5 disabled:opacity-60">
                {isFindingWebsites ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                {isFindingWebsites ? 'Searching...' : 'Find All Websites'}
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[800px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100">
                <th className="w-10 px-4 py-3">
                  <input type="checkbox" checked={allChecked} onChange={toggleAll}
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer" />
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Lead</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Contact</th>


                {tab === 'bounced' && (
                  <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider min-w-[250px]">Bounce Reason</th>
                )}
                {tab === 'failed' && (
                  <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Failure Reason</th>
                )}

                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Added</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider min-w-[200px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-24 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 flex items-center justify-center">
                        <Loader2 className="h-6 w-6 text-blue-500 animate-spin" />
                      </div>
                      <p className="text-sm text-slate-400 font-medium">Loading leads...</p>
                    </div>
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-24 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center">
                        {tab === 'bounced' ? <AlertTriangle className="h-7 w-7 text-amber-400" />
                          : tab === 'failed' ? <XCircle className="h-7 w-7 text-red-400" />
                            : <Users className="h-7 w-7 text-slate-400" />}
                      </div>
                      <p className="text-sm font-semibold text-slate-500">
                        {tab === 'bounced' ? '🎉 No bounced leads!' : tab === 'failed' ? '✅ No failed sends!' : 'No leads found'}
                      </p>
                      <p className="text-xs text-slate-400">
                        {tab === 'bounced' ? 'All emails are delivering properly.' : tab === 'failed' ? 'All messages sent successfully!' : 'Try adjusting your search or filters'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : leads.map(lead => {
                const bouncedMsg = lead.messageSends?.find(m => m.status === 'BOUNCED');
                const failedMsg = lead.messageSends?.find(m => m.status === 'FAILED');
                const isBounced = lead.engagementStatus === 'Bounced' || !!bouncedMsg;

                return (
                  <tr key={lead.id} className={`transition-colors hover:bg-slate-50/70 ${selected.has(lead.id) ? 'bg-blue-50/40' : ''}`}>
                    <td className="px-4 py-3.5">
                      <input type="checkbox" checked={selected.has(lead.id)} onChange={() => toggleOne(lead.id)}
                        className="w-4 h-4 rounded accent-blue-600 cursor-pointer" />
                    </td>

                    {/* Name */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-sm ${isBounced ? 'bg-gradient-to-br from-amber-400 to-amber-600' : 'bg-gradient-to-br from-blue-400 to-blue-600'}`}>
                          {lead.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate max-w-[150px]" title={lead.name}>{lead.name}</p>
                          {lead.registrationNo && (
                            <p className="text-xs text-slate-400 truncate">#{lead.registrationNo}</p>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Contact */}
                    <td className="px-4 py-3.5">
                      <div className="space-y-1 min-w-[140px]">
                        {(lead.email || lead.scrapedEmail) ? (
                          <div className="flex items-center gap-1.5">
                            <Mail className="h-3 w-3 text-slate-400 flex-shrink-0" />
                            <span className={`text-xs truncate max-w-[140px] ${isBounced ? 'text-amber-600 line-through opacity-70' : 'text-slate-600'}`} title={lead.email || lead.scrapedEmail || ''}>
                              {lead.email || lead.scrapedEmail}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Mail className="h-3 w-3 text-slate-300 flex-shrink-0" />
                            <span className="text-xs text-slate-300 italic">No email</span>
                          </div>
                        )}
                        {(lead.phone || lead.scrapedPhone) && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="h-3 w-3 text-slate-400 flex-shrink-0" />
                            <span className="text-xs text-slate-600">{lead.phone || lead.scrapedPhone}</span>
                          </div>
                        )}
                      </div>
                    </td>





                    {/* Bounce Reason */}
                    {tab === 'bounced' && (
                      <td className="px-4 py-3.5">
                        <ReasonBadge reason={bouncedMsg?.failureReason} type="bounce" date={bouncedMsg?.bouncedAt} />
                      </td>
                    )}

                    {/* Failure Reason */}
                    {tab === 'failed' && (
                      <td className="px-4 py-3.5">
                        <ReasonBadge reason={failedMsg?.failureReason} type="fail" date={failedMsg?.failedAt} />
                      </td>
                    )}



                    {/* Date */}
                    <td className="px-4 py-3.5">
                      <span className="text-xs text-slate-400 whitespace-nowrap">{fmtDate(lead.createdAt)}</span>
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button onClick={() => { setDrawerLead(lead); setDrawerOpen(true); }}
                          title="View full lead details"
                          className="p-2 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-all group">
                          <Eye className="h-5 w-5 group-hover:scale-110 transition-transform" />
                        </button>

                        {/* Manual Google Search */}
                        <a
                          href={`https://www.google.com/search?q=${encodeURIComponent(lead.name + (lead.registrationNo ? ` "${lead.registrationNo}"` : ''))}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Search on Google manually"
                          className="p-2 rounded-lg text-slate-400 hover:text-orange-600 hover:bg-orange-50 transition-all group"
                        >
                          <Search className="h-4 w-4 group-hover:scale-110 transition-transform" />
                        </a>

                        {/* Scrape Email */}
                        <button
                          onClick={() => handleScrape(lead.id, 'email')}
                          disabled={scrapingId === lead.id}
                          title="Scrape NEW email (Auto-finds website if missing)"
                          className="p-2 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 transition-all disabled:opacity-50 group">
                          {scrapingId === lead.id && scrapingMode === 'email'
                            ? <Loader2 className="h-4 w-4 animate-spin text-violet-500" />
                            : <Mail className="h-4 w-4 group-hover:scale-110 transition-transform" />}
                        </button>

                        {/* Scrape Phone */}
                        <button
                          onClick={() => handleScrape(lead.id, 'phone')}
                          disabled={scrapingId === lead.id}
                          title="Scrape NEW phone (Auto-finds website if missing)"
                          className="p-2 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-all disabled:opacity-50 group">
                          {scrapingId === lead.id && scrapingMode === 'phone'
                            ? <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                            : <Phone className="h-4 w-4 group-hover:scale-110 transition-transform" />}
                        </button>

                        {/* Scrape Both */}
                        <button
                          onClick={() => handleScrape(lead.id, 'both')}
                          disabled={scrapingId === lead.id}
                          title="Scrape email + phone (Auto-finds website if missing)"
                          className="p-2 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-all disabled:opacity-50 group">
                          {scrapingId === lead.id && scrapingMode === 'both'
                            ? <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                            : <Globe className="h-4 w-4 group-hover:scale-110 transition-transform" />}
                        </button>

                        {/* Delete */}
                        <button onClick={() => handleDelete(lead.id)} disabled={deletingId === lead.id}
                          title="Delete lead"
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-all disabled:opacity-50 group">
                          {deletingId === lead.id
                            ? <Loader2 className="h-5 w-5 animate-spin text-red-500" />
                            : <Trash2 className="h-5 w-5 group-hover:scale-110 transition-transform" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.total > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 border-t border-slate-100 bg-slate-50/50">
            <div className="flex items-center gap-4">
              <p className="text-xs text-slate-500 font-medium">
                {((pagination.page - 1) * pagination.limit) + 1}–{Math.min(pagination.page * pagination.limit, pagination.total)} of {fmt(pagination.total)} leads
              </p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-medium">Per page:</span>
                <select
                  value={pageSize}
                  onChange={e => { setPageSize(Number(e.target.value)); }}
                  className="text-xs font-semibold rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-600 focus:outline-none hover:bg-slate-50 transition-all cursor-pointer"
                >
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="200">200</option>
                  <option value="500">500</option>
                  <option value="1000">1000</option>
                </select>
              </div>
            </div>
            {pagination.totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button disabled={pagination.page <= 1} onClick={() => fetchData(pagination.page - 1)}
                  className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all">
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(pagination.totalPages, 5) }, (_, i) => {
                    let pg: number;
                    if (pagination.totalPages <= 5) pg = i + 1;
                    else if (pagination.page <= 3) pg = i + 1;
                    else if (pagination.page >= pagination.totalPages - 2) pg = pagination.totalPages - 4 + i;
                    else pg = pagination.page - 2 + i;
                    return (
                      <button key={pg} onClick={() => fetchData(pg)}
                        className={`w-7 h-7 text-xs font-semibold rounded-lg transition-all ${pg === pagination.page ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100 border border-slate-200 bg-white'}`}>
                        {pg}
                      </button>
                    );
                  })}
                </div>
                <button disabled={pagination.page >= pagination.totalPages} onClick={() => fetchData(pagination.page + 1)}
                  className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all">
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

    </div>

  );
};

export default LeadManagement;
