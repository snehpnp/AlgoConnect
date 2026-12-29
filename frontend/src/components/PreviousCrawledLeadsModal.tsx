import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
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
  Search,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { leadCrawlerService, type CrawledLead } from '../services/leadCrawler.service';

interface PreviousCrawledLeadsModalProps {
  open: boolean;
  onClose: () => void;
  onImported?: () => void;
}

export const PreviousCrawledLeadsModal: React.FC<PreviousCrawledLeadsModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const [leads, setLeads] = useState<CrawledLead[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [importedFilter, setImportedFilter] = useState<'all' | 'false' | 'true'>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchHistory = useCallback(async () => {
    if (!open) return;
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
  }, [open, page, limit, search, importedFilter]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  if (!open) return null;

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
      onImported?.();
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Database className="h-5 w-5 text-blue-600 shrink-0" />
              <span>Previous Crawled Leads (Database)</span>
              <span className="ml-1 inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                {total}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Search, filter, export CSV, or import previously crawled leads into your main CRM Leads.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-100 bg-white">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search website, domain, keyword, location..."
                className="input-field !pl-9 !h-[38px] !py-1.5 text-sm w-full"
              />
              {searchInput && (
                <button
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={importedFilter}
              onChange={(e) => {
                setImportedFilter(e.target.value as 'all' | 'false' | 'true');
                setPage(1);
              }}
              className="input-field !h-[38px] !py-1.5 text-sm w-auto"
            >
              <option value="all">All Status</option>
              <option value="false">Not Imported</option>
              <option value="true">Already Imported</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={handleExportCsv}
              disabled={exporting || total === 0}
              className="btn-secondary !h-[38px] !min-h-[38px] !px-3.5 !py-0 text-sm whitespace-nowrap"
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
              className="btn-primary !h-[38px] !min-h-[38px] !px-3.5 !py-0 text-sm whitespace-nowrap"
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

        {/* DataTable */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              <span className="text-sm">Loading crawled leads from database...</span>
            </div>
          ) : leads.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400">
              <Database className="h-10 w-10 mb-2 opacity-40" />
              <p className="text-sm font-medium text-slate-600">No crawled leads found</p>
              <p className="text-xs mt-1">Try adjusting your search or filter.</p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 pl-5 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAll}
                      disabled={unimportedOnPage.length === 0}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </th>
                  <th className="py-3 px-3">Website / Domain</th>
                  <th className="py-3 px-3">Keyword</th>
                  <th className="py-3 px-3">Contacts</th>
                  <th className="py-3 px-3">Location</th>
                  <th className="py-3 px-3">Crawled At</th>
                  <th className="py-3 pl-3 pr-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {leads.map((ld) => {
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
                      <td className="py-3 pl-5 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(ld.id)}
                          disabled={ld.isImported}
                          onChange={() => toggleSelectOne(ld.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3 px-3 align-top max-w-[260px]">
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
                      <td className="py-3 px-3 align-top">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {ld.sourceKeyword || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 align-top text-xs text-slate-600 space-y-1 max-w-[240px]">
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
                      <td className="py-3 px-3 align-top text-xs text-slate-600 max-w-[180px]">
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
                      <td className="py-3 px-3 align-top text-xs text-slate-500 whitespace-nowrap">
                        {ld.createdAt
                          ? new Date(ld.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '—'}
                      </td>
                      <td className="py-3 pl-3 pr-5 align-top text-right whitespace-nowrap">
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-slate-900">{startIdx}</strong>–
              <strong className="text-slate-900">{endIdx}</strong> of{' '}
              <strong className="text-slate-900">{total}</strong> leads
            </span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="border border-slate-200 rounded-md bg-white px-2 py-1 text-xs text-slate-700"
            >
              <option value={10}>10 / page</option>
              <option value={20}>20 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 font-medium text-slate-700">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
