import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, Search, MoreVertical, Edit2, Trash2, Users, X, Loader2, Info, Settings, Mail, List, Send, ClipboardList } from 'lucide-react';
import { campaignService, type Campaign } from '../services/campaign.service';
import { leadsService, type Lead } from '../services/leads.service';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Campaign360Drawer } from '../components/Campaign360Drawer';

export const Campaigns: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'System Admin';
  const navigate = useNavigate();

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isEngineRunning, setIsEngineRunning] = useState(true);
  const [isEngineInfoModalOpen, setIsEngineInfoModalOpen] = useState(false);
  const [infoLanguage, setInfoLanguage] = useState<'en' | 'hi'>('hi');

  // Modals state
  const [isLeadsModalOpen, setIsLeadsModalOpen] = useState(false);
  const [deleteCampaignId, setDeleteCampaignId] = useState<number | null>(null);
  const [deletingCampaign, setDeletingCampaign] = useState(false);

  // Engine Logs state
  const [isEngineLogsModalOpen, setIsEngineLogsModalOpen] = useState(false);
  const [engineLogs, setEngineLogs] = useState<any[]>([]);
  const [engineLogsLoading, setEngineLogsLoading] = useState(false);
  const [currentCampaign, setCurrentCampaign] = useState<Partial<Campaign>>({});

  // Connected Leads Modal
  const [isConnectedLeadsModalOpen, setIsConnectedLeadsModalOpen] = useState(false);

  // Audit Logs state
  const [isAuditLogsModalOpen, setIsAuditLogsModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);

  const openAuditLogsModal = async (campaignId: number) => {
    setIsAuditLogsModalOpen(true);
    setAuditLogsLoading(true);
    setAuditLogs([]);
    try {
      const res = await campaignService.getCampaignActivityLogs(campaignId);
      setAuditLogs(res.data || []);
    } catch (err) {
      toast.error('Failed to load audit logs');
    } finally {
      setAuditLogsLoading(false);
    }
  };
  const [connectedLeads, setConnectedLeads] = useState<any[]>([]);
  const [campaignRuns, setCampaignRuns] = useState<any[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<number | undefined>(undefined);
  const [isResending, setIsResending] = useState(false);
  const [connectedLeadsLoading, setConnectedLeadsLoading] = useState(false);
  const [connectedSearch, setConnectedSearch] = useState('');
  const [connectedStatusFilter, setConnectedStatusFilter] = useState('ALL');
  const [connectedSegmentFilter, setConnectedSegmentFilter] = useState('ALL');
  const [connectedPage, setConnectedPage] = useState(1);
  const CONNECTED_PAGE_SIZE = 50;

  const connectedStatusCounts = connectedLeads.reduce((acc: Record<string, number>, lead) => {
    const st = (lead.status || 'PENDING').toUpperCase();
    acc[st] = (acc[st] || 0) + 1;
    return acc;
  }, {});

  // Reply Modal
  const [replyModalOpen, setReplyModalOpen] = useState(false);
  const [currentReply, setCurrentReply] = useState<any>(null);

  // Drawer state
  const [selectedCampaignForDrawer, setSelectedCampaignForDrawer] = useState<Campaign | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Leads connection state
  const [availableLeads, setAvailableLeads] = useState<Lead[]>([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<number>>(new Set());
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [modalSalesStage, setModalSalesStage] = useState('');

  // Row Action Menu
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  const fetchCampaigns = async () => {
    try {
      const [campRes, engineRes] = await Promise.all([
        campaignService.getCampaigns(),
        campaignService.getEngineStatus()
      ]);
      setCampaigns(campRes.data || []);
      setIsEngineRunning(engineRes.data?.isRunning ?? true);
    } catch (error) {
      toast.error('Failed to load campaigns and segments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const handleDelete = (id: number) => {
    setDeleteCampaignId(id);
    setOpenMenuId(null);
  };

  const confirmDeleteCampaign = async () => {
    if (!deleteCampaignId) return;
    setDeletingCampaign(true);
    try {
      await campaignService.deleteCampaign(deleteCampaignId);
      toast.success('Campaign deleted');
      setDeleteCampaignId(null);
      fetchCampaigns();
    } catch {
      toast.error('Failed to delete campaign');
    } finally {
      setDeletingCampaign(false);
    }
  };

  const toggleCampaignStatus = async (campaign: Campaign) => {
    const newStatus = campaign.status === 'ACTIVE' ? 'DRAFT' : 'ACTIVE';
    try {
      // Optimistic UI update
      setCampaigns(prev => prev.map(c => c.id === campaign.id ? { ...c, status: newStatus } : c));
      await campaignService.updateCampaign(campaign.id, { status: newStatus });
      toast.success(`Campaign marked as ${newStatus}`);
    } catch (error) {
      toast.error('Failed to update campaign status');
      fetchCampaigns(); // Revert
    }
    setOpenMenuId(null);
  };

  const fetchModalLeads = async (searchStr: string = '', stage: string = '') => {
    setLeadsLoading(true);
    try {
      const params: any = { limit: 100 };
      if (searchStr) params.search = searchStr;
      if (stage) params.salesStage = stage;

      const res = await leadsService.getLeads(params);
      setAvailableLeads(res.data);
    } catch (error) {
      toast.error('Failed to load leads');
    } finally {
      setLeadsLoading(false);
    }
  };

  // Debounced search for Modal
  useEffect(() => {
    if (!isLeadsModalOpen) return;
    const delayDebounceFn = setTimeout(() => {
      fetchModalLeads(modalSearch, modalSalesStage);
    }, 500);
    return () => clearTimeout(delayDebounceFn);
  }, [modalSearch, modalSalesStage, isLeadsModalOpen]);

  const handleAddLeads = async () => {
    if (!currentCampaign.id || selectedLeadIds.size === 0) return;
    try {
      await campaignService.addLeadsToCampaign(currentCampaign.id, Array.from(selectedLeadIds));
      toast.success(`${selectedLeadIds.size} leads added to campaign`);
      setIsLeadsModalOpen(false);
      fetchCampaigns();
    } catch (error) {
      toast.error('Failed to add leads to campaign');
    }
  };

  const toggleLeadSelection = (id: number) => {
    const newSet = new Set(selectedLeadIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedLeadIds(newSet);
  };

  const activeCount = campaigns.filter(c => c.status === 'ACTIVE').length;
  const filteredCampaigns = campaigns.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));

  const handleToggleEngine = async () => {
    try {
      const newState = !isEngineRunning;
      setIsEngineRunning(newState); // optimistic
      await campaignService.toggleEngineStatus(newState);
      toast.success(newState ? 'Campaign Engine Started' : 'Campaign Engine Paused');
    } catch (err) {
      toast.error('Failed to toggle engine status');
      setIsEngineRunning(!isEngineRunning); // revert
    }
  };

  const openEngineLogsModal = async () => {
    setIsEngineLogsModalOpen(true);
    setEngineLogsLoading(true);
    try {
      const res = await campaignService.getEngineLogs();
      setEngineLogs(res.data || []);
    } catch (err) {
      toast.error('Failed to load engine logs');
    } finally {
      setEngineLogsLoading(false);
    }
  };

  const openConnectedLeadsModal = async (campaign: Campaign) => {
    setCurrentCampaign(campaign);
    setIsConnectedLeadsModalOpen(true);
    setConnectedLeadsLoading(true);
    setConnectedSearch('');
    setConnectedStatusFilter('ALL');
    setConnectedSegmentFilter('ALL');
    setConnectedPage(1);
    setSelectedRunId(undefined);
    setCampaignRuns([]);

    try {
      const res = await campaignService.getCampaignConnectedLeads(campaign.id);
      setCampaignRuns(res.runs || []);

      let initialRunId = undefined;
      if (res.runs && res.runs.length > 0) {
        const maxRun = Math.max(...res.runs.map((r: any) => r.runNumber));
        const latestRun = res.runs.find((r: any) => r.runNumber === maxRun);
        initialRunId = latestRun?.id;
        setSelectedRunId(initialRunId);
      }

      if (initialRunId) {
        const runRes = await campaignService.getCampaignConnectedLeads(campaign.id, initialRunId);
        setConnectedLeads(runRes.data || []);
      } else {
        setConnectedLeads(res.data || []);
      }
    } catch (err) {
      toast.error('Failed to load connected leads');
    } finally {
      setConnectedLeadsLoading(false);
    }
  };

  const loadRunData = async (runId: number) => {
    if (!currentCampaign) return;
    setConnectedLeadsLoading(true);
    setSelectedRunId(runId);
    setConnectedPage(1);
    try {
      const res = await campaignService.getCampaignConnectedLeads(currentCampaign.id as number, runId);
      setConnectedLeads(res.data || []);
    } catch (err) {
      toast.error('Failed to load run data');
    } finally {
      setConnectedLeadsLoading(false);
    }
  };

  const handleResend = async () => {
    if (!currentCampaign) return;
    if (!window.confirm('Are you sure you want to resend to leads who haven\'t replied?')) return;
    setIsResending(true);
    try {
      const res = await campaignService.resendCampaign(currentCampaign.id as number);
      if (res.data) {
        toast.success('Resend scheduled successfully!');
      } else {
        toast.error(res.message || 'No eligible leads found for resending');
      }
      openConnectedLeadsModal(currentCampaign as Campaign);
    } catch (err: any) {
      toast.error(err.message || 'Failed to resend campaign');
    } finally {
      setIsResending(false);
    }
  };

  // Derived: unique segments across connected leads
  const uniqueConnectedSegments = Array.from(new Set(
    connectedLeads.flatMap(l => l.segments && l.segments.length > 0 ? l.segments : (l.segmentDisplay ? l.segmentDisplay.split(', ') : ['Manual Selection']))
  ));

  // Derived: filtered list (search + status + segment)
  const filteredConnectedLeads = connectedLeads.filter((lead) => {
    const query = connectedSearch.toLowerCase().trim();
    const segList: string[] = lead.segments && lead.segments.length > 0
      ? lead.segments
      : (lead.segmentDisplay ? lead.segmentDisplay.split(', ') : ['Manual Selection']);

    const matchesSearch = !query ||
      lead.name.toLowerCase().includes(query) ||
      (lead.email && lead.email.toLowerCase().includes(query)) ||
      (lead.phone && lead.phone.includes(query)) ||
      segList.some(s => s.toLowerCase().includes(query));

    const matchesStatus = connectedStatusFilter === 'ALL' || lead.status === connectedStatusFilter;
    const matchesSegment = connectedSegmentFilter === 'ALL' || segList.includes(connectedSegmentFilter);

    return matchesSearch && matchesStatus && matchesSegment;
  });

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setConnectedPage(1);
  }, [connectedSearch, connectedStatusFilter, connectedSegmentFilter]);

  const connectedTotalPages = Math.max(1, Math.ceil(filteredConnectedLeads.length / CONNECTED_PAGE_SIZE));
  const paginatedConnectedLeads = filteredConnectedLeads.slice(
    (connectedPage - 1) * CONNECTED_PAGE_SIZE,
    connectedPage * CONNECTED_PAGE_SIZE
  );

  const STATUS_STYLES: Record<string, string> = {
    SENT: 'bg-blue-100 text-blue-700',
    DELIVERED: 'bg-indigo-100 text-indigo-700',
    OPENED: 'bg-purple-100 text-purple-700',
    CLICKED: 'bg-teal-100 text-teal-700',
    REPLIED: 'bg-emerald-100 text-emerald-700',
    BOUNCED: 'bg-orange-100 text-orange-800',
    FAILED: 'bg-rose-100 text-rose-700',
    PENDING: 'bg-amber-100 text-amber-700',
    QUEUED: 'bg-indigo-100 text-indigo-700',
  };

  const STAT_CHIPS: { key: string; label: string; dot: string }[] = [
    { key: 'ALL', label: 'All', dot: 'bg-slate-400' },
    { key: 'QUEUED', label: 'Queued', dot: 'bg-indigo-400' },
    { key: 'PENDING', label: 'Pending', dot: 'bg-amber-400' },
    { key: 'SENT', label: 'Sent', dot: 'bg-blue-400' },
    { key: 'DELIVERED', label: 'Delivered', dot: 'bg-cyan-400' },
    { key: 'OPENED', label: 'Opened', dot: 'bg-purple-400' },
    { key: 'CLICKED', label: 'Clicked', dot: 'bg-teal-400' },
    { key: 'REPLIED', label: 'Replied', dot: 'bg-emerald-400' },
    { key: 'BOUNCED', label: 'Bounced', dot: 'bg-orange-400' },
    { key: 'FAILED', label: 'Failed', dot: 'bg-rose-400' },
  ];

  return (
    <div className="space-y-4 sm:space-y-8 animate-fade-in relative pb-24 sm:pb-10 px-3 sm:px-6 pt-2">
      <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-center sm:justify-between px-1 sm:px-0">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0F172A] flex items-center gap-3">
            Campaign Automation
            <div className="flex items-center gap-2">
              <button
                onClick={handleToggleEngine}
                className={`text-[10px] sm:text-xs px-2 py-1 rounded-full border flex items-center gap-1 font-semibold transition-colors ${isEngineRunning
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  }`}
                title="Toggle Master Engine Status"
              >
                <div className={`h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full ${isEngineRunning ? 'bg-emerald-500' : 'bg-rose-500'} animate-pulse`}></div>
                <span className="hidden sm:inline">{isEngineRunning ? 'ENGINE RUNNING' : 'ENGINE PAUSED'}</span>
                <span className="sm:hidden">{isEngineRunning ? 'RUNNING' : 'PAUSED'}</span>
              </button>
              <button
                onClick={() => setIsEngineInfoModalOpen(true)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
                title="How does the engine work?"
              >
                <Info className="h-4 w-4" />
              </button>
              <button
                onClick={openEngineLogsModal}
                className="text-slate-400 hover:text-slate-600 transition-colors"
                title="View Engine Logs"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </h1>
          <p className="hidden sm:block text-sm text-[#64748B] mt-1">Create, deploy, and monitor outreach campaigns.</p>
        </div>
        <button
          onClick={() => navigate('/campaigns/create')}
          className="btn-primary self-end sm:self-auto text-sm px-4 py-2"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Create Campaign
        </button>
      </div>

      <div className="grid gap-3 sm:gap-6 grid-cols-2 sm:grid-cols-3 px-1 sm:px-0">
        {[
          { label: 'Active', value: `${activeCount}` },
          { label: 'Total', value: campaigns.length.toString() },
          { label: 'Updated', value: campaigns.length > 0 ? new Date(campaigns[0].updatedAt).toLocaleDateString() : 'N/A' },
        ].map((crd, i) => (
          <div key={i} className={`card group p-3 sm:p-5 ${i === 2 ? 'col-span-2 sm:col-span-1' : ''}`}>
            <p className="text-[10px] sm:text-xs font-bold text-[#64748B] uppercase tracking-wider group-hover:text-primary transition-colors">{crd.label}</p>
            <p className="text-xl sm:text-2xl font-extrabold text-[#0F172A] mt-1 sm:mt-1.5">{crd.value}</p>
          </div>
        ))}
      </div>

      <div className="card !p-0 overflow-visible mx-1 sm:mx-0">
        <div className="border-b border-[#E2E8F0] p-3 sm:p-4.5 bg-[#F8FAFC] flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F172A]">All Campaigns</h3>
          <div className="relative w-40 sm:w-64 shrink-0">
            <Search className="absolute top-1/2 left-2.5 sm:left-3 h-3.5 w-3.5 sm:h-4 sm:w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-base !pl-8 sm:!pl-9 !py-1.5 sm:!py-2 w-full text-xs sm:text-sm"
            />
          </div>
        </div>

        {/* Mobile View (Cards) */}
        <div className="md:hidden flex flex-col p-3 gap-3 bg-slate-50/50 min-h-[300px] pb-32">
          {loading ? (
            <div className="py-8 text-center text-sm font-medium text-[#64748B]">Loading campaigns...</div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="py-8 text-center text-sm font-medium text-[#64748B]">No campaigns found.</div>
          ) : (
            filteredCampaigns.map((camp) => (
              <div
                key={camp.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 relative flex flex-col gap-3"
              >
                <div className="flex justify-between items-start gap-2">
                  <div
                    className="flex gap-3 items-center min-w-0 cursor-pointer"
                    onClick={() => {
                      setSelectedCampaignForDrawer(camp);
                      setIsDrawerOpen(true);
                    }}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                      <Megaphone className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-slate-900 text-[15px] truncate">{camp.name}</h3>
                      <p className="text-[10px] font-bold text-indigo-500 uppercase tracking-wider">{camp.type}</p>
                    </div>
                  </div>
                  <div className="relative shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(openMenuId === camp.id ? null : camp.id);
                      }}
                      className="p-2 text-slate-500 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {openMenuId === camp.id && (
                      <div className="absolute right-0 top-10 z-50 w-48 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
                        {isAdmin && (
                          <>
                            <button onClick={() => toggleCampaignStatus(camp)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 border-b border-slate-100">
                              <div className={`h-2 w-2 rounded-full ${camp.status === 'ACTIVE' ? 'bg-amber-500' : 'bg-emerald-500'}`}></div>
                              {camp.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            </button>
                            {camp.status !== 'PAUSED' && camp.status !== 'COMPLETED' && (
                              <button
                                onClick={async () => {
                                  setOpenMenuId(null);
                                  await campaignService.updateCampaign(camp.id as number, { status: 'PAUSED' });
                                  toast.success('Campaign paused (queued)');
                                  fetchCampaigns();
                                }}
                                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-amber-700 hover:bg-amber-50 border-b border-slate-100"
                              >
                                <div className="h-2 w-2 rounded-full bg-amber-500"></div>
                                Pause (Queue)
                              </button>
                            )}
                          </>
                        )}
                        <button onClick={() => navigate(`/campaigns/${camp.id}/edit`)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                          <Edit2 className="h-4 w-4" /> Edit
                        </button>
                        <button onClick={() => { setOpenMenuId(null); openAuditLogsModal(camp.id as number); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                          <ClipboardList className="h-4 w-4" /> View Logs
                        </button>
                        <button onClick={() => handleDelete(camp.id as number)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 border-t border-slate-100">
                          <Trash2 className="h-4 w-4" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 mt-1">
                  <div className="bg-slate-50 rounded-lg p-2.5 flex flex-col justify-center">
                    <p className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mb-1">Target Segment</p>
                    <p className="text-xs font-bold text-slate-700 truncate">
                      {camp.segments && camp.segments.length > 0 ? camp.segments.map(s => s.name).join(', ') : 'Manual'}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5 flex flex-col justify-center items-start">
                    <p className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mb-1">Status</p>
                    <span className={`badge-${camp.status === 'ACTIVE' ? 'success' : 'neutral'} text-[10px] px-2 py-0.5 shadow-sm`}>
                      {camp.status}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <div className="bg-slate-50 rounded-lg p-2.5 flex flex-col justify-center">
                    <p className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mb-1">Created At</p>
                    <p className="text-xs font-bold text-slate-700">{new Date(camp.createdAt as string).toLocaleDateString()} {new Date(camp.createdAt as string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5 flex flex-col justify-center">
                    <p className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mb-1">Updated At</p>
                    <p className="text-xs font-bold text-slate-700">{new Date(camp.updatedAt as string).toLocaleDateString()} {new Date(camp.updatedAt as string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-1 pt-3 border-t border-slate-100">
                  <span className="text-xs font-bold text-slate-500">Connected Leads</span>
                  <button
                    onClick={() => openConnectedLeadsModal(camp)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition-colors shadow-sm"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {camp._count?.leads || 0}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop View (Table) */}
        <div className="hidden md:block overflow-x-auto min-h-[300px] w-full pb-32" style={{ WebkitOverflowScrolling: 'touch' }}>
          <table className="w-full text-left" style={{ minWidth: '700px' }}>
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-white">
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Campaign Name</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Target Segment</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Type</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Status</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider text-center">Connected Leads</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider text-left">Dates</th>
                <th className="py-4 px-6 text-[11px] font-bold text-[#64748B] uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr><td colSpan={5} className="py-8 text-center text-[#64748B]">Loading campaigns...</td></tr>
              ) : filteredCampaigns.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-[#64748B]">No campaigns found.</td></tr>
              ) : (
                filteredCampaigns.map((camp) => (
                  <tr key={camp.id} className="group hover:bg-[#F8FAFC] transition-colors relative">
                    <td className="py-4 px-6">
                      <div
                        className="flex items-center gap-3 cursor-pointer group-hover:text-primary transition-colors"
                        onClick={() => {
                          setSelectedCampaignForDrawer(camp);
                          setIsDrawerOpen(true);
                        }}
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-100 transition-colors">
                          <Megaphone className="h-5 w-5" />
                        </div>
                        <div className="max-w-[220px]">
                          <p className="text-sm font-semibold text-[#0F172A] group-hover:text-indigo-600 transition-colors line-clamp-2" title={camp.name}>{camp.name}</p>
                          <p className="text-[11px] text-slate-400 font-medium group-hover:text-indigo-500 mt-1">View Details & Stats →</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6 align-middle">
                      <div className="flex flex-wrap gap-1 max-w-[180px]">
                        {camp.segments && camp.segments.length > 0
                          ? camp.segments.map(s => <span key={s.id} className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">{s.name}</span>)
                          : <span className="text-[11px] font-medium text-slate-500">Manual Selection</span>}
                      </div>
                    </td>
                    <td className="py-4 px-6 align-middle"><span className="text-xs font-semibold text-slate-700">{camp.type}</span></td>
                    <td className="py-4 px-6 align-middle">
                      <select
                        value={camp.status}
                        onChange={async (e) => {
                          const newStatus = e.target.value;
                          try {
                            await campaignService.updateCampaign(camp.id as number, { status: newStatus });
                            toast.success(`Status updated to ${newStatus}`);
                            fetchCampaigns();
                          } catch {
                            toast.error('Failed to update status');
                          }
                        }}
                        className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-bold border outline-none ${
                          camp.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : camp.status === 'PAUSED'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        <option value="DRAFT">DRAFT</option>
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="PAUSED">PAUSED</option>
                        <option value="COMPLETED">COMPLETED</option>
                      </select>
                    </td>
                    <td className="py-4 px-6 align-middle text-center">
                      <button
                        onClick={() => openConnectedLeadsModal(camp)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 transition-colors"
                      >
                        <Users className="w-3.5 h-3.5" />
                        {camp._count?.leads || 0}
                      </button>
                    </td>
                    <td className="py-4 px-6 align-middle whitespace-nowrap text-left">
                      <div className="flex flex-col gap-1">
                        <div className="text-[11px]">
                          <span className="text-slate-400 mr-1">Created:</span>
                          <span className="font-medium text-slate-700">{new Date(camp.createdAt as string).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, {new Date(camp.createdAt as string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <div className="text-[11px]">
                          <span className="text-slate-400 mr-1">Updated:</span>
                          <span className="font-medium text-slate-700">{new Date(camp.updatedAt as string).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, {new Date(camp.updatedAt as string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-right relative">
                      <button
                        onClick={() => setOpenMenuId(openMenuId === camp.id ? null : camp.id)}
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>

                      {openMenuId === camp.id && (
                        <div className="absolute right-8 top-10 z-50 w-48 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
                          {isAdmin && (
                            <button onClick={() => toggleCampaignStatus(camp)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 border-b border-slate-100">
                              <div className={`h-2 w-2 rounded-full ${camp.status === 'ACTIVE' ? 'bg-amber-500' : 'bg-emerald-500'}`}></div>
                              {camp.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                          <button onClick={() => navigate(`/campaigns/${camp.id}/edit`)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                            <Edit2 className="h-4 w-4" /> Edit
                          </button>
                          <button onClick={() => { setOpenMenuId(null); openAuditLogsModal(camp.id as number); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                            <ClipboardList className="h-4 w-4" /> View Logs
                          </button>
                          <button onClick={() => handleDelete(camp.id as number)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 border-t border-slate-100">
                            <Trash2 className="h-4 w-4" /> Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Connect Leads Modal */}
      {isLeadsModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl border border-[#E2E8F0] bg-white rounded-xl shadow-2xl p-6 relative max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4 mb-4">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A]">Connect Leads to Campaign</h2>
                <p className="text-xs text-slate-500">Target Campaign: <strong className="text-primary">{currentCampaign.name}</strong></p>
              </div>
              <button onClick={() => setIsLeadsModalOpen(false)} className="rounded-lg p-1 text-[#64748B] hover:bg-[#F8FAFC]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <div className="relative flex-1">
                <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  placeholder="Search leads by name, email, phone..."
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  className="input-base !pl-9"
                />
              </div>
              <select
                value={modalSalesStage}
                onChange={(e) => setModalSalesStage(e.target.value)}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-sm font-semibold text-slate-700 outline-none focus:border-primary"
              >
                <option value="">All Stages</option>
                <option value="New">New</option>
                <option value="Contacted">Contacted</option>
                <option value="Qualified">Qualified</option>
                <option value="Converted">Converted</option>
                <option value="Lost">Lost</option>
              </select>
            </div>

            <div className="flex-1 overflow-y-auto mb-4 border rounded-lg border-slate-200">
              {leadsLoading ? (
                <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
              ) : availableLeads.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">No available leads to add.</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 sticky top-0 border-b">
                    <tr>
                      <th className="px-4 py-3"><input type="checkbox" onChange={(e) => {
                        if (e.target.checked) setSelectedLeadIds(new Set(availableLeads.map(l => l.id)));
                        else setSelectedLeadIds(new Set());
                      }} /></th>
                      <th className="px-4 py-3 font-semibold text-slate-700">Name</th>
                      <th className="px-4 py-3 font-semibold text-slate-700">Email</th>
                      <th className="px-4 py-3 font-semibold text-slate-700">Sales Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {availableLeads.map(lead => (
                      <tr key={lead.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => toggleLeadSelection(lead.id)}>
                        <td className="px-4 py-3"><input type="checkbox" checked={selectedLeadIds.has(lead.id)} readOnly /></td>
                        <td className="px-4 py-3 font-medium text-slate-800">{lead.name}</td>
                        <td className="px-4 py-3 text-slate-500">{lead.email || '-'}</td>
                        <td className="px-4 py-3">
                          <span className="inline-block bg-slate-100 px-2 py-0.5 rounded text-xs font-semibold text-slate-600">{lead.salesStage}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="pt-4 flex items-center justify-between border-t border-[#E2E8F0]">
              <span className="text-sm font-semibold text-slate-600">{selectedLeadIds.size} leads selected</span>
              <div className="flex gap-3">
                <button onClick={() => setIsLeadsModalOpen(false)} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button>
                <button onClick={handleAddLeads} disabled={selectedLeadIds.size === 0} className="rounded-lg bg-primary px-6 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  Add Selected Leads
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Engine Info Modal */}
      {isEngineInfoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl animate-fade-in">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] p-6">
              <h3 className="text-lg font-bold text-[#0F172A] flex items-center gap-2">
                <Settings className="h-5 w-5 text-indigo-500" />
                How the Campaign Engine Works
              </h3>
              <div className="flex items-center gap-4">
                <div className="flex items-center bg-slate-100 rounded-lg p-1 border border-slate-200">
                  <button
                    onClick={() => setInfoLanguage('en')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${infoLanguage === 'en' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    English
                  </button>
                  <button
                    onClick={() => setInfoLanguage('hi')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${infoLanguage === 'hi' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    Hindi
                  </button>
                </div>
                <button onClick={() => setIsEngineInfoModalOpen(false)} className="text-[#64748B] hover:text-[#0F172A] transition-colors">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-6 text-sm text-slate-600 max-h-[60vh] overflow-y-auto">
              {infoLanguage === 'en' ? (
                <div className="space-y-4 animate-fade-in">
                  <p>The <strong>Campaign Engine</strong> is an autonomous background worker that powers all outbound communication in AlgoConnect.</p>
                  <ul className="list-disc pl-5 space-y-2">
                    <li><strong>Background Processing:</strong> It runs automatically every minute, scanning for campaigns with an <span className="font-semibold text-emerald-600">ACTIVE</span> status.</li>
                    <li><strong>Throttling:</strong> It dispatches max 50 messages/minute/campaign to prevent spamming.</li>
                    <li><strong>Compliance:</strong> It automatically checks DND and Opt-Out rules before sending.</li>
                    <li><strong>Master Switch:</strong> Pausing the engine instantly halts ALL outgoing messages globally.</li>
                  </ul>
                </div>
              ) : (
                <div className="space-y-4 animate-fade-in">
                  <p><strong>Campaign Engine</strong> AlgoConnect ka apna khud ka background robot (worker) hai jo saare messages bhejta hai.</p>
                  <ul className="list-disc pl-5 space-y-2">
                    <li><strong>Background Processing:</strong> Ye robot har 1 minute baad check karta hai ki kya koi campaign <span className="font-semibold text-emerald-600">ACTIVE</span> hai? Agar haan, toh wo apne aap messages bhejna shuru kar deta hai.</li>
                    <li><strong>Throttling (Speed Control):</strong> Ye ek sath hazaron message bhejkar spam nahi karta. Ek minute me sirf 50 leads ko messages bheje jate hain.</li>
                    <li><strong>Compliance (Rules):</strong> Kisi ko message bhejne se pehle ye check karta hai ki usne DND (Do Not Disturb) toh on nahi kiya. Agar haan, toh ye us lead ko skip kar dega.</li>
                    <li><strong>Master Switch:</strong> Agar aap ise PAUSE kar dete hain, toh poore system me ek bhi message nahi jayega, chahe campaign ACTIVE hi kyun na ho.</li>
                  </ul>
                </div>
              )}
            </div>
            <div className="border-t border-[#E2E8F0] bg-slate-50 p-6 rounded-b-2xl flex justify-end">
              <button onClick={() => setIsEngineInfoModalOpen(false)} className="btn-primary">
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Connected Leads Modal (redesigned) */}
      {isConnectedLeadsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-6xl max-h-[88vh] flex flex-col animate-scale-up overflow-hidden">

            {/* Header */}
            <div className="px-6 pt-5 pb-4 border-b border-slate-100">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-800 truncate">Connected Leads</h2>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <p className="text-sm text-slate-500 truncate">{currentCampaign?.name}</p>
                    {campaignRuns.length > 0 && (
                      <select
                        value={selectedRunId || ''}
                        onChange={(e) => loadRunData(Number(e.target.value))}
                        disabled={connectedLeadsLoading}
                        className="text-xs bg-slate-50 border border-slate-200 rounded-md px-2 py-1 outline-none focus:border-indigo-500 font-semibold text-indigo-700 cursor-pointer shrink-0"
                      >
                        {[...campaignRuns]
                          .sort((a, b) => b.runNumber - a.runNumber)
                          .map(run => (
                            <option key={run.id} value={run.id}>
                              Run {run.runNumber} · {new Date(run.createdAt).toLocaleDateString()}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!(connectedStatusCounts['PENDING'] > 0 || connectedStatusCounts['QUEUED'] > 0) && (
                    <button
                      onClick={handleResend}
                      disabled={isResending || connectedLeadsLoading}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      {isResending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Resend to Non-repliers
                    </button>
                  )}
                  <button onClick={() => setIsConnectedLeadsModalOpen(false)} className="p-2 text-slate-400 hover:bg-slate-100 rounded-full transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Compact stat strip — replaces old pill wall + status dropdown */}
              {!connectedLeadsLoading && connectedLeads.length > 0 && (
                <div className="flex gap-1.5 mt-4 overflow-x-auto pb-1 -mx-1 px-1">
                  {STAT_CHIPS.map((s) => {
                    const count = s.key === 'ALL' ? connectedLeads.length : (connectedStatusCounts[s.key] || 0);
                    const active = connectedStatusFilter === s.key;
                    return (
                      <button
                        key={s.key}
                        onClick={() => setConnectedStatusFilter(s.key)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : s.dot}`} />
                        {s.label}
                        <span className={`text-[10px] font-extrabold ${active ? 'text-white/80' : 'text-slate-400'}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Search + segment filter (status handled above) */}
            <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={connectedSearch}
                  onChange={(e) => setConnectedSearch(e.target.value)}
                  placeholder="Search by name, email, phone..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none"
                />
              </div>
              <select
                value={connectedSegmentFilter}
                onChange={(e) => setConnectedSegmentFilter(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-medium text-slate-700 outline-none focus:border-primary"
              >
                <option value="ALL">All Segments ({uniqueConnectedSegments.length})</option>
                {uniqueConnectedSegments.map((seg) => <option key={seg} value={seg}>{seg}</option>)}
              </select>
              {(connectedSearch || connectedStatusFilter !== 'ALL' || connectedSegmentFilter !== 'ALL') && (
                <button
                  onClick={() => { setConnectedSearch(''); setConnectedStatusFilter('ALL'); setConnectedSegmentFilter('ALL'); }}
                  className="px-3 py-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition-colors shrink-0"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Table */}
            <div className="flex-1 overflow-y-auto">
              {connectedLeadsLoading ? (
                <div className="py-16 flex justify-center text-slate-500"><Loader2 className="w-7 h-7 animate-spin text-primary" /></div>
              ) : connectedLeads.length === 0 ? (
                <div className="py-16 text-center text-slate-500 font-medium">No leads connected to this campaign.</div>
              ) : filteredConnectedLeads.length === 0 ? (
                <div className="py-16 text-center text-slate-500 font-medium bg-slate-50 mx-6 mt-4 rounded-xl border border-slate-200">
                  No matching leads found for applied search/filter criteria.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide w-10 text-center">#</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Name</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Segment</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Contact</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Status</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Send Time</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide">Open Time</th>
                      <th className="py-2.5 px-4 text-[11px] font-bold text-slate-500 uppercase tracking-wide text-right">Reply</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedConnectedLeads.map((lead, index) => {
                      const segList: string[] = lead.segments && lead.segments.length > 0
                        ? lead.segments
                        : (lead.segmentDisplay ? lead.segmentDisplay.split(', ') : ['Manual Selection']);
                      const rowNumber = (connectedPage - 1) * CONNECTED_PAGE_SIZE + index + 1;
                      return (
                        <tr key={lead.id} className="hover:bg-slate-50/80 transition-colors group">
                          <td className="py-2.5 px-4 text-xs font-semibold text-slate-400 text-center">{rowNumber}</td>
                          <td className="py-2.5 px-4 font-semibold text-slate-800 max-w-[220px] truncate" title={lead.name}>
                            {lead.name}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex flex-wrap gap-1 max-w-[180px]">
                              {segList.map((segName: string, idx: number) => (
                                <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-purple-50 text-purple-700 border border-purple-200">
                                  {segName}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            <div className="truncate max-w-[180px]" title={lead.email || ''}>{lead.email || '—'}</div>
                            <div className="text-xs text-slate-400">{lead.phone || '—'}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex flex-col items-start gap-0.5">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide ${STATUS_STYLES[lead.status] || 'bg-slate-100 text-slate-600'}`}>
                                {lead.status}
                              </span>
                              {(lead.status === 'FAILED' || lead.status === 'BOUNCED') && lead.failureReason && (
                                <span className="text-[10px] text-rose-500 font-medium max-w-[150px] leading-tight">
                                  {lead.failureReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs font-medium text-blue-600 whitespace-nowrap">
                            {lead.sentAt
                              ? new Date(lead.sentAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                              : lead.lastInteractionAt
                                ? new Date(lead.lastInteractionAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                                : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-xs font-medium text-purple-600 whitespace-nowrap">
                            {lead.openedAt
                              ? new Date(lead.openedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                              : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {lead.status === 'REPLIED' && lead.latestReply && (
                              <button
                                onClick={() => {
                                  setCurrentReply(lead.latestReply);
                                  setReplyModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 transition-colors"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                View Reply
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer: count + pagination */}
            <div className="px-6 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 shrink-0">
              <span>
                Showing{' '}
                <strong className="text-slate-700">
                  {filteredConnectedLeads.length === 0 ? 0 : (connectedPage - 1) * CONNECTED_PAGE_SIZE + 1}
                  –{Math.min(connectedPage * CONNECTED_PAGE_SIZE, filteredConnectedLeads.length)}
                </strong>{' '}
                of <strong className="text-slate-700">{filteredConnectedLeads.length}</strong>
                {filteredConnectedLeads.length !== connectedLeads.length && (
                  <span className="text-slate-400"> (filtered from {connectedLeads.length})</span>
                )}
              </span>
              {connectedTotalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setConnectedPage(p => Math.max(1, p - 1))}
                    disabled={connectedPage === 1}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Prev
                  </button>
                  <span className="px-2 font-semibold text-slate-600">{connectedPage} / {connectedTotalPages}</span>
                  <button
                    onClick={() => setConnectedPage(p => Math.min(connectedTotalPages, p + 1))}
                    disabled={connectedPage === connectedTotalPages}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* View Reply Modal */}
      {replyModalOpen && currentReply && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col animate-scale-up">
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Mail className="w-5 h-5 text-emerald-500" />
                Reply from Client
              </h2>
              <button onClick={() => setReplyModalOpen(false)} className="p-2 text-slate-400 hover:bg-slate-100 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto bg-slate-50">
              <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm mb-4">
                <div className="text-sm text-slate-500 mb-1">From: <span className="font-medium text-slate-800">{currentReply.fromEmail}</span></div>
                <div className="text-sm text-slate-500 mb-3">Subject: <span className="font-medium text-slate-800">{currentReply.subject || 'No Subject'}</span></div>
                <div className="text-sm text-slate-500 border-b border-slate-100 pb-2 mb-3">Date: {new Date(currentReply.receivedAt).toLocaleString()}</div>

                <div className="text-slate-700 whitespace-pre-wrap text-sm leading-relaxed font-sans">
                  {(() => {
                    const body = currentReply.body || '';
                    const wroteRegex = /\nOn\s+.*?\bwrote:/is;
                    const origMsgRegex = /-{5,}\s*Original Message\s*-{5,}/is;
                    const fromRegex = /\nFrom:\s+/i;

                    let cleanBody = body;
                    if (wroteRegex.test(cleanBody)) cleanBody = cleanBody.split(wroteRegex)[0];
                    if (origMsgRegex.test(cleanBody)) cleanBody = cleanBody.split(origMsgRegex)[0];
                    if (fromRegex.test(cleanBody)) cleanBody = cleanBody.split(fromRegex)[0];

                    // Remove trailing lines that just have > or whitespace
                    cleanBody = cleanBody.replace(/(\n>\s*)+$/s, '');

                    return cleanBody.trim() || body.trim();
                  })()}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedCampaignForDrawer && (
        <Campaign360Drawer
          campaign={selectedCampaignForDrawer}
          isOpen={isDrawerOpen}
          onClose={() => {
            setIsDrawerOpen(false);
            setSelectedCampaignForDrawer(null);
          }}
        />
      )}

      {/* Engine Logs Modal */}
      {isEngineLogsModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col animate-scale-up">
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <List className="w-5 h-5 text-primary" />
                Campaign Engine Logs
              </h2>
              <button onClick={() => setIsEngineLogsModalOpen(false)} className="p-2 text-slate-400 hover:bg-slate-100 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto bg-slate-50 flex-1">
              {engineLogsLoading ? (
                <div className="py-12 flex justify-center text-slate-500">
                  <Loader2 className="w-8 h-8 animate-spin text-primary" />
                </div>
              ) : engineLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-500 font-medium">No engine logs available.</div>
              ) : (
                <div className="space-y-4">
                  {engineLogs.map((log) => (
                    <div key={log.id} className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm flex items-start gap-4">
                      <div className={`p-2 rounded-full ${log.action === 'ENGINE_STARTED' ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'}`}>
                        <List className="w-4 h-4" />
                      </div>
                      <div className="flex-1">
                        <div className="flex justify-between items-start mb-1">
                          <h4 className="font-bold text-slate-800 text-sm">{log.action === 'ENGINE_STARTED' ? 'Engine Started' : 'Engine Stopped'}</h4>
                          <span className="text-xs text-slate-500">{new Date(log.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="text-sm text-slate-600">{log.details}</p>
                        {log.user && (
                          <div className="text-xs text-slate-500 mt-2 flex items-center gap-1.5">
                            <span className="font-medium text-slate-700">{log.user.name}</span>
                            <span className="text-slate-400">({log.user.email})</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 border-t border-slate-100 flex justify-end">
              <button onClick={() => setIsEngineLogsModalOpen(false)} className="btn-secondary">Close</button>
            </div>
          </div>
        </div>
      )}
      {/* Audit Logs Modal */}
      {isAuditLogsModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl border border-[#E2E8F0] bg-white rounded-xl shadow-2xl p-6 relative max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4 mb-4">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A]">Campaign Audit Logs</h2>
                <p className="text-xs text-slate-500">History of changes and actions</p>
              </div>
              <button onClick={() => setIsAuditLogsModalOpen(false)} className="rounded-lg p-1 text-[#64748B] hover:bg-[#F8FAFC]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-[300px]">
              {auditLogsLoading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="text-center py-10 text-[#64748B] text-sm">No logs found for this campaign.</div>
              ) : (
                <div className="space-y-4">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="p-3 bg-slate-50 rounded-lg border border-slate-100 flex flex-col gap-1">
                      <div className="flex justify-between items-start">
                        <span className="text-xs font-bold text-slate-700">{log.action}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(log.createdAt).toLocaleDateString()} {new Date(log.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{log.details}</p>
                      {log.user && (
                        <p className="text-[10px] text-slate-500 mt-1">By: {log.user.name}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteCampaignId !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
          onClick={() => !deletingCampaign && setDeleteCampaignId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 border border-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Campaign?</h3>
                <p className="text-sm text-slate-500 mt-1">
                  Are you sure you want to delete this campaign? This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteCampaignId(null)}
                disabled={deletingCampaign}
                className="btn-secondary !h-[38px] !min-h-[38px] !px-4 !py-0 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteCampaign}
                disabled={deletingCampaign}
                className="btn-danger !h-[38px] !min-h-[38px] !px-4 !py-0 text-sm"
              >
                {deletingCampaign ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};