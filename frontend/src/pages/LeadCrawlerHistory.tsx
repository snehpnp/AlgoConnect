import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { leadCrawlerService, type CrawledLead } from '../services/leadCrawler.service';

export const LeadCrawlerHistory: React.FC = () => {
  const [leads, setLeads] = useState<CrawledLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [importedFilter, setImportedFilter] = useState<'all' | 'false' | 'true'>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [inspectLead, setInspectLead] = useState<CrawledLead | null>(null);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    try {
      const data = await leadCrawlerService.getHistoryLeads({
        page,
        limit,
        search: search || undefined,
        imported: importedFilter,
      });
      setLeads(data.leads || []);
      setTotal(data.pagination?.total || 0);
      setTotalPages(data.pagination?.totalPages || 1);
      setSelectedIds(new Set());
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load previous crawled leads');
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, importedFilter]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const toggleSelectAll = () => {
    const selectable = leads.filter((l) => !l.isImported);
    if (selectable.length > 0 && selectable.every((l) => selectedIds.has(l.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectable.map((l) => l.id)));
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

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await leadCrawlerService.downloadHistoryCsv({
        search: search || undefined,
        imported: importedFilter,
      });
      toast.success('Exported previous crawled leads CSV');
    } catch {
      toast.error('Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      const ids = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
      const result = await leadCrawlerService.importToLeads(ids, undefined, !ids);
      toast.success(result.message);
      await fetchHistory();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to import leads');
    } finally {
      setImporting(false);
    }
  };

  const unimportedOnPage = leads.filter((l) => !l.isImported);
  const allOnPageSelected =
    unimportedOnPage.length > 0 && unimportedOnPage.every((l) => selectedIds.has(l.id));

  const startIdx = total === 0 ? 0 : (page - 1) * limit + 1;
  const endIdx = Math.min(total, page * limit);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title flex items-center gap-2.5">
              <Database className="h-7 w-7 text-blue-600 shrink-0" />
              <span>Previous Crawled Leads</span>
            </h1>
            <span className="inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700 shrink-0">
              {total} total
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Browse, search, filter, export CSV, or import previously crawled leads from the database into your CRM Leads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/lead-crawler"
            className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </Link>
          <button
            onClick={fetchHistory}
            disabled={loading}
            className="btn-secondary !h-[40px] !min-h-[40px] !px-3.5 !py-0 whitespace-nowrap"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleExportCsv}
            disabled={exporting || total === 0}
            className="btn-secondary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>Export CSV</span>
          </button>
          <button
            onClick={handleImport}
            disabled={importing || total === 0}
            className="btn-primary !h-[40px] !min-h-[40px] !px-4 !py-0 whitespace-nowrap"
          >
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>
              {selectedIds.size > 0
                ? `Import (${selectedIds.size}) to Leads`
                : 'Import All to Leads'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Card */}
      <div className="card !p-0 overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/40">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search website, domain, keyword, location..."
                className="input-base !h-[40px] !min-h-[40px] !py-0 !pl-10 !pr-8 text-xs w-full bg-white"
              />
              {searchInput && (
                <button
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 z-10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="relative">
              <select
                value={importedFilter}
                onChange={(e) => {
                  setImportedFilter(e.target.value as 'all' | 'false' | 'true');
                  setPage(1);
                }}
                className="input-base !h-[40px] !min-h-[40px] !py-0 !pl-3.5 !pr-9 text-xs w-44 appearance-none bg-white cursor-pointer"
              >
                <option value="all">All Status</option>
                <option value="false">Not Imported</option>
                <option value="true">Already Imported</option>
              </select>
              <ChevronDown className="h-4 w-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {selectedIds.size > 0 && (
            <div className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 px-3 py-1.5 rounded-lg">
              {selectedIds.size} lead(s) selected on this page
            </div>
          )}
        </div>

        {/* DataTable */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              <span className="text-sm">Loading crawled leads from database...</span>
            </div>
          ) : leads.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-400">
              <Database className="h-10 w-10 mb-2 opacity-40" />
              <p className="text-sm font-medium text-slate-600">No crawled leads found</p>
              <p className="text-xs mt-1">Try adjusting your search or filter.</p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-5 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAll}
                      disabled={unimportedOnPage.length === 0}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </th>
                  <th className="py-3.5 px-2 w-12 whitespace-nowrap">S.No</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Website / Domain</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Keyword</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Contacts</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Location</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Crawled At</th>
                  <th className="py-3.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {leads.map((ld, idx) => {
                  const emails = Array.isArray(ld.emails) ? ld.emails : [];
                  const phones = Array.isArray(ld.phones) ? ld.phones : [];
                  const wa = Array.isArray(ld.whatsappNumbers) ? ld.whatsappNumbers : [];
                  return (
                    <tr
                      key={ld.id}
                      className={`hover:bg-blue-50/40 transition-colors ${
                        selectedIds.has(ld.id) ? 'bg-blue-50/60' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(ld.id)}
                          disabled={ld.isImported}
                          onChange={() => toggleSelectOne(ld.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3.5 px-2 align-top text-xs font-semibold text-slate-400 tabular-nums">
                        {(page - 1) * limit + idx + 1}
                      </td>
                      <td className="py-3.5 px-3 align-top max-w-[280px]">
                        <div className="font-semibold text-slate-900 truncate">
                          {ld.websiteName || ld.domain}
                        </div>
                        <a
                          href={ld.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 mt-0.5 truncate max-w-full"
                        >
                          <span className="truncate">{ld.domain}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="py-3.5 px-3 align-top">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {ld.sourceKeyword || '—'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 align-top text-xs text-slate-600 space-y-1 max-w-[260px]">
                        {emails[0] && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{emails[0]}</span>
                          </div>
                        )}
                        {phones[0] && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <span>{phones[0]}</span>
                          </div>
                        )}
                        {wa[0] && (
                          <div className="flex items-center gap-1.5 truncate text-emerald-700">
                            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{wa[0]}</span>
                          </div>
                        )}
                        {!emails[0] && !phones[0] && !wa[0] && (
                          <span className="text-slate-400">No contacts</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 align-top text-xs text-slate-600 max-w-[200px]">
                        {ld.country || ld.locationAddress ? (
                          <div className="flex items-start gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span className="line-clamp-2">
                              {ld.country || ld.locationAddress}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 align-top text-xs text-slate-500 whitespace-nowrap">
                        {ld.createdAt
                          ? new Date(ld.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '—'}
                      </td>
                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        {ld.isImported ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Imported
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setInspectLead(ld)}
                          className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              Previous
            </button>
            {(() => {
              const items: Array<number | '...'> = [];
              if (totalPages <= 7) {
                for (let i = 1; i <= totalPages; i++) items.push(i);
              } else {
                items.push(1);
                if (page > 3) items.push('...');
                const start = Math.max(2, page - 1);
                const end = Math.min(totalPages - 1, page + 1);
                for (let i = start; i <= end; i++) items.push(i);
                if (page < totalPages - 2) items.push('...');
                items.push(totalPages);
              }
              return items.map((item, idx) =>
                item === '...' ? (
                  <span key={`ellipsis-${idx}`} className="px-2 py-1.5 text-slate-400 select-none">
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    disabled={loading}
                    className={`min-w-[32px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      page === item
                        ? 'border-blue-500 bg-blue-50 text-blue-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item}
                  </button>
                )
              );
            })()}
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              Next
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-slate-500">
              Showing <strong className="text-slate-800">{startIdx}</strong>–
              <strong className="text-slate-800">{endIdx}</strong> of{' '}
              <strong className="text-slate-800">{total}</strong>
            </span>
            <div className="relative">
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="border border-slate-200 rounded-lg bg-white pl-3 pr-7 py-1.5 text-xs font-semibold text-slate-700 appearance-none cursor-pointer focus:outline-none focus:border-blue-500"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>
      </div>

      {/* Lead Details Modal */}
      {inspectLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
          onClick={() => setInspectLead(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl p-6 space-y-4 border border-slate-100 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900 truncate">
                  {inspectLead.websiteName || inspectLead.domain}
                </h3>
                <a
                  href={inspectLead.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 mt-0.5"
                >
                  {inspectLead.domain}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <button
                type="button"
                onClick={() => setInspectLead(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inspectLead.businessSummary && (
              <p className="text-sm text-slate-600 leading-relaxed">{inspectLead.businessSummary}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Emails</div>
                {Array.isArray(inspectLead.emails) && inspectLead.emails.length > 0 ? (
                  inspectLead.emails.map((em) => (
                    <div key={em} className="text-slate-800 break-all">{em}</div>
                  ))
                ) : (
                  <div className="text-slate-400">—</div>
                )}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Phones</div>
                {Array.isArray(inspectLead.phones) && inspectLead.phones.length > 0 ? (
                  inspectLead.phones.map((ph) => (
                    <div key={ph} className="text-slate-800">{ph}</div>
                  ))
                ) : (
                  <div className="text-slate-400">—</div>
                )}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">WhatsApp</div>
                {Array.isArray(inspectLead.whatsappNumbers) && inspectLead.whatsappNumbers.length > 0 ? (
                  inspectLead.whatsappNumbers.map((w) => (
                    <div key={w} className="text-emerald-700 font-medium">{w}</div>
                  ))
                ) : (
                  <div className="text-slate-400">—</div>
                )}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Location</div>
                <div className="text-slate-800">{inspectLead.locationAddress || inspectLead.country || '—'}</div>
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100 text-xs text-slate-500">
              <span>Keyword: <strong className="text-slate-700">{inspectLead.sourceKeyword || '—'}</strong></span>
              <button
                type="button"
                onClick={() => setInspectLead(null)}
                className="btn-secondary !py-1.5 !min-h-[36px]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
