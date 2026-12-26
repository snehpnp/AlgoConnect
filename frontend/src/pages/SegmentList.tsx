import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Target, Plus, Search, Trash2, Loader2, AlertCircle, Calendar, Eye, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Segment } from '../services/segment.service';
import { segmentService } from '../services/segment.service';
import { SegmentBuilderDrawer } from '../components/SegmentBuilderDrawer';

export const SegmentList = () => {
  const navigate = useNavigate();
  const [segments, setSegments] = useState<Segment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const [previewSegment, setPreviewSegment] = useState<Segment | null>(null);
  const [previewLeads, setPreviewLeads] = useState<any[]>([]);
  const [previewTotal, setPreviewTotal] = useState<number>(0);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  const fetchSegments = async () => {
    setIsLoading(true);
    try {
      const data = await segmentService.getSegments();
      setSegments(data);
    } catch (err) {
      toast.error('Failed to load segments');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSegments();
  }, []);

  const handleDelete = async (id: number, name: string) => {
    if (!window.confirm(`Are you sure you want to delete the segment "${name}"?`)) return;
    try {
      await segmentService.deleteSegment(id);
      toast.success('Segment deleted');
      fetchSegments();
    } catch (err) {
      toast.error('Failed to delete segment');
    }
  };

  const handlePreviewLeads = async (segment: Segment) => {
    setPreviewSegment(segment);
    setIsPreviewLoading(true);
    setPreviewLeads([]);
    try {
      const { leads, total } = await segmentService.getSegmentLeads(segment.id);
      setPreviewLeads(leads);
      setPreviewTotal(total);
    } catch (err) {
      toast.error('Failed to load segment leads');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const filteredSegments = segments.filter(seg =>
    seg.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-6 pb-12 sm:pb-0 px-3 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-center sm:justify-between pt-1">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0F172A] flex items-center gap-2">
            <Target className="h-5 w-5 sm:h-7 w-7 text-primary" />
            Segments
          </h1>
          <p className="hidden sm:block text-sm text-[#64748B] mt-1">
            Manage targeted groups of leads for your campaigns.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-auto flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search segments..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-64 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2 pr-4 pl-9 text-sm outline-none transition-all focus:border-primary focus:bg-white"
            />
          </div>
          <button
            onClick={() => setIsDrawerOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-primary/20 hover:bg-blue-600 transition-colors shrink-0 self-end sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            Create Segment
          </button>
        </div>
      </div>

      {/* Segments Grid */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm font-medium mt-3">Loading segments...</p>
        </div>
      ) : filteredSegments.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 py-20 rounded-xl border border-[#E2E8F0] bg-white text-center shadow-sm">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-500">
            <AlertCircle className="h-7 w-7" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-800">No segments found</p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery ? "Try adjusting your search." : "Create your first segment to start targeting leads."}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredSegments.map((segment) => (
            <div key={segment.id} className="flex flex-col rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="font-bold text-[#0F172A] truncate" title={segment.name}>
                    {segment.name}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-1 text-xs text-[#64748B]">
                    <Calendar className="h-3 w-3" />
                    {new Date(segment.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handlePreviewLeads(segment)}
                    className="rounded-lg p-1.5 text-blue-400 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                    title="View Matching Leads"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(segment.id, segment.name)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500 transition-colors"
                    title="Delete Segment"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {segment.description && (
                <p className="text-sm text-slate-600 mb-4 line-clamp-2">
                  {segment.description}
                </p>
              )}

              <div className="mt-auto pt-4 border-t border-[#E2E8F0]">
                <p className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider mb-2">Rules Applied</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(segment.rules).map(([key, value]) => {
                    // Filter out null/undefined, empty arrays, or 'All' just in case
                    if (!value || value === 'All' || (Array.isArray(value) && value.length === 0)) return null;
                    const displayValue = Array.isArray(value) ? value.join(', ') : value;
                    return (
                      <span key={key} className="inline-flex items-center rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">
                        <span className="capitalize text-slate-500 mr-1">{key.replace(/([A-Z])/g, ' $1').trim()}:</span>
                        {displayValue}
                      </span>
                    );
                  })}
                  {(!segment.rules || Object.keys(segment.rules).length === 0) && (
                    <span className="text-xs text-slate-400 italic">No specific rules (All Leads)</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

    {/* Preview Modal */}
      {previewSegment && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-4 backdrop-blur-sm">
          <div className="w-full sm:max-w-4xl border border-[#E2E8F0] bg-white rounded-t-xl sm:rounded-xl shadow-2xl relative max-h-[90vh] flex flex-col">
            <div className="flex items-start sm:items-center justify-between border-b border-[#E2E8F0] p-4 sm:p-6 sticky top-0 bg-white z-10 rounded-t-xl">
              <div className="pr-4">
                <h3 className="text-base sm:text-lg font-bold text-[#0F172A]">Previewing Leads in "{previewSegment.name}"</h3>
                <p className="text-[11px] sm:text-xs text-[#64748B] mt-0.5 sm:mt-1">
                  Showing top {previewLeads.length} of {previewTotal} matches for this segment's targeting rules.
                </p>
              </div>
              <button
                onClick={() => setPreviewSegment(null)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F8FAFC] hover:text-slate-900 transition-colors shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-auto flex-1 p-0 sm:p-6 bg-slate-50/50 sm:bg-white">
              {isPreviewLoading ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <p className="text-sm font-medium mt-3">Fetching matched leads...</p>
                </div>
              ) : previewLeads.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400 px-4 text-center">
                  <AlertCircle className="h-8 w-8 mb-3 text-slate-300" />
                  <p className="text-sm font-medium text-slate-500">No leads currently match this segment.</p>
                  <p className="text-xs text-slate-400 mt-1">Try broadening your targeting rules.</p>
                </div>
              ) : (
                <>
                  {/* Mobile Card List */}
                  <div className="sm:hidden divide-y divide-slate-100">
                    {previewLeads.map((lead, idx) => (
                      <div key={idx} className="p-4 bg-white flex flex-col gap-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-bold text-sm text-slate-800 break-words">
                            <span className="text-slate-400 mr-1">#{idx + 1}.</span>{lead.name}
                          </p>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 shrink-0">
                            {lead.type || 'Manual'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 break-all">{lead.email || 'No email provided'}</div>
                        <div className="flex items-center justify-between mt-1">
                          <div className="text-xs text-slate-500">{lead.phone || 'No phone'}</div>
                          <div className="text-[11px] font-semibold text-slate-400 uppercase">{lead.state || 'Unknown'}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden sm:block overflow-x-auto rounded-xl border border-[#E2E8F0] w-full" style={{ WebkitOverflowScrolling: 'touch' }}>
                    <table className="w-full text-left whitespace-nowrap text-sm" style={{ minWidth: '600px' }}>
                      <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                        <tr>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider w-16">No.</th>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider">Entity Name</th>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider">Type</th>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider">Email</th>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider">Phone</th>
                          <th className="py-3 px-4 text-xs font-bold text-[#64748B] uppercase tracking-wider">State/Region</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {previewLeads.map((lead, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-4 text-slate-500 font-medium">{idx + 1}</td>
                            <td className="py-3 px-4 font-bold text-slate-800">{lead.name}</td>
                            <td className="py-3 px-4 text-slate-600 text-xs font-medium">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                {lead.type || '-'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-600">{lead.email || '-'}</td>
                            <td className="py-3 px-4 text-slate-600">{lead.phone || '-'}</td>
                            <td className="py-3 px-4 text-slate-500 text-xs">{lead.state || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="border-t border-[#E2E8F0] p-4 bg-[#F8FAFC] flex justify-end rounded-b-xl">
              <button
                onClick={() => navigate('/leads')}
                className="text-sm font-bold text-primary hover:text-blue-600"
              >
                Go to Full Lead Management &rarr;
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Segment Builder Drawer */}
      <SegmentBuilderDrawer 
        isOpen={isDrawerOpen} 
        onClose={() => setIsDrawerOpen(false)} 
        onSave={() => fetchSegments()} 
      />
    </div>
  );
};
