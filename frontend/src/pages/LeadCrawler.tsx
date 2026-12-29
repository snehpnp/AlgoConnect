import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Pause,
  Phone,
  Play,
  Plus,
  Radar,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useNotifications } from '../context/NotificationContext';
import {
  leadCrawlerService,
  type CrawledLead,
  type CrawlerActivity,
  type CrawlerKeyword,
  type CrawlerStats,
} from '../services/leadCrawler.service';

const DEFAULT_STATS: CrawlerStats = {
  leadsCount: 0,
  queuedUrls: 0,
  processingUrls: 0,
  visitedUrls: 0,
  keywordsTotal: 0,
  keywordsPending: 0,
  emailsFound: 0,
  phonesFound: 0,
  whatsappFound: 0,
  activeWorkers: 0,
};

const TARGET_PRESETS = [25, 50, 100, 250, 500, 1000, 5000, 10000];

/* const statusBadgeClass = (status: string) => {
  switch (status) {
    case 'running':
      return 'badge-success';
    case 'paused':
      return 'badge-warning';
    case 'completed':
      return 'badge-success';
    case 'error':
    case 'stopped':
      return 'badge-danger';
    default:
      return 'badge-neutral';
  }
}; */

const logColorClass = (level: string) => {
  switch (level) {
    case 'success':
      return 'text-emerald-600';
    case 'warn':
      return 'text-amber-600';
    case 'error':
      return 'text-rose-600';
    case 'ai':
      return 'text-indigo-600';
    case 'search':
      return 'text-blue-600';
    default:
      return 'text-slate-600';
  }
};

export const LeadCrawler: React.FC = () => {
  const { socket } = useNotifications();

  // Engine state
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string>('idle');
  const [seedKeyword, setSeedKeyword] = useState('');
  const [targetLimit, setTargetLimit] = useState(50);
  const [aiProvider, setAiProvider] = useState('auto');
  const [scraperMode, setScraperMode] = useState('hybrid');
  const [concurrency, setConcurrency] = useState(4);
  const [maxSubpages, setMaxSubpages] = useState(5);
  const [freshStart, setFreshStart] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [groqApiKey, setGroqApiKey] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [serperApiKey, setSerperApiKey] = useState('');
  const [ollamaModel, setOllamaModel] = useState('llama3.2');
  const [showKeys, setShowKeys] = useState({ gemini: false, groq: false, serper: false });
  const [envFlags, setEnvFlags] = useState({ groq: false, gemini: false, serper: false });
  const [savedKeyMasks, setSavedKeyMasks] = useState({ gemini: '', groq: '', serper: '' });

  const [stats, setStats] = useState<CrawlerStats>(DEFAULT_STATS);
  const [keywords, setKeywords] = useState<CrawlerKeyword[]>([]);
  const [activity, setActivity] = useState<CrawlerActivity[]>([]);
  const [leads, setLeads] = useState<CrawledLead[]>([]);

  // Filters & Selection
  const [searchQuery, setSearchQuery] = useState('');
  const [addressFilter, setAddressFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [manualKeyword, setManualKeyword] = useState('');
  const [addingKeyword, setAddingKeyword] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [inspectLead, setInspectLead] = useState<CrawledLead | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const fetchState = useCallback(async () => {
    try {
      const data = await leadCrawlerService.getState();
      setStatus(data.status || 'idle');
      if (data.seedKeyword) setSeedKeyword(data.seedKeyword);
      if (data.targetLimit) setTargetLimit(data.targetLimit);
      if (data.aiProvider) setAiProvider(data.aiProvider);
      if (data.scraperMode) setScraperMode(data.scraperMode);
      if (data.concurrency) setConcurrency(data.concurrency);
      setStats(data.stats || DEFAULT_STATS);
      setKeywords(data.keywords || []);
      setActivity(data.activity || []);
      setLeads(data.leads || []);
      setEnvFlags({
        groq: Boolean(data.envHasGroq),
        gemini: Boolean(data.envHasGemini),
        serper: Boolean(data.envHasSerper),
      });
      try {
        const keys = await leadCrawlerService.getApiKeys();
        setSavedKeyMasks({
          gemini: keys.geminiApiKey.masked || '',
          groq: keys.groqApiKey.masked || '',
          serper: keys.serperApiKey.masked || '',
        });
        setGeminiApiKey(keys.geminiApiKey.value || '');
        setGroqApiKey(keys.groqApiKey.value || '');
        setSerperApiKey(keys.serperApiKey.value || '');
      } catch {
        // non-fatal
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Lead Crawler state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  // Real-time Socket.IO listeners
  useEffect(() => {
    if (!socket) return;

    const onStatus = (data: any) => {
      if (data.status) setStatus(data.status);
      if (data.targetLimit) setTargetLimit(data.targetLimit);
      if (data.stats) setStats(data.stats);
      if (Array.isArray(data.keywords)) setKeywords(data.keywords);
    };

    const onActivity = (data: any) => {
      if (data?.entry) {
        setActivity((prev) => [data.entry, ...prev].slice(0, 150));
      }
    };

    const onLead = (data: any) => {
      if (data?.lead) {
        setLeads((prev) => {
          if (prev.some((item) => item.id === data.lead.id)) return prev;
          return [...prev, data.lead];
        });
      }
      if (data?.stats) setStats(data.stats);
      if (Array.isArray(data?.keywords)) setKeywords(data.keywords);
    };

    socket.on('lead_crawler:status', onStatus);
    socket.on('lead_crawler:activity', onActivity);
    socket.on('lead_crawler:lead', onLead);

    return () => {
      socket.off('lead_crawler:status', onStatus);
      socket.off('lead_crawler:activity', onActivity);
      socket.off('lead_crawler:lead', onLead);
    };
  }, [socket]);

  const handleStart = async () => {
    if (!seedKeyword.trim()) {
      toast.error('Please enter a seed keyword');
      return;
    }
    setBusyAction('start');
    try {
      await leadCrawlerService.start({
        seedKeyword: seedKeyword.trim(),
        targetLimit,
        aiProvider,
        scraperMode,
        concurrency,
        maxSubpages,
        freshStart,
        groqApiKey: groqApiKey.trim() || undefined,
        geminiApiKey: geminiApiKey.trim() || undefined,
        serperApiKey: serperApiKey.trim() || undefined,
        ollamaModel: ollamaModel.trim() || undefined,
      });
      if (freshStart) {
        setLeads([]);
        setKeywords([]);
        setActivity([]);
        setSelectedIds(new Set());
      }
      setStatus('running');
      toast.success('Autopilot crawler started!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to start crawler');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePause = async () => {
    setBusyAction('pause');
    try {
      await leadCrawlerService.pause();
      setStatus('paused');
    } catch {
      toast.error('Failed to pause crawler');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResume = async () => {
    setBusyAction('resume');
    try {
      await leadCrawlerService.resume();
      setStatus('running');
    } catch {
      toast.error('Failed to resume crawler');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async () => {
    setBusyAction('stop');
    try {
      await leadCrawlerService.stop();
      setStatus('stopped');
      toast('Crawler stopped', { icon: '⏹️' });
    } catch {
      toast.error('Failed to stop crawler');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = () => {
    setShowResetModal(true);
  };

  const confirmReset = async () => {
    setBusyAction('reset');
    try {
      await leadCrawlerService.reset();
      setLeads([]);
      setKeywords([]);
      setActivity([]);
      setStats(DEFAULT_STATS);
      setSelectedIds(new Set());
      setStatus('idle');
      setShowResetModal(false);
      toast.success('Lead Crawler data reset');
    } catch {
      toast.error('Failed to reset crawler');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddKeyword = async () => {
    const trimmed = manualKeyword.trim();
    if (!trimmed) {
      toast.error('Please enter a keyword to add');
      return;
    }
    setAddingKeyword(true);
    try {
      const result = await leadCrawlerService.addKeywords(trimmed);
      setKeywords(result.keywords || []);
      setManualKeyword('');
      if (result.added.length > 0) {
        if (status === 'idle') {
          setFreshStart(false);
        }
        setStats((prev) => ({
          ...prev,
          keywordsTotal: (result.keywords || []).length,
          keywordsPending: (result.keywords || []).filter((k) => k.status === 'pending').length,
        }));
        toast.success(
          `Added ${result.added.length} manual keyword(s)${result.skipped ? ` (${result.skipped} duplicate skipped)` : ''}`
        );
      } else {
        toast('Keyword(s) already exist in the pipeline', { icon: 'ℹ️' });
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to add keyword');
    } finally {
      setAddingKeyword(false);
    }
  };

  const handleDeleteKeyword = async (id: number) => {
    try {
      await leadCrawlerService.deleteKeyword(id);
      setKeywords((prev) => prev.filter((k) => k.id !== id));
    } catch {
      toast.error('Failed to delete keyword');
    }
  };

  const handleSaveApiKeys = async () => {
    setBusyAction('save-keys');
    try {
      await leadCrawlerService.saveApiKeys({
        geminiApiKey: geminiApiKey.trim(),
        groqApiKey: groqApiKey.trim(),
        serperApiKey: serperApiKey.trim(),
      });
      toast.success('API keys saved to database!');
      await fetchState();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save API keys');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async (format: 'csv' | 'excel') => {
    if (leads.length === 0) {
      toast.error('No leads to export');
      return;
    }
    setBusyAction(`export-${format}`);
    try {
      await leadCrawlerService.downloadExport(format);
      toast.success(`Downloaded ${format.toUpperCase()} export`);
    } catch {
      toast.error(`Failed to export ${format.toUpperCase()}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportToCrm = async () => {
    const ids = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    setBusyAction('import');
    try {
      const result = await leadCrawlerService.importToLeads(ids);
      toast.success(result.message);
      setSelectedIds(new Set());
      await fetchState();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to import leads into CRM');
    } finally {
      setBusyAction(null);
    }
  };

  const countries = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((ld) => {
      if (ld.country) set.add(ld.country);
    });
    return Array.from(set).sort();
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const addr = addressFilter.trim().toLowerCase();
    return leads
      .filter((ld) => {
        if (countryFilter && ld.country !== countryFilter) return false;
        if (addr && !(ld.locationAddress || '').toLowerCase().includes(addr)) return false;
        if (!q) return true;
        return (
          ld.websiteName?.toLowerCase().includes(q) ||
          ld.domain?.toLowerCase().includes(q) ||
          ld.sourceKeyword?.toLowerCase().includes(q) ||
          ld.businessSummary?.toLowerCase().includes(q) ||
          (ld.emails || []).some((e) => e.toLowerCase().includes(q)) ||
          (ld.phones || []).some((p) => p.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => a.id - b.id);
  }, [leads, searchQuery, addressFilter, countryFilter]);

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredLeads.length && filteredLeads.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLeads.map((l) => l.id)));
    }
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const progressPct = targetLimit > 0 ? Math.min(100, Math.round((stats.leadsCount / targetLimit) * 100)) : 0;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title flex items-center gap-2.5">
              <Radar className="h-7 w-7 text-blue-600 shrink-0" />
              <span>Lead Crawler</span>
            </h1>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Autonomous AI keyword expansion, deep multi-page web crawling & direct CRM import.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/lead-crawler/history"
            className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            <Database className="h-4 w-4 text-blue-600" />
            <span>Previous Leads</span>
          </Link>
          <button
            onClick={() => handleExport('excel')}
            disabled={leads.length === 0 || busyAction === 'export-excel'}
            className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            {busyAction === 'export-excel' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>Excel</span>
          </button>
          <button
            onClick={handleImportToCrm}
            disabled={leads.length === 0 || busyAction === 'import'}
            className="btn-primary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            {busyAction === 'import' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{selectedIds.size > 0 ? `Import (${selectedIds.size}) to Leads` : 'Import All to Leads'}</span>
          </button>
        </div>
      </div>

      {/* Control Panel */}
      <div className="card space-y-4">
        {/* Card Header Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Crawler Configuration
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`${envFlags.groq ? 'badge-success' : 'badge-neutral'} !px-2.5 !py-0.5 !text-[10px] whitespace-nowrap`}>
              Groq: {envFlags.groq ? 'Ready' : 'Not Set'}
            </span>
            <span className={`${envFlags.gemini ? 'badge-success' : 'badge-neutral'} !px-2.5 !py-0.5 !text-[10px] whitespace-nowrap`}>
              Gemini: {envFlags.gemini ? 'Ready' : 'Not Set'}
            </span>
            <span className={`${envFlags.serper ? 'badge-success' : 'badge-neutral'} !px-2.5 !py-0.5 !text-[10px] whitespace-nowrap`}>
              Search: {envFlags.serper ? 'Serper' : 'Brave / DDG Free'}
            </span>
          </div>
        </div>

        {/* Row 1: Configuration Inputs (balanced, zero truncation) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
          <div className="sm:col-span-2 lg:col-span-4 min-w-0">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              Seed Keyword
            </label>
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={seedKeyword}
                onChange={(e) => setSeedKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && status !== 'running' && status !== 'paused') {
                    handleStart();
                  }
                }}
                placeholder="e.g. trading, dental clinic, saas..."
                className="input-base !h-[42px] !min-h-[42px] !py-0 pl-10 pr-3"
              />
            </div>
          </div>

          <div className="lg:col-span-2 min-w-0">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              Target Websites
            </label>
            <select
              value={targetLimit}
              onChange={(e) => setTargetLimit(Number(e.target.value))}
              className="input-base !h-[42px] !min-h-[42px] !py-0 !px-3"
            >
              {TARGET_PRESETS.map((n) => (
                <option key={n} value={n}>
                  {n >= 1000 ? `${n / 1000}K` : n} Websites
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 min-w-0">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              AI Engine
            </label>
            <select
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value)}
              className="input-base !h-[42px] !min-h-[42px] !py-0 !px-3"
            >
              <option value="auto">Auto (AI)</option>
              <option value="gemini">Google Gemini</option>
              <option value="groq">Groq (Fast)</option>
              <option value="ollama">Local Ollama</option>
              <option value="heuristic">Heuristic (Free)</option>
            </select>
          </div>

          <div className="lg:col-span-2 min-w-0">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              Crawler Engine
            </label>
            <select
              value={scraperMode}
              onChange={(e) => setScraperMode(e.target.value)}
              className="input-base !h-[42px] !min-h-[42px] !py-0 !px-3"
            >
              <option value="hybrid">Hybrid Mode</option>
              <option value="axios">Fast HTTP</option>
              <option value="browser">Headless Chrome</option>
            </select>
          </div>

          <div className="lg:col-span-2 min-w-0">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              Workers
            </label>
            <select
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="input-base !h-[42px] !min-h-[42px] !py-0 !px-3"
            >
              {[1, 2, 3, 4, 6, 8].map((w) => (
                <option key={w} value={w}>
                  {w} {w === 1 ? 'Worker' : 'Concurrent'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Settings Toggle (Left) + Action Buttons (Right) on one crisp line */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1.5 self-start md:self-auto !min-h-[36px] px-1 whitespace-nowrap"
          >
            {showAdvanced ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
            <span>API Keys & Crawl Depth Settings</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {status === 'paused' ? (
              <button
                onClick={handleResume}
                disabled={busyAction === 'resume'}
                className="btn-primary !h-[40px] !min-h-[40px] !px-5 !py-0 whitespace-nowrap"
              >
                {busyAction === 'resume' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>Resume Autopilot</span>
              </button>
            ) : (
              <button
                onClick={handleStart}
                disabled={busyAction === 'start' || status === 'running'}
                className="btn-primary !h-[40px] !min-h-[40px] !px-5 !py-0 whitespace-nowrap"
              >
                {busyAction === 'start' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>Start Autopilot</span>
              </button>
            )}

            <button
              onClick={handlePause}
              disabled={status !== 'running' || busyAction === 'pause'}
              className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
            >
              <Pause className="h-4 w-4" />
              <span>Pause</span>
            </button>

            <button
              onClick={handleStop}
              disabled={(status !== 'running' && status !== 'paused') || busyAction === 'stop'}
              className="btn-danger !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
            >
              <Square className="h-4 w-4" />
              <span>Stop</span>
            </button>

            <button
              onClick={handleReset}
              disabled={busyAction === 'reset'}
              className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
            >
              {busyAction === 'reset' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Expandable Settings Box (all 5 inputs aligned on the exact same baseline) */}
        {showAdvanced && (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 items-end">
              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Gemini API Key
                </label>
                <div className="relative">
                  <input
                    type={showKeys.gemini ? 'text' : 'password'}
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    autoComplete="off"
                    data-lpignore="true"
                    name="crawler_gemini_key"
                    placeholder={savedKeyMasks.gemini ? `Saved: ${savedKeyMasks.gemini}` : 'Enter Gemini API key'}
                    className="input-base !h-[40px] !min-h-[40px] !py-0 !pl-3 !pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeys((prev) => ({ ...prev, gemini: !prev.gemini }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 !min-h-0 p-1"
                    title={showKeys.gemini ? 'Hide key' : 'Show key'}
                  >
                    {showKeys.gemini ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Groq API Key
                </label>
                <div className="relative">
                  <input
                    type={showKeys.groq ? 'text' : 'password'}
                    value={groqApiKey}
                    onChange={(e) => setGroqApiKey(e.target.value)}
                    autoComplete="off"
                    data-lpignore="true"
                    name="crawler_groq_key"
                    placeholder={savedKeyMasks.groq ? `Saved: ${savedKeyMasks.groq}` : 'Enter Groq API key'}
                    className="input-base !h-[40px] !min-h-[40px] !py-0 !pl-3 !pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeys((prev) => ({ ...prev, groq: !prev.groq }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 !min-h-0 p-1"
                    title={showKeys.groq ? 'Hide key' : 'Show key'}
                  >
                    {showKeys.groq ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Serper API Key
                </label>
                <div className="relative">
                  <input
                    type={showKeys.serper ? 'text' : 'password'}
                    value={serperApiKey}
                    onChange={(e) => setSerperApiKey(e.target.value)}
                    autoComplete="off"
                    data-lpignore="true"
                    name="crawler_serper_key"
                    placeholder={savedKeyMasks.serper ? `Saved: ${savedKeyMasks.serper}` : 'Enter Serper API key'}
                    className="input-base !h-[40px] !min-h-[40px] !py-0 !pl-3 !pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeys((prev) => ({ ...prev, serper: !prev.serper }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 !min-h-0 p-1"
                    title={showKeys.serper ? 'Hide key' : 'Show key'}
                  >
                    {showKeys.serper ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Internal Pages / Site
                </label>
                <select
                  value={maxSubpages}
                  onChange={(e) => setMaxSubpages(Number(e.target.value))}
                  className="input-base !h-[40px] !min-h-[40px] !py-0 !px-3"
                >
                  {[0, 2, 5, 8, 12].map((p) => (
                    <option key={p} value={p}>
                      {p === 0 ? 'Homepage only' : `Up to ${p} subpages`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                  Local Ollama Model
                </label>
                <input
                  type="text"
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  placeholder="llama3.2"
                  className="input-base !h-[40px] !min-h-[40px] !py-0 !px-3"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-slate-200/70">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveApiKeys}
                  disabled={busyAction === 'save-keys'}
                  className="btn-primary !h-[36px] !min-h-[36px] !px-4 !py-0 text-xs whitespace-nowrap"
                >
                  {busyAction === 'save-keys' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Database className="h-3.5 w-3.5" />
                  )}
                  <span>Save Keys to DB</span>
                </button>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={freshStart}
                  onChange={(e) => setFreshStart(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Start as a fresh crawl job</span>
              </label>
              </div>
              <span className="text-[11px] text-slate-500">
                API keys are saved in the database (`SystemSetting`) and reused automatically.
              </span>
            </div>
          </div>
        )}

        {/* Progress Bar */}
        {(stats.leadsCount > 0 || status === 'running' || status === 'paused') && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span className="tabular-nums">
                Progress: {stats.leadsCount} / {targetLimit} websites ({progressPct}%)
              </span>
              <span className="tabular-nums">Active Workers: {stats.activeWorkers}</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {[
          { label: 'Leads Found', value: `${stats.leadsCount} / ${targetLimit}`, icon: Globe, color: 'text-blue-600 bg-blue-50' },
          { label: 'Queued URLs', value: stats.queuedUrls, icon: Radar, color: 'text-indigo-600 bg-indigo-50' },
          { label: 'Visited', value: stats.visitedUrls, icon: CheckCircle2, color: 'text-slate-600 bg-slate-100' },
          { label: 'Emails', value: stats.emailsFound, icon: Mail, color: 'text-emerald-600 bg-emerald-50' },
          { label: 'Phones', value: stats.phonesFound, icon: Phone, color: 'text-amber-600 bg-amber-50' },
          { label: 'WhatsApp', value: stats.whatsappFound, icon: MessageCircle, color: 'text-green-600 bg-green-50' },
        ].map((stat) => (
          <div key={stat.label} className="card !p-4 flex items-center gap-3 min-w-0">
            <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${stat.color}`}>
              <stat.icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-lg font-bold text-slate-900 tabular-nums truncate leading-tight">
                {stat.value}
              </div>
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider truncate mt-0.5">
                {stat.label}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Keywords + Live Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="card lg:col-span-6 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2 min-w-0">
              <Sparkles className="h-4 w-4 text-indigo-600 shrink-0" />
              <span className="truncate">Autonomous Keyword Pipeline</span>
            </h2>
            <div className="flex items-center gap-2 shrink-0">
              <span className="badge-neutral !px-2.5 !py-0.5 !text-[10px] tabular-nums">
                {keywords.length} total
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {stats.keywordsPending} pending
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={manualKeyword}
              onChange={(e) => setManualKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddKeyword();
                }
              }}
              placeholder="Add keyword manually (comma-separated allowed)..."
              className="input-base !h-[38px] !min-h-[38px] !py-0 !px-3 flex-1 min-w-0 text-xs"
            />
            <button
              type="button"
              onClick={handleAddKeyword}
              disabled={addingKeyword || !manualKeyword.trim()}
              className="btn-primary !h-[38px] !min-h-[38px] !px-3.5 !py-0 text-xs whitespace-nowrap shrink-0"
            >
              {addingKeyword ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>Add</span>
            </button>
          </div>
          <div className="flex flex-wrap content-start gap-2 h-44 overflow-y-auto custom-scrollbar pr-1">
            {keywords.length === 0 ? (
              <p className="text-xs text-slate-400">
                Keywords generated by AI or added manually will appear here.
              </p>
            ) : (
              keywords.map((kw) => (
                <span
                  key={kw.id}
                  title={
                    kw.origin === 'manual'
                      ? 'Manual keyword (prioritized)'
                      : kw.origin === 'seed'
                      ? 'Seed keyword'
                      : `Auto ${kw.origin}`
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
                    kw.status === 'done'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : kw.status === 'searching'
                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                      : kw.origin === 'manual'
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {kw.origin === 'manual' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0" />
                  )}
                  <span>{kw.keyword}</span>
                  {kw.urlsFound > 0 && <span className="text-[10px] opacity-70 tabular-nums">({kw.urlsFound})</span>}
                  <button
                    type="button"
                    onClick={() => handleDeleteKeyword(kw.id)}
                    className="hover:text-rose-600 !min-h-0 p-0.5"
                    title="Delete keyword"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>

        <div className="card lg:col-span-6 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2 min-w-0">
              <Activity className="h-4 w-4 text-blue-600 shrink-0" />
              <span className="truncate">Live Activity Stream</span>
            </h2>
            <span className={`${socket?.connected ? 'badge-success' : 'badge-neutral'} !px-2.5 !py-0.5 !text-[10px] shrink-0 whitespace-nowrap`}>
              {socket?.connected && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse mr-1.5" />
              )}
              {socket?.connected ? 'Live Connected' : 'Connecting...'}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 flex-1 min-h-[11rem] max-h-60 overflow-y-auto custom-scrollbar space-y-1.5 font-mono text-[11px]">
            {activity.length === 0 ? (
              <p className="text-xs text-slate-400 font-sans">No crawler activity yet.</p>
            ) : (
              activity.map((entry, idx) => (
                <div key={`${entry.ts}-${idx}`} className="flex items-start gap-2.5 leading-relaxed">
                  <span className="text-slate-400 shrink-0 tabular-nums">{entry.ts}</span>
                  <span className={`${logColorClass(entry.level)} break-words min-w-0`}>{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Leads Table */}
      <div className="card space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-800 shrink-0">
            Extracted Leads <span className="text-slate-400 font-semibold tabular-nums">({filteredLeads.length})</span>
          </h2>
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, domain, email, phone..."
                className="input-base !h-[38px] !min-h-[38px] !py-0 pl-9 pr-3 sm:w-64"
              />
            </div>
            <div className="relative">
              <MapPin className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={addressFilter}
                onChange={(e) => setAddressFilter(e.target.value)}
                placeholder="Filter by address..."
                className="input-base !h-[38px] !min-h-[38px] !py-0 pl-9 pr-3 sm:w-44"
              />
            </div>
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="input-base !h-[38px] !min-h-[38px] !py-0 !px-3 sm:w-40"
            >
              <option value="">All Countries</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {(searchQuery || addressFilter || countryFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setAddressFilter('');
                  setCountryFilter('');
                }}
                className="btn-secondary !h-[38px] !min-h-[38px] !px-3 !py-0 text-xs whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <div className="table-scroll">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-2 w-8">
                  <input
                    type="checkbox"
                    checked={filteredLeads.length > 0 && selectedIds.size === filteredLeads.length}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="py-3 px-2 w-10">#</th>
                <th className="py-3 px-3">Website / Business</th>
                <th className="py-3 px-3">Source Keyword</th>
                <th className="py-3 px-3">Emails</th>
                <th className="py-3 px-3">Phone Numbers</th>
                <th className="py-3 px-3">WhatsApp</th>
                <th className="py-3 px-3">Social Profiles</th>
                <th className="py-3 px-3">Location / Address</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400 text-sm">
                    No extracted leads match your filters yet.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((ld, idx) => {
                  const socials = [
                    { code: 'IG', list: ld.instagram, title: 'Instagram' },
                    { code: 'IN', list: ld.linkedin, title: 'LinkedIn' },
                    { code: 'FB', list: ld.facebook, title: 'Facebook' },
                    { code: 'YT', list: ld.youtube, title: 'YouTube' },
                    { code: 'X', list: ld.twitterX, title: 'X / Twitter' },
                    { code: 'TG', list: ld.telegram, title: 'Telegram' },
                  ].filter((s) => Array.isArray(s.list) && s.list.length > 0);

                  return (
                    <tr key={ld.id} className="hover:bg-blue-50/40 transition-colors align-middle">
                      <td className="py-3 px-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(ld.id)}
                          onChange={() => toggleSelectOne(ld.id)}
                        />
                      </td>
                      <td className="py-3 px-2 text-xs font-semibold text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-800 max-w-[200px] truncate">{ld.websiteName}</div>
                        <a
                          href={ld.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 !min-h-0"
                        >
                          {ld.domain}
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        <div className="max-w-[150px] truncate" title={ld.sourceKeyword}>
                          {ld.sourceKeyword || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {(ld.emails || []).slice(0, 2).map((em) => (
                          <div key={em} className="truncate max-w-[190px]" title={em}>
                            {em}
                          </div>
                        ))}
                        {(ld.emails || []).length === 0 && <span className="text-slate-300">—</span>}
                        {(ld.emails || []).length > 2 && (
                          <span className="text-[10px] text-slate-400">+{ld.emails.length - 2} more</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 tabular-nums">
                        {(ld.phones || []).slice(0, 2).map((ph) => (
                          <div key={ph} className="whitespace-nowrap">{ph}</div>
                        ))}
                        {(ld.phones || []).length === 0 && <span className="text-slate-300">—</span>}
                        {(ld.phones || []).length > 2 && (
                          <span className="text-[10px] text-slate-400">+{ld.phones.length - 2} more</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {(ld.whatsappNumbers || []).length > 0 ? (
                          <div className="text-emerald-600 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{ld.whatsappNumbers[0]}</span>
                          </div>
                        ) : (ld.whatsappLinks || []).length > 0 ? (
                          <a
                            href={ld.whatsappLinks[0]}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-600 font-medium hover:underline inline-flex items-center gap-1 !min-h-0 whitespace-nowrap"
                          >
                            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>WA Link</span>
                          </a>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {socials.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[140px]">
                            {socials.map((s) => (
                              <a
                                key={s.code}
                                href={s.list[0]}
                                target="_blank"
                                rel="noreferrer"
                                title={s.title}
                                className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 !min-h-0"
                              >
                                {s.code}
                              </a>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {ld.country && <div className="font-semibold text-slate-700">{ld.country}</div>}
                        <div className="text-slate-500 max-w-[180px] truncate" title={ld.locationAddress}>
                          {ld.locationAddress || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {ld.isImported ? (
                          <span className="badge-success !px-2.5 !py-0.5 !text-[10px]">Imported</span>
                        ) : (
                          <span className="badge-neutral !px-2.5 !py-0.5 !text-[10px]">New</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectLead(ld)}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-800 px-2.5 py-1 rounded-lg hover:bg-blue-50 !min-h-0"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reset Confirmation Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => busyAction !== 'reset' && setShowResetModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-4">
                <div className="h-11 w-11 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5 text-rose-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900">Reset Lead Crawler?</h3>
                  <p className="text-sm text-slate-500 mt-1 leading-relaxed">
                    This will permanently clear all Lead Crawler jobs, keywords, URL queue, and extracted leads. Your main AlgoConnect CRM leads will <span className="font-semibold text-slate-700">not</span> be affected.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  disabled={busyAction === 'reset'}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 !min-h-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-6 py-4 bg-slate-50/80 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                disabled={busyAction === 'reset'}
                className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmReset}
                disabled={busyAction === 'reset'}
                className="btn-danger !h-[40px] !min-h-[40px] !px-4 !py-0"
              >
                {busyAction === 'reset' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                <span>Yes, Reset All</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lead Inspector Modal */}
      {inspectLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
          onClick={() => setInspectLead(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] overflow-y-auto custom-scrollbar p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{inspectLead.websiteName}</h3>
                <a
                  href={inspectLead.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-blue-600 hover:underline inline-flex items-center gap-1 min-h-0"
                >
                  {inspectLead.websiteUrl}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <button
                onClick={() => setInspectLead(null)}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 min-h-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {inspectLead.businessSummary && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Summary</div>
                <p className="text-sm text-slate-700">{inspectLead.businessSummary}</p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Emails</div>
                <div className="space-y-1">
                  {inspectLead.emails?.length ? (
                    inspectLead.emails.map((e) => (
                      <div key={e} className="text-slate-700 break-all">{e}</div>
                    ))
                  ) : (
                    <span className="text-slate-400">None</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Phones</div>
                <div className="space-y-1">
                  {inspectLead.phones?.length ? (
                    inspectLead.phones.map((p) => (
                      <div key={p} className="text-slate-700">{p}</div>
                    ))
                  ) : (
                    <span className="text-slate-400">None</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">WhatsApp</div>
                <div className="space-y-1">
                  {inspectLead.whatsappNumbers?.map((w) => (
                    <div key={w} className="text-emerald-700 font-medium">{w}</div>
                  ))}
                  {inspectLead.whatsappLinks?.map((wl) => (
                    <a
                      key={wl}
                      href={wl}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-xs text-blue-600 hover:underline truncate min-h-0"
                    >
                      {wl}
                    </a>
                  ))}
                  {!inspectLead.whatsappNumbers?.length && !inspectLead.whatsappLinks?.length && (
                    <span className="text-slate-400">None</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Location</div>
                <div className="text-slate-700">
                  {inspectLead.country && <div className="font-semibold">{inspectLead.country}</div>}
                  <div>{inspectLead.locationAddress || '—'}</div>
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Social Profiles</div>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'LinkedIn', list: inspectLead.linkedin },
                  { label: 'Instagram', list: inspectLead.instagram },
                  { label: 'Facebook', list: inspectLead.facebook },
                  { label: 'YouTube', list: inspectLead.youtube },
                  { label: 'X', list: inspectLead.twitterX },
                  { label: 'Telegram', list: inspectLead.telegram },
                ].flatMap((group) =>
                  (group.list || []).map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="badge-neutral hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 min-h-0"
                    >
                      {group.label}
                    </a>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100 text-xs text-slate-500">
              <span>
                Source keyword: <strong>{inspectLead.sourceKeyword}</strong> • {inspectLead.pagesCrawled} page(s) crawled
              </span>
              <button onClick={() => setInspectLead(null)} className="btn-secondary !py-1.5 !min-h-[36px]">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
