import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import { apiClient } from '../services/apiClient';
import {
  Plus,
  Upload,
  Download,
  Search,
  MoreVertical,
  X,
  Sparkles,
  Edit2,
  Trash2,
  PhoneCall,
  CheckCircle2,
  Loader2,
  AlertCircle,
  RefreshCw,
  Eye,
  User as UserIcon,
  MapPin,
  Building2,
  Link,
  Briefcase,
  Activity,
  LayoutGrid,
  KanbanSquare,
  Save,
  Bookmark,
  ChevronDown,
  Filter,
  Globe
} from 'lucide-react';
import toast from 'react-hot-toast';
import { leadsService } from '../services/leads.service';
import type { Lead } from '../services/leads.service';
import { usersService } from '../services/users.service';
import type { User } from '../services/users.service';
import { Lead360Drawer } from '../components/Lead360Drawer';
import { DirectMailModal } from '../components/DirectMailModal';
import { LeadsBoard } from '../components/LeadsBoard';

const hasValue = (val: any): boolean => {
  if (val === undefined || val === null) return false;
  const str = String(val).trim();
  return str !== '' && str.toLowerCase() !== 'null';
};

const SEBI_LEAD_TYPES = [
  'AIF',
  'SB - Equity',
  'SB - Equity Derivative',
  'SB - Currency Derivative',
  'SB - Interest Rate Derivative',
  'SB - Debt',
  'SB - Commodity Derivative',
  'MF',
];

// Compute a deterministic lead score based on status components and data completeness
const getLeadScore = (lead: Lead): number => {
  let score = 0;

  // --- PART 1: STATUS COMPONENTS (Max 60 points) ---

  // 1. Sales Stage component (Max 20 points)
  switch (lead.salesStage) {
    case 'Client Won':
      score += 20;
      break;
    case 'Negotiation':
      score += 17;
      break;
    case 'Follow-up':
      score += 15;
      break;
    case 'Qualified':
      score += 12;
      break;
    case 'Contacted':
      score += 8;
      break;
    case 'New':
      score += 5;
      break;
    case 'Client Lost':
    case 'Do Not Contact':
      score += 0;
      break;
    default:
      score += 3;
  }

  // 2. Verification Status component (Max 15 points)
  switch (lead.verificationStatus) {
    case 'Active':
      score += 15;
      break;
    case 'Imported':
    case 'Enrichment Pending':
    case 'Unverified':
      score += 8;
      break;
    case 'Likely Inactive':
      score += 2;
      break;
    case 'Duplicate':
      score -= 15;
      break;
  }

  // 3. Engagement Status component (Max 15 points)
  switch (lead.engagementStatus) {
    case 'Demo Requested':
      score += 15;
      break;
    case 'Replied':
      score += 13;
      break;
    case 'Clicked':
      score += 11;
      break;
    case 'Opened':
      score += 8;
      break;
    case 'Delivered':
      score += 5;
      break;
    case 'Sent':
      score += 3;
      break;
    case 'Not Engaged':
    default:
      score += 0;
  }

  // 4. Consent Status component (Max 10 points)
  switch (lead.consentStatus) {
    case 'Opted In':
      score += 10;
      break;
    case 'Implied B2B':
      score += 7;
      break;
    case 'Unknown':
      score += 3;
      break;
    case 'Opted Out':
      score -= 15;
      break;
  }

  // --- PART 2: DATA COMPLETENESS & RICHNESS (Max 46 points) ---

  // 5. Contact Completeness (Max 8 points)
  if (hasValue(lead.email)) score += 3;
  if (hasValue(lead.email2)) score += 1;
  if (hasValue(lead.phone)) score += 3;
  if (hasValue(lead.phone2)) score += 1;

  // 6. Registration & Business Info (Max 10 points)
  if (hasValue(lead.registrationNo)) score += 5;
  if (hasValue(lead.type) && lead.type.toLowerCase() !== 'manual') score += 3;
  if (hasValue(lead.contactPerson)) score += 2;

  // 7. Location Info (Max 6 points)
  if (hasValue(lead.address)) score += 2;
  if (hasValue(lead.city)) score += 2;
  if (hasValue(lead.state)) score += 2;

  // 8. Online Presence (Max 8 points)
  if (hasValue(lead.website)) score += 4;
  if (hasValue(lead.logoUrl)) score += 2;
  if (hasValue(lead.linkedin) || hasValue(lead.facebook) || hasValue(lead.twitter)) score += 2;

  // 9. Enrichment Content (Max 14 points)
  if (lead.isEnriched) score += 3;
  if (hasValue(lead.servicesSummary)) score += 3;
  if (hasValue(lead.productsOffered)) score += 2;
  if (hasValue(lead.enrichmentNotes)) score += 2;
  if (lead.sellsAlgoTrading === 'Yes') score += 2;
  if (hasValue(lead.brokerPartner)) score += 2;

  // Clamp the score between 0 and 100
  return Math.max(0, Math.min(100, score));
};

// Small helper to color the sales-stage badge/select consistently everywhere
const stageColorClasses = (stage?: string) => {
  if (['Client Won', 'Qualified'].includes(stage || '')) return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 hover:bg-emerald-100';
  if (['Negotiation'].includes(stage || '')) return 'bg-purple-50 text-purple-700 ring-purple-600/20 hover:bg-purple-100';
  if (['Contacted', 'Follow-up'].includes(stage || '')) return 'bg-blue-50 text-blue-700 ring-blue-600/20 hover:bg-blue-100';
  if (['Client Lost', 'Do Not Contact'].includes(stage || '')) return 'bg-red-50 text-red-700 ring-red-600/20 hover:bg-red-100';
  return 'bg-slate-50 text-slate-700 ring-slate-600/20 hover:bg-slate-100';
};

const SALES_STAGES = ['New', 'Contacted', 'Qualified', 'Follow-up', 'Negotiation', 'Client Won', 'Client Lost', 'Do Not Contact'];

const ALL_EXPORT_COLUMNS = [
  'S.No',
  'ID',
  'Name',
  'Email',
  'Phone',
  'City',
  'Email 2',
  'Phone 2',
  'State',
  'Type',
  'Source',
  'Sales Stage',
  'Status',
  'Sells Algo Trading',
  'Exchange Name',
  'Other Listings',
  'Assigned To',
  'Registration No',
  'Website',
  'Follow Up Date',
  'Created At',
] as const;

const DEFAULT_EXPORT_COLUMNS: string[] = ALL_EXPORT_COLUMNS.slice(0, 6);

const EXPORT_COLUMNS_STORAGE_KEY = 'leads_export_columns';

export const Leads: React.FC = () => {
  const [isExporting, setIsExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedExportColumns, setSelectedExportColumns] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(EXPORT_COLUMNS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((c) => (ALL_EXPORT_COLUMNS as readonly string[]).includes(c));
          if (valid.length > 0) return valid;
        }
      }
    } catch {
      // ignore localStorage errors
    }
    return DEFAULT_EXPORT_COLUMNS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(EXPORT_COLUMNS_STORAGE_KEY, JSON.stringify(selectedExportColumns));
    } catch {
      // ignore localStorage errors
    }
  }, [selectedExportColumns]);

  const handleExport = async () => {
    try {
      setIsExporting(true);
      const baseParams = {
        search: searchQuery || undefined,
        unifiedStatus: unifiedStatusFilter !== 'All' ? unifiedStatusFilter : undefined,
        state: stateFilter !== 'All' ? stateFilter : undefined,
        city: cityFilter !== 'All' ? cityFilter : undefined,
        type: typeFilter !== 'All' ? typeFilter : undefined,
        sellsAlgoTrading: algoTradingFilter !== 'All' ? algoTradingFilter : undefined,
        exchangeName: exchangeNameFilter !== 'All' ? exchangeNameFilter : undefined,
        otherListings: otherListingsFilter !== 'All' ? otherListingsFilter : undefined,
        campaignStatus: campaignStatusFilter !== 'All' ? campaignStatusFilter : undefined,
        dataFilter: dataFilter !== 'All' ? dataFilter : undefined,
        sortBy: scoreSort !== 'none' ? 'leadScore' : undefined,
        order: scoreSort !== 'none' ? scoreSort : undefined,
      };

      const batchLimit = 5000;
      let currentPage = 1;
      let totalPagesToFetch = 1;
      const fetchedLeads: any[] = [];

      while (currentPage <= totalPagesToFetch) {
        const res: any = await leadsService.getLeads({
          ...baseParams,
          page: currentPage,
          limit: batchLimit,
        });
        const batch = res?.data || res?.leads || [];
        if (batch.length === 0) break;
        fetchedLeads.push(...batch);
        totalPagesToFetch = res?.pagination?.totalPages ?? currentPage;
        currentPage += 1;
      }

      const allRows = fetchedLeads.map((l: any, idx: number) => ({
        'S.No': idx + 1,
        'ID': l.id ?? '',
        'Name': l.name || '',
        'Email': l.email || '',
        'Email 2': l.email2 || '',
        'Phone': l.phone || '',
        'Phone 2': l.phone2 || '',
        'City': l.city || '',
        'State': l.state || '',
        'Type': l.type || '',
        'Source': l.source || '',
        'Sales Stage': l.salesStage || '',
        'Status': l.status || '',
        'Sells Algo Trading': l.sellsAlgoTrading || '',
        'Exchange Name': l.exchangeName || '',
        'Other Listings': l.otherListings || '',
        'Assigned To': l.user?.name || 'Unassigned',
        'Registration No': l.registrationNo || '',
        'Website': l.website || '',
        'Follow Up Date': l.nextFollowUpAt ? new Date(l.nextFollowUpAt).toLocaleDateString('en-IN') : '',
        'Created At': l.createdAt ? new Date(l.createdAt).toLocaleDateString('en-IN') : '',
      }));

      if (allRows.length === 0) {
        alert('No leads found for the selected filters.');
        return;
      }

      const headers = ALL_EXPORT_COLUMNS.filter((col) => selectedExportColumns.includes(col));
      if (headers.length === 0) {
        alert('Please select at least one column to export.');
        return;
      }
      const rows = allRows;
      const escapeHtml = (val: any) =>
        String(val ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      const headerHtml = headers
        .map(
          (h) =>
            `<th style="background-color:#1E3A8A;color:#FFFFFF;font-family:Calibri,sans-serif;font-size:13pt;font-weight:bold;padding:10px 14px;border:1px solid #1E40AF;text-align:left;white-space:nowrap;${h === 'Phone' || h === 'Phone 2' ? 'min-width:160px;width:160px;' : ''}">${escapeHtml(h)}</th>`
        )
        .join('');

      const bodyHtml = rows
        .map((row: any, idx: number) => {
          const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
          const cells = headers
            .map((h) => {
              const isPhone = h === 'Phone' || h === 'Phone 2';
              const style = `background-color:${bg};color:#0F172A;font-family:Calibri,sans-serif;font-size:11pt;padding:7px 14px;border:1px solid #CBD5E1;white-space:nowrap;${isPhone ? 'min-width:160px;width:160px;mso-number-format:\\@;' : ''}`;
              return `<td style="${style}">${escapeHtml(row[h])}</td>`;
            })
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');

      const excelHtml = `
        <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
        <head><meta charset="UTF-8" /></head>
        <body>
          <table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
            <thead><tr>${headerHtml}</tr></thead>
            <tbody>${bodyHtml}</tbody>
          </table>
        </body>
        </html>
      `;

      const blob = new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute('download', `leads_export_${today}.xls`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
      alert('Failed to export leads. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams<{ id?: string }>();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<number[]>([]);
  const [viewMode, setViewMode] = useState<'grid' | 'board'>('grid');
  const [teamMembers, setTeamMembers] = useState<User[]>([]);
  const [savedViews, setSavedViews] = useState<{ name: string, filters: any }[]>(() => {
    const saved = localStorage.getItem('algoConnect_savedViews');
    return saved ? JSON.parse(saved) : [];
  });
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [showSavedViews, setShowSavedViews] = useState(false);

  // Rescrape Bounced Leads State
  const [isBulkScraping, setIsBulkScraping] = useState(false);

  const handleBulkScrape = async () => {
    setIsBulkScraping(true);
    try {
      const res: any = await apiClient.post(
        '/leads/bulk-find-websites',
        {
          leadIds: selectedLeadIds.length > 0 ? selectedLeadIds : undefined,
          filters: selectedLeadIds.length === 0 ? {
            search: searchQuery || undefined,
            state: stateFilter !== 'All' ? stateFilter : undefined,
            city: cityFilter !== 'All' ? cityFilter : undefined,
            type: typeFilter !== 'All' ? typeFilter : undefined,
            status: unifiedStatusFilter !== 'All' ? unifiedStatusFilter : undefined,
          } : undefined,
        },
        { timeout: 300000 }
      );
      const data = res?.data?.data ?? res?.data ?? res;
      toast.success(data?.message || 'Scraping started/completed for unscraped leads!');
      fetchLeads();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to scrape leads');
    } finally {
      setIsBulkScraping(false);
    }
  };
  const [isRescraping, setIsRescraping] = useState(false);
  const [rescrapeReport, setRescrapeReport] = useState<{
    isOpen: boolean;
    data: {
      totalBounced: number;
      rescrapedCount: number;
      newEmailsFoundCount: number;
      updatedLeads: Array<{
        id: number;
        name: string;
        oldEmail: string;
        newEmail: string;
        source: string;
      }>;
    } | null;
  }>({ isOpen: false, data: null });

  const handleRescrapeBounced = async () => {
    setIsRescraping(true);
    const toastId = toast.loading('Scraping Google & domain pages for bounced lead email alternatives...');
    try {
      const response: any = await leadsService.rescrapeBouncedLeads(selectedLeadIds.length > 0 ? selectedLeadIds : undefined);
      toast.dismiss(toastId);

      const reportData = response?.data || {
        totalBounced: response?.processedCount || 0,
        rescrapedCount: response?.processedCount || 0,
        newEmailsFoundCount: response?.updatedCount || 0,
        updatedLeads: (response?.updatedLeads || []).map((u: any) => ({
          id: u.id,
          name: u.name,
          oldEmail: u.oldEmail || u.bouncedEmail || 'N/A',
          newEmail: u.newEmail,
          source: u.source
        }))
      };

      if (reportData.newEmailsFoundCount > 0) {
        toast.success(`🎉 Found ${reportData.newEmailsFoundCount} new alternative email(s)!`);
      } else {
        toast.success('Rescrape process complete for bounced leads.');
      }
      setRescrapeReport({
        isOpen: true,
        data: reportData
      });
      await fetchLeads();
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err.response?.data?.message || err.message || 'Failed to rescrape bounced leads');
    } finally {
      setIsRescraping(false);
    }
  };



  // Fetch team members for bulk assign
  useEffect(() => {
    usersService.getUsers().then((res: any) => {
      setTeamMembers(res.data);
    }).catch((err: any) => console.error('Failed to load team members:', err));
  }, []);

  // Automatically fetch and open lead drawer if navigated to /leads/:id
  useEffect(() => {
    if (id) {
      const parsedId = parseInt(id);
      if (!isNaN(parsedId)) {
        // Try to find in existing leads first
        const existingLead = leads.find(l => l.id === parsedId);
        if (existingLead) {
          setSelectedLead(existingLead);
        } else {
          // If not in current page, fetch directly
          leadsService.getLeadById(parsedId).then(res => {
            setSelectedLead(res.data);
          }).catch(err => {
            console.error('Error fetching specific lead:', err);
            toast.error('Could not load lead details');
            navigate('/leads');
          });
        }
      }
    } else {
      setSelectedLead(null);
    }
  }, [id, leads, navigate]);

  const handleCloseDrawer = () => {
    setSelectedLead(null);
    if (id) {
      navigate('/leads');
    }
  };

  const [searchQuery, setSearchQuery] = useState('');

  const initialFilter = location.state?.unifiedStatus || 'All';
  const [unifiedStatusFilter, setUnifiedStatusFilter] = useState(initialFilter);
  const [typeFilter, setTypeFilter] = useState(location.state?.typeFilter || 'All');
  const [stateFilter, setStateFilter] = useState(location.state?.stateFilter || 'All');
  const [cityFilter, setCityFilter] = useState(location.state?.cityFilter || 'All');
  const [algoTradingFilter, setAlgoTradingFilter] = useState(location.state?.algoTradingFilter || 'All');
  const [exchangeNameFilter, setExchangeNameFilter] = useState(location.state?.exchangeNameFilter || 'All');
  const [otherListingsFilter, setOtherListingsFilter] = useState(location.state?.otherListingsFilter || 'All');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState(location.state?.campaignStatusFilter || 'All');
  const [dataFilter, setDataFilter] = useState(location.state?.dataFilter || 'All');

  // Sync state if navigation occurs (e.g. clicking dashboard cards again)
  useEffect(() => {
    if (location.state) {
      setUnifiedStatusFilter(location.state.unifiedStatus || 'All');
      setTypeFilter(location.state.typeFilter || 'All');
      setStateFilter(location.state.stateFilter || 'All');
      setCityFilter(location.state.cityFilter || 'All');
      setAlgoTradingFilter(location.state.algoTradingFilter || 'All');
      setExchangeNameFilter(location.state.exchangeNameFilter || 'All');
      setOtherListingsFilter(location.state.otherListingsFilter || 'All');
      setCampaignStatusFilter(location.state.campaignStatusFilter || 'All');
      setDataFilter(location.state.dataFilter || 'All');
    }
  }, [location.state]);
  const [filterOptions, setFilterOptions] = useState<{ states: string[], cities: string[], types: string[], exchanges: string[] }>({ states: [], cities: [], types: [], exchanges: [] });

  // Pagination State
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const PAGE_SIZE = 50;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scoreSort, setScoreSort] = useState<'none' | 'asc' | 'desc'>('desc');

  const loaderRef = useRef<HTMLDivElement | null>(null);

  // Load filter options
  useEffect(() => {
    leadsService.getFilterOptions(stateFilter !== 'All' ? stateFilter : undefined)
      .then(setFilterOptions)
      .catch(err => console.error('Error fetching filter options', err));
  }, [stateFilter]);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      const target = entries[0];
      if (target.isIntersecting && page < totalPages && !isLoading) {
        setPage(prev => prev + 1);
      }
    }, {
      root: null,
      rootMargin: '150px',
      threshold: 0.1
    });

    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }

    return () => {
      if (loaderRef.current) {
        observer.unobserve(loaderRef.current);
      }
    };
  }, [page, totalPages, isLoading]);

  // Row action menu (3-dot dropdown)
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  const [isMailModalOpen, setIsMailModalOpen] = useState(false);
  const [selectedLeadForMail, setSelectedLeadForMail] = useState<Lead | null>(null);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{ type: 'single'; lead: Lead } | { type: 'bulk'; count: number } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);

  // Close menu on scroll
  useEffect(() => {
    const handleScroll = () => setOpenMenuId(null);
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, []);

  // Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState<Partial<Lead>>({
    name: '',
    email: '',
    phone: '',
    salesStage: 'New',
    verificationStatus: 'Unverified',
    engagementStatus: 'Not Engaged',
    consentStatus: 'Unknown',
    type: 'Manual',
    registrationNo: '',
  });

  // Close the row action menu when clicking anywhere outside it
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenForm = (lead?: Lead) => {
    if (lead) {
      setFormData(lead);
    } else {
      setFormData({
        name: '',
        email: '',
        phone: '',
        salesStage: 'New',
        verificationStatus: 'Unverified',
        engagementStatus: 'Not Engaged',
        consentStatus: 'Unknown',
        type: 'Manual',
        registrationNo: '',
      });
    }
    setIsFormOpen(true);
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name) return toast.error('Name is required');
    setIsSubmitting(true);
    try {
      if (formData.id) {
        await leadsService.updateLead(formData.id, formData as any);
        toast.success('Lead updated successfully');
      } else {
        await leadsService.createLead(formData as any);
        toast.success('Lead created successfully');
      }
      setIsFormOpen(false);
      fetchLeads();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save lead');
    } finally {
      setIsSubmitting(false);
    }
  };

  const fetchLeads = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await leadsService.getLeads({
        page,
        limit: PAGE_SIZE,
        search: searchQuery || undefined,
        unifiedStatus: unifiedStatusFilter === 'All' ? undefined : unifiedStatusFilter,
        type: typeFilter === 'All' ? undefined : typeFilter,
        state: stateFilter === 'All' ? undefined : stateFilter,
        city: cityFilter === 'All' ? undefined : cityFilter,
        sellsAlgoTrading: algoTradingFilter === 'All' ? undefined : algoTradingFilter,
        exchangeName: exchangeNameFilter === 'All' ? undefined : exchangeNameFilter,
        otherListings: otherListingsFilter === 'All' ? undefined : otherListingsFilter,
        campaignStatus: campaignStatusFilter === 'All' ? undefined : campaignStatusFilter,
        dataFilter: dataFilter === 'All' ? undefined : dataFilter,
        sortBy: scoreSort !== 'none' ? 'leadScore' : undefined,
        order: scoreSort !== 'none' ? scoreSort : undefined
      });
      setLeads(prev => page === 1 ? response.data : [...prev, ...response.data]);
      if (response.pagination) {
        setTotalPages(response.pagination.totalPages);
        setTotalRecords(response.pagination.total);
      }
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'response' in err) {
        const axiosErr = err as { response?: { data?: { message?: string } } };
        setError(axiosErr.response?.data?.message || 'Failed to load leads.');
      } else {
        setError('Cannot connect to server. Please check your connection.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, searchQuery, unifiedStatusFilter, typeFilter, stateFilter, cityFilter, algoTradingFilter, exchangeNameFilter, otherListingsFilter, campaignStatusFilter, scoreSort, dataFilter]);

  // Reset to page 1 on search, filter or sort change
  useEffect(() => {
    setPage(1);
  }, [searchQuery, unifiedStatusFilter, typeFilter, stateFilter, cityFilter, algoTradingFilter, exchangeNameFilter, otherListingsFilter, campaignStatusFilter, scoreSort, dataFilter]);

  // Handle immediate page loading for scroll and debounced loading for search/filters
  useEffect(() => {
    if (page > 1) {
      fetchLeads();
      return;
    }

    const delay = setTimeout(() => {
      fetchLeads();
    }, 400);

    return () => clearTimeout(delay);
  }, [page, fetchLeads]);

  const handleRowClick = (lead: Lead) => {
    setSelectedLead(lead);
  };

  const handleDeleteLead = (lead: Lead) => {
    setOpenMenuId(null);
    setDeleteConfirmTarget({ type: 'single', lead });
  };

  const confirmDelete = async () => {
    if (!deleteConfirmTarget) return;
    setIsDeleting(true);
    try {
      if (deleteConfirmTarget.type === 'single') {
        await leadsService.deleteLead(deleteConfirmTarget.lead.id);
        toast.success('Lead deleted successfully');
      } else {
        await Promise.all(selectedLeadIds.map(id => leadsService.deleteLead(id)));
        toast.success('Leads deleted successfully');
        setSelectedLeadIds([]);
      }
      setDeleteConfirmTarget(null);
      await fetchLeads();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUpdateStatus = async (lead: Lead, salesStage: string) => {
    setOpenMenuId(null);
    try {
      await leadsService.updateLead(lead.id, { salesStage } as any);
      toast.success('Status updated successfully');
      await fetchLeads();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const rangeStart = totalRecords === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedLeadIds(leads.map(l => l.id));
    } else {
      setSelectedLeadIds([]);
    }
  };

  const handleSelectOne = (id: number) => {
    setSelectedLeadIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleBulkDelete = () => {
    setDeleteConfirmTarget({ type: 'bulk', count: selectedLeadIds.length });
  };

  const handleBulkAssign = async (userId: string) => {
    if (!userId) return;
    try {
      await Promise.all(selectedLeadIds.map(id => leadsService.updateLead(id, { userId: parseInt(userId) } as any)));
      toast.success('Leads assigned successfully');
      setSelectedLeadIds([]);
      fetchLeads();
    } catch (err: any) {
      toast.error('Failed to assign some leads');
    }
  };

  const handleSaveView = () => {
    const name = window.prompt('Enter a name for this view (e.g. Hot Mumbai Leads):');
    if (!name) return;
    const newView = {
      name,
      filters: { stateFilter, cityFilter, unifiedStatusFilter, typeFilter, dataFilter, algoTradingFilter, exchangeNameFilter, otherListingsFilter }
    };
    const newSavedViews = [...savedViews, newView];
    setSavedViews(newSavedViews);
    localStorage.setItem('algoConnect_savedViews', JSON.stringify(newSavedViews));
    toast.success('View saved successfully!');
  };

  const applyView = (filters: any) => {
    setStateFilter(filters.stateFilter || 'All');
    setCityFilter(filters.cityFilter || 'All');
    setUnifiedStatusFilter(filters.unifiedStatusFilter || 'All');
    setTypeFilter(filters.typeFilter || 'All');
    setDataFilter(filters.dataFilter || 'All');
    setAlgoTradingFilter(filters.algoTradingFilter || 'All');
    setExchangeNameFilter(filters.exchangeNameFilter || 'All');
    setOtherListingsFilter(filters.otherListingsFilter || 'All');
  };

  const deleteView = (name: string, e: any) => {
    e.stopPropagation();
    const newViews = savedViews.filter(v => v.name !== name);
    setSavedViews(newViews);
    localStorage.setItem('algoConnect_savedViews', JSON.stringify(newViews));
  };

  const hasActiveFilters = stateFilter !== 'All' || cityFilter !== 'All' || unifiedStatusFilter !== 'All' || typeFilter !== 'All' || dataFilter !== 'All' || algoTradingFilter !== 'All' || exchangeNameFilter !== 'All' || otherListingsFilter !== 'All' || campaignStatusFilter !== 'All';

  return (
    <div className="relative flex gap-6 pb-24 sm:pb-20">
      {/* Main List Section */}
      <div className="flex-1 space-y-4 sm:space-y-6 min-w-0">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-center sm:justify-between mb-1 sm:mb-2 px-1 sm:px-0">
          <div>
            <div className="flex items-center gap-2 sm:gap-3">
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-800">Leads</h1>
              <span className="text-[11px] sm:text-sm font-bold text-blue-600 bg-blue-50 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full border border-blue-100 shadow-sm">
                {totalRecords} Total
              </span>
            </div>
            <p className="hidden sm:block text-xs sm:text-sm text-slate-500 mt-1.5 font-medium">
              Manage, track, and score your inbound and outbound leads.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={handleBulkScrape}
              disabled={isBulkScraping}
              className="btn-secondary flex-1 sm:flex-none justify-center !px-3 sm:!px-4 text-xs sm:text-sm"
              title="Scrape websites, secondary emails & phones for unscraped leads"
            >
              {isBulkScraping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-amber-500" />}
              <span>{isBulkScraping ? 'Scraping...' : 'Scrape Leads'}</span>
            </button>
            <button
              onClick={() => navigate('/leads/import')}
              className="btn-secondary flex-1 sm:flex-none justify-center !px-3 sm:!px-4 text-xs sm:text-sm"
            >
              <Upload className="h-4 w-4" />
              <span>Import</span>
            </button>
            <button
              className="btn-secondary flex-1 sm:flex-none justify-center !px-3 sm:!px-4 text-xs sm:text-sm"
              disabled={isExporting}
              onClick={() => setShowExportModal(true)}
            >
              {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>{isExporting ? 'Exporting...' : 'Export'}</span>
            </button>
            <button
              onClick={() => handleOpenForm()}
              className="btn-primary flex-1 sm:flex-none justify-center !px-3 sm:!px-4 text-xs sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Add Lead</span>
            </button>
          </div>
        </div>

        {/* Filter Bar & Saved Views */}
        <div className="glass-panel rounded-2xl p-3 sm:p-4 shadow-sm flex flex-col gap-3 mx-1 sm:mx-0">
          {unifiedStatusFilter === 'BOUNCED' && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 border border-orange-200/80 rounded-xl p-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-orange-500 text-white rounded-lg shadow-sm">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-800">Showing Bounced Leads Filter</span>
                  <p className="text-[11px] text-slate-600 font-medium">Auto-search Google & web domains for secondary emails to recover these bounced leads.</p>
                </div>
              </div>
              <button
                onClick={handleRescrapeBounced}
                disabled={isRescraping}
                className="w-full sm:w-auto bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-extrabold text-xs px-4 py-2 rounded-xl shadow-sm hover:shadow-md transition-all flex items-center justify-center gap-2 shrink-0"
              >
                {isRescraping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                <span>{isRescraping ? 'Scraping...' : 'Scrap Bounced Leads'}</span>
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder="Search name, email, city..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-base !pl-10 !py-2.5 shadow-sm w-full"
              />
            </div>
            {savedViews.length > 0 && (
              <button
                onClick={() => setShowSavedViews(prev => !prev)}
                className={`flex items-center justify-center rounded-lg p-2.5 sm:p-2 transition-colors ${showSavedViews ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'} relative shrink-0`}
                title="Toggle Saved Views"
              >
                <Bookmark className="h-4 w-4" />
                <span className="absolute -top-1.5 -right-1.5 sm:-top-1 sm:-right-1 flex h-4 w-4 sm:h-3 sm:w-3 items-center justify-center rounded-full bg-indigo-500 text-[10px] sm:text-[9px] font-bold text-white">
                  {savedViews.length}
                </span>
              </button>
            )}
            <button
              onClick={() => setShowMobileFilters(prev => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 sm:py-2 text-xs font-bold shrink-0 transition-colors ${showMobileFilters || hasActiveFilters ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600'
                }`}
            >
              <Filter className="h-3.5 w-3.5" />
              Filters {hasActiveFilters && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />}
            </button>
            <div className="hidden sm:flex items-center rounded-lg bg-slate-100 p-1 shrink-0">
              <button
                onClick={() => setViewMode('grid')}
                className={`flex items-center justify-center rounded-md p-1.5 transition-colors ${viewMode === 'grid' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                title="List View"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode('board')}
                className={`flex items-center justify-center rounded-md p-1.5 transition-colors ${viewMode === 'board' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                title="Board View"
              >
                <KanbanSquare className="h-4 w-4" />
              </button>
            </div>
          </div>

          {showMobileFilters && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 w-full mt-2 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 w-full">
                <div className="relative w-full sm:w-auto">
                  <select
                    value={stateFilter}
                    onChange={(e) => {
                      setStateFilter(e.target.value);
                      setCityFilter('All'); // Reset city when state changes
                    }}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All States</option>
                    {filterOptions.states.map(state => (
                      <option key={state} value={state}>{state}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Cities</option>
                    {filterOptions.cities.map(city => (
                      <option key={city} value={city}>{city}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Types</option>
                    <option value="Manual">Manual</option>
                    <option value="Investment Advisor (IA)">Investment Advisor (IA)</option>
                    <option value="Sub Broker">Sub Broker</option>
                    <option value="Research Analyst (RA)">Research Analyst (RA)</option>
                    <option value="Stock Broker">Stock Broker</option>
                    {SEBI_LEAD_TYPES.map((type) => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={unifiedStatusFilter}
                    onChange={(e) => setUnifiedStatusFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Statuses</option>

                    <option value="IMPORTED">Imported</option>
                    <option value="UNVERIFIED">Unverified</option>
                    <option value="NEW">New (Verified)</option>
                    <option value="CONTACTED_OR_FOLLOW_UP">Contacted / Follow-up</option>
                    <option value="CONTACTED">Contacted (Only)</option>
                    <option value="FOLLOW_UP">Follow-up (Only)</option>
                    <option value="OVERDUE">Overdue Follow-Up</option>
                    <option value="ENGAGED">Engaged</option>
                    <option value="QUALIFIED">Qualified</option>
                    <option value="NEGOTIATION">Negotiation</option>
                    <option value="WON">Client Won</option>
                    <option value="LOST">Client Lost</option>
                    <option value="DNC">Do Not Contact</option>
                    <option value="INVALID">Invalid/Inactive</option>
                    <option value="BOUNCED">🛑 Bounced Leads</option>
                    <option value="NOT_BOUNCED">🟢 Not Bounced</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={dataFilter}
                    onChange={(e) => setDataFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Data</option>
                    <option value="MissingEmail">Missing Email</option>
                    <option value="MissingEmail2">Missing Email 2</option>
                    <option value="MissingPhone">Missing Phone</option>
                    <option value="NoWebsite">Missing Website</option>
                    <option value="HasWebsite">Has Website</option>
                    <option value="OwnWebsite">Own Website (Unique)</option>
                    <option value="CommonWebsite">Common Website</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={algoTradingFilter}
                    onChange={(e) => setAlgoTradingFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Algo Status</option>
                    <option value="Yes">Does Algo</option>
                    <option value="No">No Algo</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={exchangeNameFilter}
                    onChange={(e) => setExchangeNameFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Exchanges</option>
                    {filterOptions.exchanges?.map(exchange => (
                      <option key={exchange} value={exchange}>{exchange}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={otherListingsFilter}
                    onChange={(e) => setOtherListingsFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">Other Listings (All)</option>
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <div className="relative w-full sm:w-auto">
                  <select
                    value={campaignStatusFilter}
                    onChange={(e) => setCampaignStatusFilter(e.target.value)}
                    className="appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 py-2 text-xs font-medium text-slate-700 shadow-sm outline-none transition-all hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer w-full truncate"
                  >
                    <option value="All">All Campaign Status</option>
                    <option value="QUEUED">Pending / Queued</option>
                    <option value="SENT">Sent</option>
                    <option value="DELIVERED">Delivered</option>
                    <option value="OPENED">Opened</option>
                    <option value="REPLIED">Replied</option>
                    <option value="CLICKED">Clicked</option>
                    <option value="BOUNCED">Bounced</option>
                    <option value="FAILED">Failed</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                <button
                  onClick={fetchLeads}
                  disabled={isLoading}
                  className="btn-secondary !px-3 !py-2 !text-xs !min-h-0 !rounded-xl w-full justify-center"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>

                {hasActiveFilters && (
                  <button
                    onClick={handleSaveView}
                    className="flex items-center justify-center gap-1 text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 rounded-md transition-colors col-span-2 sm:col-span-1"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save View
                  </button>
                )}
              </div>
            </div>
          )}

          {savedViews.length > 0 && showSavedViews && (
            <div className="flex items-center gap-2 overflow-x-auto pt-3 mt-1 border-t border-slate-100 scrollbar-hide">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-2 shrink-0 flex items-center gap-1">
                <Bookmark className="w-3 h-2" /> Saved Views:
              </span>
              {savedViews.map((view) => (
                <div
                  key={view.name}
                  onClick={() => applyView(view.filters)}
                  className="group flex items-center gap-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-100 px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors shrink-0"
                >
                  <span>{view.name}</span>
                  <button onClick={(e) => deleteView(view.name, e)} className="opacity-0 group-hover:opacity-100 text-indigo-400 hover:text-red-500 transition-opacity">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Leads List */}
        <div className="card !p-0 overflow-hidden">
          {isLoading && leads.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm font-medium">Loading leads from server...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-4 py-20 text-center px-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-500">
                <AlertCircle className="h-7 w-7" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-800">Failed to load leads</p>
                <p className="mt-1 text-xs text-slate-500">{error}</p>
              </div>
              <button
                onClick={fetchLeads}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-blue-600"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : viewMode === 'board' ? (
            <LeadsBoard
              leads={leads}
              onLeadClick={(lead) => {
                navigate(`/leads/${lead.id}`);
              }}
              onUpdateStage={async (leadId, newStage) => {
                // Optimistically update local state for drag drop
                setLeads(prev => prev.map(l => l.id === leadId ? { ...l, salesStage: newStage } : l));
                try {
                  await leadsService.updateLead(leadId, { salesStage: newStage } as any);
                  toast.success('Lead stage updated');
                } catch (err) {
                  toast.error('Failed to update lead stage');
                  fetchLeads(); // revert on failure
                }
              }}
            />
          ) : (
            <>
              {/* Mobile Card List (app-like) */}
              <div className="sm:hidden divide-y divide-slate-100">
                {leads.length === 0 ? (
                  <div className="py-16 text-center text-sm text-slate-400">
                    No leads found matching your filters.
                  </div>
                ) : (
                  leads.map((lead) => {
                    const score = getLeadScore(lead);
                    return (
                      <div
                        key={lead.id}
                        className={`p-4 active:bg-slate-50 transition-colors ${selectedLead?.id === lead.id ? 'bg-blue-50/60' : 'bg-white'}`}
                        onClick={() => handleRowClick(lead)}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            className="mt-1 rounded border-slate-300 text-primary focus:ring-primary shrink-0"
                            checked={selectedLeadIds.includes(lead.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => handleSelectOne(lead.id)}
                          />

                          <div className="relative h-10 w-10 flex-shrink-0 select-none">
                            {lead.logoUrl ? (
                              <img
                                src={lead.logoUrl}
                                alt={lead.name}
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                  const sibling = (e.target as HTMLImageElement).nextElementSibling as HTMLDivElement;
                                  if (sibling) sibling.style.display = 'flex';
                                }}
                                className="h-10 w-10 rounded-full object-cover border border-slate-200 bg-white"
                              />
                            ) : null}
                            <div
                              style={{ display: lead.logoUrl ? 'none' : 'flex' }}
                              className="h-10 w-10 rounded-full bg-gradient-to-br from-blue-500/10 to-indigo-600/10 text-primary border border-primary/20 items-center justify-center font-bold text-sm"
                            >
                              {lead.name.charAt(0).toUpperCase()}
                            </div>
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <p className={`font-bold text-sm truncate ${!lead.website ? 'text-red-600' : 'text-slate-800'}`}>{lead.name}</p>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
                                  setOpenMenuId(openMenuId === lead.id ? null : lead.id);
                                }}
                                className="shrink-0 -mr-1.5 -mt-1 rounded-lg p-1.5 text-slate-400"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>
                            </div>

                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {lead.email || lead.phone || '—'}
                            </p>

                            <div className="flex items-center flex-wrap gap-1.5 mt-2">
                              <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 ring-1 ring-inset ring-blue-700/10">
                                {lead.type?.includes('(') ? lead.type.split('(')[1].replace(')', '') : lead.type || 'Manual'}
                              </span>
                              <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${stageColorClasses(lead.salesStage)}`}>
                                {lead.salesStage || 'New'}
                              </span>
                              {lead.engagementStatus === 'Bounced' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-800 border border-orange-300">
                                  🛑 Bounced
                                </span>
                              )}
                              {lead.messageSends && lead.messageSends.length > 0 && (
                                <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${lead.messageSends[0].status === 'SENT' ? 'bg-blue-50 text-blue-700 ring-blue-700/20' :
                                    lead.messageSends[0].status === 'OPENED' ? 'bg-amber-50 text-amber-700 ring-amber-700/20' :
                                      lead.messageSends[0].status === 'REPLIED' ? 'bg-emerald-50 text-emerald-700 ring-emerald-700/20' :
                                        lead.messageSends[0].status === 'BOUNCED' ? 'bg-orange-50 text-orange-700 ring-orange-700/20' :
                                          'bg-slate-50 text-slate-700 ring-slate-700/20'
                                  }`}>
                                  {lead.messageSends[0].status.charAt(0).toUpperCase() + lead.messageSends[0].status.slice(1).toLowerCase()}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 mt-2.5">
                              <div className="h-1.5 flex-1 rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${score >= 80 ? 'bg-gradient-to-r from-blue-600 to-indigo-600' : score >= 50 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                  style={{ width: `${score}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-bold text-slate-600 shrink-0">{score} pts</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 mt-3 pl-[3.25rem]" onClick={(e) => e.stopPropagation()}>
                          {lead.phone && (
                            <a
                              href={`https://wa.me/${lead.phone.replace(/\D/g, '')}?text=Hi%20${encodeURIComponent(lead.name)},`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-50 text-emerald-600 py-2 text-[11px] font-bold"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" /></svg>
                              WhatsApp
                            </a>
                          )}
                          <button
                            onClick={() => { setSelectedLeadForMail(lead); setIsMailModalOpen(true); }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-50 text-indigo-600 py-2 text-[11px] font-bold"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                            Email
                          </button>
                          <button
                            onClick={() => handleOpenForm(lead)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-50 text-blue-600 py-2 text-[11px] font-bold"
                          >
                            <Edit2 className="h-3 w-3" />
                            Edit
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block table-scroll overflow-x-auto w-full" style={{ WebkitOverflowScrolling: 'touch' }}>
                <table className="w-full border-collapse text-left text-sm" style={{ minWidth: '1000px' }}>
                  <thead>
                    <tr className="border-b border-slate-200/50 bg-slate-50/50 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-4 px-4 w-[40px]">
                        <input
                          type="checkbox"
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          checked={selectedLeadIds.length > 0 && selectedLeadIds.length === leads.length}
                          onChange={handleSelectAll}
                        />
                      </th>
                      <th className="py-4 px-2 w-[50px]">Id</th>
                      <th className="py-4 px-4 w-[280px]">Name</th>
                      <th className="py-4 px-4 w-[220px]">Email / Phone</th>
                      <th className="py-4 px-4 w-[100px]">Type</th>
                      <th className="py-4 px-4 w-[120px]">Reg No.</th>
                      <th className="py-4 px-4 w-[150px] text-center">Stage (Edit)</th>
                      <th className="py-4 px-4 w-[120px] text-center">Campaign Status</th>
                      <th
                        onClick={() => {
                          setScoreSort(prev => prev === 'none' ? 'desc' : prev === 'desc' ? 'asc' : 'none');
                        }}
                        className="py-4 px-4 w-[120px] cursor-pointer select-none hover:text-slate-800 transition-colors"
                      >
                        <div className="flex items-center gap-1">
                          Lead Score
                          <span className="text-slate-400">
                            {scoreSort === 'none' ? '⇅' : scoreSort === 'asc' ? '▲' : '▼'}
                          </span>
                        </div>
                      </th>
                      <th className="py-4 px-4 w-[120px] text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100/80 bg-white/40 backdrop-blur-sm">
                    {leads.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-16 text-center text-sm text-slate-400">
                          No leads found matching your filters.
                        </td>
                      </tr>
                    ) : (
                      leads.map((lead, index) => {
                        const score = getLeadScore(lead);
                        return (
                          <tr
                            key={lead.id}
                            className={`hover:bg-slate-50 transition-colors ${selectedLead?.id === lead.id ? 'bg-blue-50/60' : ''
                              }`}
                          >
                            <td className="py-4 px-4" onClick={e => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                className="rounded border-slate-300 text-primary focus:ring-primary"
                                checked={selectedLeadIds.includes(lead.id)}
                                onChange={() => handleSelectOne(lead.id)}
                              />
                            </td>
                            <td className="py-4 px-2">
                              <div className="flex items-center gap-3">
                                <p className="text-xs font-bold text-slate-500">
                                  #{rangeStart + index}
                                </p>
                              </div>
                            </td>
                            {/* Lead Details */}
                            <td className="py-4 px-6">
                              <div className="flex items-center gap-3">
                                <div className="relative h-9 w-9 flex-shrink-0 select-none">
                                  {lead.logoUrl ? (
                                    <img
                                      src={lead.logoUrl}
                                      alt={lead.name}
                                      onError={(e) => {
                                        (e.target as HTMLImageElement).style.display = 'none';
                                        const sibling = (e.target as HTMLImageElement).nextElementSibling as HTMLDivElement;
                                        if (sibling) sibling.style.display = 'flex';
                                      }}
                                      className="h-9 w-9 rounded-full object-cover border border-slate-200 bg-white"
                                    />
                                  ) : null}
                                  <div
                                    style={{ display: lead.logoUrl ? 'none' : 'flex' }}
                                    className="h-9 w-9 rounded-full bg-gradient-to-br from-blue-500/10 to-indigo-600/10 text-primary border border-primary/20 items-center justify-center font-bold text-sm"
                                  >
                                    {lead.name.charAt(0).toUpperCase()}
                                  </div>
                                </div>

                                <div>
                                  <a
                                    href={lead.website ? lead.website : `https://www.google.com/search?q=${encodeURIComponent(lead.name)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`font-semibold hover:underline group block min-w-0 ${!lead.website ? 'text-red-600' : 'text-primary'}`}
                                    title="Click to search on Google"
                                  >
                                    {lead.name}
                                  </a>
                                  {lead.engagementStatus === 'Bounced' && (
                                    <span className="inline-flex items-center gap-1 mt-1 rounded-md bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-800 border border-orange-300">
                                      🛑 Bounced
                                    </span>
                                  )}
                                  {lead.user ? (
                                    <div className="flex items-center gap-1.5 mt-1" title={`Assigned to ${lead.user.name}`}>
                                      <div className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-600">
                                        {lead.user.name.charAt(0).toUpperCase()}
                                      </div>
                                      <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">{lead.user.name}</span>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1.5 mt-1" title="Unassigned">
                                      <div className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-400">
                                        ?
                                      </div>
                                      <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">Unassigned</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Contact Info */}
                            <td className="py-4 px-6">
                              <div className="flex flex-col gap-1.5">
                                {lead.email && <p className="font-medium text-[#0F172A]">{lead.email}</p>}
                                {lead.email2 && <p className="font-medium text-[#0F172A]">{lead.email2}</p>}
                                {(!lead.email && !lead.email2) && <p className="font-medium text-[#0F172A]">—</p>}

                                {lead.phone && (
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs text-[#64748B]">{lead.phone}</p>
                                    <a
                                      href={`https://wa.me/${lead.phone.replace(/\D/g, '')}?text=Hi%20${encodeURIComponent(lead.name)},`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="WhatsApp"
                                      className="text-emerald-500 hover:text-emerald-600 transition-colors"
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" /><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" /></svg>
                                    </a>
                                  </div>
                                )}
                                {lead.phone2 && (
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs text-[#64748B]">{lead.phone2}</p>
                                    <a
                                      href={`https://wa.me/${lead.phone2.replace(/\D/g, '')}?text=Hi%20${encodeURIComponent(lead.name)},`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="WhatsApp"
                                      className="text-emerald-500 hover:text-emerald-600 transition-colors"
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" /><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" /></svg>
                                    </a>
                                  </div>
                                )}
                                {(!lead.phone && !lead.phone2) && <p className="text-xs text-[#64748B]">—</p>}
                              </div>
                            </td>

                            {/* Type */}
                            <td className="py-4 px-6">
                              <span className="inline-flex items-center rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-700/10">
                                {lead.type?.includes('(') ? lead.type.split('(')[1].replace(')', '') : lead.type || 'Manual'}
                              </span>
                            </td>

                            {/* Source and Reg No */}
                            <td className="py-4 px-6">
                              {lead.registrationNo ? (
                                <span className="inline-flex items-center rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-700/10">
                                  {lead.registrationNo}
                                </span>
                              ) : <span className="text-slate-400">—</span>}
                            </td>

                            {/* Inline Edit Stage */}
                            <td className="py-4 px-6 text-center" onClick={e => e.stopPropagation()}>
                              <select
                                value={lead.salesStage || 'New'}
                                onChange={(e) => handleUpdateStatus(lead, e.target.value)}
                                className={`inline-flex w-[140px] items-center rounded-md px-2.5 py-1.5 text-xs font-bold outline-none ring-1 ring-inset cursor-pointer transition-colors ${stageColorClasses(lead.salesStage)}`}
                              >
                                {SALES_STAGES.map(stage => (
                                  <option key={stage} value={stage}>{stage}</option>
                                ))}
                              </select>
                            </td>

                            {/* Campaign Status */}
                            <td className="py-4 px-6 text-center">
                              {lead.messageSends && lead.messageSends.length > 0 ? (
                                <span className={`inline-flex items-center rounded-md px-2.5 py-1.5 text-xs font-bold ring-1 ring-inset ${lead.messageSends[0].status === 'SENT' ? 'bg-blue-50 text-blue-700 ring-blue-700/20' :
                                    lead.messageSends[0].status === 'OPENED' ? 'bg-amber-50 text-amber-700 ring-amber-700/20' :
                                      lead.messageSends[0].status === 'REPLIED' ? 'bg-emerald-50 text-emerald-700 ring-emerald-700/20' :
                                        lead.messageSends[0].status === 'BOUNCED' ? 'bg-orange-50 text-orange-700 ring-orange-700/20' :
                                          'bg-slate-50 text-slate-700 ring-slate-700/20'
                                  }`}>
                                  {lead.messageSends[0].status.charAt(0).toUpperCase() + lead.messageSends[0].status.slice(1).toLowerCase()}
                                </span>
                              ) : (
                                <span className="text-slate-400 text-xs font-medium">—</span>
                              )}
                            </td>

                            {/* Lead Score */}
                            <td className="py-4 px-6">
                              <div className="flex items-center gap-2">
                                <span className="w-6 text-right text-xs font-bold text-slate-700">{score}</span>
                                <div className="h-2 w-24 rounded-full bg-slate-100">
                                  <div
                                    className={`h-full rounded-full ${score >= 80
                                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600'
                                      : score >= 50
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                      }`}
                                    style={{ width: `${score}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* Row Actions */}
                            <td className="py-4 px-6 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="relative flex justify-end gap-1 sm:gap-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedLeadForMail(lead);
                                    setIsMailModalOpen(true);
                                  }}
                                  className="inline-flex items-center justify-center rounded-lg p-2 text-indigo-500 hover:bg-indigo-50 transition-colors shrink-0 min-w-[32px] sm:min-w-[36px]"
                                  title="Send Direct Email"
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-mail"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                                </button>
                                <button
                                  onClick={() => handleRowClick(lead)}
                                  className="inline-flex items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0 min-w-[32px] sm:min-w-[36px]"
                                  title="View Details"
                                >
                                  <Eye className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                                </button>
                                <button
                                  onClick={() => handleOpenForm(lead)}
                                  className="inline-flex items-center justify-center rounded-lg p-2 text-blue-500 hover:bg-blue-50 transition-colors shrink-0 min-w-[32px] sm:min-w-[36px]"
                                  title="Edit Lead"
                                >
                                  <Edit2 className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                                </button>
                                <button
                                  onClick={(e) => {
                                    if (openMenuId === lead.id) {
                                      setOpenMenuId(null);
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
                                      setOpenMenuId(lead.id);
                                    }
                                  }}
                                  className={`inline-flex items-center justify-center rounded-lg p-2 transition-colors shrink-0 min-w-[32px] sm:min-w-[36px] ${openMenuId === lead.id ? 'bg-slate-100 text-[#0F172A]' : 'text-slate-400 hover:bg-[#F8FAFC] hover:text-[#0F172A]'}`}
                                >
                                  <MoreVertical className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Shared row-action dropdown menu (used by both mobile card list and desktop table) */}
              {openMenuId !== null && (() => {
                const lead = leads.find(l => l.id === openMenuId);
                if (!lead) return null;
                return createPortal(
                  <div
                    ref={menuRef}
                    style={{ top: menuPos.top, right: menuPos.right }}
                    className="fixed z-50 mt-1 w-52 rounded-xl border border-[#E2E8F0] bg-white py-1.5 shadow-lg"
                  >
                    <button
                      onClick={() => { setOpenMenuId(null); handleRowClick(lead); }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-slate-400" />
                      View details
                    </button>
                    <button
                      onClick={() => { setOpenMenuId(null); handleOpenForm(lead); }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      <Edit2 className="h-3.5 w-3.5 text-slate-400" />
                      Edit lead
                    </button>

                    <div className="my-1 border-t border-[#E2E8F0]" />

                    {lead.salesStage !== 'Contacted' && (
                      <button
                        onClick={() => handleUpdateStatus(lead, 'Contacted')}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <PhoneCall className="h-3.5 w-3.5 text-amber-500" />
                        Mark as contacted
                      </button>
                    )}
                    {lead.salesStage !== 'Client Won' && (
                      <button
                        onClick={() => handleUpdateStatus(lead, 'Client Won')}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-blue-500" />
                        Mark as converted
                      </button>
                    )}

                    <div className="my-1 border-t border-[#E2E8F0]" />

                    <button
                      onClick={() => handleDeleteLead(lead)}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete lead
                    </button>
                  </div>,
                  document.body
                );
              })()}

              {/* Infinite Scroll Indicator */}
              <div ref={loaderRef} className="flex justify-center items-center py-6 border-t border-[#E2E8F0] select-none">
                {isLoading ? (
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    Loading more leads...
                  </div>
                ) : page < totalPages ? (
                  <span className="text-xs font-semibold text-slate-400">Scroll down to load more</span>
                ) : (
                  <span className="text-xs font-semibold text-slate-400">
                    Showing all {totalRecords} leads
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bulk Actions Floating Bar */}
      {selectedLeadIds.length > 0 && (
        <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded-full shadow-2xl flex items-center gap-3 sm:gap-6 z-40 border border-slate-700 animate-fade-in max-w-[94vw] overflow-x-auto">
          <div className="text-xs sm:text-sm font-bold shrink-0">
            <span className="text-blue-400">{selectedLeadIds.length}</span> selected
          </div>
          <div className="h-4 w-px bg-slate-700 shrink-0"></div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <select
              onChange={(e) => handleBulkAssign(e.target.value)}
              className="text-[11px] sm:text-xs font-bold text-slate-800 bg-slate-100 hover:bg-white px-2 sm:px-3 py-1.5 rounded-md outline-none cursor-pointer"
            >
              <option value="">Assign To...</option>
              {teamMembers.map(member => (
                <option key={member.id} value={member.id}>{member.name}</option>
              ))}
            </select>
            <div className="h-3 w-px bg-slate-700"></div>
            <button
              onClick={handleBulkDelete}
              className="text-[11px] sm:text-xs font-bold text-red-400 hover:text-red-300 bg-red-400/10 hover:bg-red-400/20 px-2 sm:px-3 py-1.5 rounded-md transition-colors"
            >
              Delete
            </button>
            <button
              onClick={() => setSelectedLeadIds([])}
              className="text-[11px] sm:text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 px-2 sm:px-3 py-1.5 rounded-md transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <Lead360Drawer
        isOpen={!!selectedLead}
        onClose={handleCloseDrawer}
        lead={selectedLead}
        onEdit={(lead) => {
          setFormData(lead);
          setIsFormOpen(true);
          handleCloseDrawer();
        }}
        onLeadUpdated={(updated) => {
          setSelectedLead(updated);
          setLeads(prev => prev.map(l => l.id === updated.id ? { ...l, ...updated } : l));
        }}
      />

      <DirectMailModal
        isOpen={isMailModalOpen}
        onClose={() => setIsMailModalOpen(false)}
        lead={selectedLeadForMail}
      />

      {/* Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => !isDeleting && setDeleteConfirmTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6">
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold text-slate-900">
                    {deleteConfirmTarget.type === 'single'
                      ? 'Delete Lead'
                      : `Delete ${deleteConfirmTarget.count} Leads`}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                    {deleteConfirmTarget.type === 'single'
                      ? <>Are you sure you want to delete <span className="font-semibold text-slate-900">{deleteConfirmTarget.lead.name}</span>? This action cannot be undone.</>
                      : <>Are you sure you want to delete <span className="font-semibold text-slate-900">{deleteConfirmTarget.count} selected leads</span>? This action cannot be undone.</>}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 bg-slate-50 px-6 py-4 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-60"
              >
                {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Form Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/60 sm:p-4 backdrop-blur-md animate-fade-in"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full sm:w-[95vw] sm:max-w-4xl bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl relative max-h-[94vh] sm:max-h-[92vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200/60 pb-4 pt-5 px-6 sm:px-8 bg-white z-10 shrink-0">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-800 tracking-tight">
                  {formData.id ? 'Edit Lead' : 'Add New Lead'}
                </h2>
                <p className="text-sm text-slate-500 mt-0.5 font-medium">Please fill in the details below.</p>
              </div>
              <button
                onClick={() => setIsFormOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors border border-transparent hover:border-slate-200"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar p-6 sm:p-8">
              <form onSubmit={handleSaveLead} className="space-y-8">
                {/* Basic Details */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <UserIcon className="h-4 w-4 text-primary" /> Basic Details
                  </h3>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Name *</label>
                    <input
                      type="text"
                      required
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      placeholder="Enter full name"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Email</label>
                      <input
                        type="email"
                        pattern="^[^\s@]+@[^\s@]+\.[^\s@]+$"
                        title="Enter a valid email address"
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. john@example.com"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Email 2</label>
                      <input
                        type="email"
                        pattern="^[^\s@]+@[^\s@]+\.[^\s@]+$"
                        title="Enter a valid email address"
                        value={formData.email2 || ''}
                        onChange={(e) => setFormData({ ...formData, email2: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Secondary email"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Phone</label>
                      <input
                        type="tel"
                        pattern="^\+?[0-9\s\-\(\)]{7,15}$"
                        title="Enter a valid phone number (min 7 digits)"
                        value={formData.phone || ''}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. +91 9876543210"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Phone 2</label>
                      <input
                        type="tel"
                        pattern="^\+?[0-9\s\-\(\)]{7,15}$"
                        title="Enter a valid phone number (min 7 digits)"
                        value={formData.phone2 || ''}
                        onChange={(e) => setFormData({ ...formData, phone2: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Secondary phone"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Contact Person</label>
                      <input
                        type="text"
                        value={formData.contactPerson || ''}
                        onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Name of contact person"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Website</label>
                      <input
                        type="url"
                        pattern="https?://.+"
                        title="Include http:// or https://"
                        value={formData.website || ''}
                        onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="https://example.com"
                      />
                    </div>
                  </div>
                </div>

                {/* Status & Segmentation */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <Activity className="h-4 w-4 text-primary" /> Status & Segment
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Sales Stage</label>
                      <select
                        value={formData.salesStage || 'New'}
                        onChange={(e) => setFormData({ ...formData, salesStage: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      >
                        {SALES_STAGES.map(stage => (
                          <option key={stage} value={stage}>{stage}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Verification</label>
                      <select
                        value={formData.verificationStatus || 'Unverified'}
                        onChange={(e) => setFormData({ ...formData, verificationStatus: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      >
                        <option value="Imported">Imported</option>
                        <option value="Enrichment Pending">Enrichment Pending</option>
                        <option value="Active">Active</option>
                        <option value="Likely Inactive">Likely Inactive</option>
                        <option value="Unverified">Unverified</option>
                        <option value="Duplicate">Duplicate</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Engagement</label>
                      <select
                        value={formData.engagementStatus || 'Not Engaged'}
                        onChange={(e) => setFormData({ ...formData, engagementStatus: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      >
                        <option value="Not Engaged">Not Engaged</option>
                        <option value="Sent">Sent</option>
                        <option value="Delivered">Delivered</option>
                        <option value="Opened">Opened</option>
                        <option value="Clicked">Clicked</option>
                        <option value="Replied">Replied</option>
                        <option value="Demo Requested">Demo Requested</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Consent</label>
                      <select
                        value={formData.consentStatus || 'Unknown'}
                        onChange={(e) => setFormData({ ...formData, consentStatus: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      >
                        <option value="Unknown">Unknown</option>
                        <option value="Opted In">Opted In</option>
                        <option value="Opted Out">Opted Out</option>
                        <option value="Implied B2B">Implied B2B</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Type</label>
                      <select
                        value={formData.type || 'Manual'}
                        onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      >
                        <option value="Manual">Manual</option>
                        <option value="IA">IA</option>
                        <option value="Sub Broker">Sub Broker</option>
                        <option value="RA">RA</option>
                        <option value="Stock Broker">Stock Broker</option>
                        {SEBI_LEAD_TYPES.map((type) => (
                          <option key={type} value={type}>{type}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Source</label>
                      <input
                        type="text"
                        value={formData.source || ''}
                        onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. Website Signup"
                      />
                    </div>
                  </div>
                </div>

                {/* Company & Registration */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" /> Company & Registration
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Registration No</label>
                      <input
                        type="text"
                        pattern="^[A-Za-z0-9\s\-]{3,25}$"
                        title="Enter a valid registration number"
                        value={formData.registrationNo || ''}
                        onChange={(e) => setFormData({ ...formData, registrationNo: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. REG12345"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Validity</label>
                      <input
                        type="text"
                        value={formData.validity || ''}
                        onChange={(e) => setFormData({ ...formData, validity: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. 2025-12-31"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Trade Name</label>
                      <input
                        type="text"
                        value={formData.tradeName || ''}
                        onChange={(e) => setFormData({ ...formData, tradeName: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. AlgoTech Solutions"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Exchange Name</label>
                      <input
                        type="text"
                        value={formData.exchangeName || ''}
                        onChange={(e) => setFormData({ ...formData, exchangeName: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. NSE, BSE"
                      />
                    </div>
                  </div>
                </div>

                {/* Location */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-primary" /> Location
                  </h3>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Address</label>
                    <input
                      type="text"
                      value={formData.address || ''}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                      placeholder="Full street address"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">City</label>
                      <input
                        type="text"
                        value={formData.city || ''}
                        onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="City"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">State</label>
                      <input
                        type="text"
                        value={formData.state || ''}
                        onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="State"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Pincode</label>
                      <input
                        type="text"
                        pattern="^[0-9A-Za-z\s\-]{3,10}$"
                        title="Enter a valid pincode/zipcode"
                        value={formData.pincode || ''}
                        onChange={(e) => setFormData({ ...formData, pincode: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Pincode"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Fax</label>
                      <input
                        type="tel"
                        pattern="^\+?[0-9\s\-\(\)]{7,15}$"
                        title="Enter a valid fax number"
                        value={formData.fax || ''}
                        onChange={(e) => setFormData({ ...formData, fax: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Fax number"
                      />
                    </div>
                  </div>
                </div>

                {/* Socials */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <Link className="h-4 w-4 text-primary" /> Social Links
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">LinkedIn</label>
                      <input
                        type="url"
                        pattern="https?://.+"
                        title="Include http:// or https://"
                        value={formData.linkedin || ''}
                        onChange={(e) => setFormData({ ...formData, linkedin: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="https://linkedin.com/in/..."
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Twitter</label>
                      <input
                        type="url"
                        pattern="https?://.+"
                        title="Include http:// or https://"
                        value={formData.twitter || ''}
                        onChange={(e) => setFormData({ ...formData, twitter: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="https://twitter.com/..."
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Facebook</label>
                      <input
                        type="url"
                        pattern="https?://.+"
                        title="Include http:// or https://"
                        value={formData.facebook || ''}
                        onChange={(e) => setFormData({ ...formData, facebook: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="https://facebook.com/..."
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Other Listings / URLs</label>
                    <textarea
                      value={formData.otherListings || ''}
                      onChange={(e) => setFormData({ ...formData, otherListings: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300 min-h-[100px] resize-none"
                      placeholder="Enter multiple URLs (e.g. separated by commas or lines) of platforms you work with..."
                    />
                  </div>
                </div>

                {/* Enrichment Data */}
                <div className="bg-white border border-slate-200/60 shadow-sm rounded-2xl p-6 sm:p-8 space-y-6 transition-all hover:border-primary/30 relative overflow-hidden group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-200 group-hover:bg-primary transition-colors"></div>
                  <h3 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-primary" /> Enrichment Data
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Sells Algo Trading?</label>
                      <input
                        type="text"
                        value={formData.sellsAlgoTrading || ''}
                        onChange={(e) => setFormData({ ...formData, sellsAlgoTrading: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="Yes / No"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Broker Partner</label>
                      <input
                        type="text"
                        value={formData.brokerPartner || ''}
                        onChange={(e) => setFormData({ ...formData, brokerPartner: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. Zerodha, AngelOne"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Company Size</label>
                      <input
                        type="text"
                        value={formData.companySizeEstimate || ''}
                        onChange={(e) => setFormData({ ...formData, companySizeEstimate: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="e.g. 10-50 employees"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Logo URL</label>
                      <input
                        type="url"
                        pattern="https?://.+"
                        title="Include http:// or https://"
                        value={formData.logoUrl || ''}
                        onChange={(e) => setFormData({ ...formData, logoUrl: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300"
                        placeholder="https://example.com/logo.png"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Products Offered</label>
                    <textarea
                      value={formData.productsOffered || ''}
                      onChange={(e) => setFormData({ ...formData, productsOffered: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300 min-h-[100px] resize-none"
                      placeholder="List of products..."
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Services Summary</label>
                    <textarea
                      value={formData.servicesSummary || ''}
                      onChange={(e) => setFormData({ ...formData, servicesSummary: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300 min-h-[100px] resize-none"
                      placeholder="Brief description of services..."
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-500 uppercase tracking-wider">Enrichment Notes</label>
                    <textarea
                      value={formData.enrichmentNotes || ''}
                      onChange={(e) => setFormData({ ...formData, enrichmentNotes: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10 hover:border-slate-300 min-h-[100px] resize-none"
                      placeholder="Additional notes from enrichment..."
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-6 mt-4 border-t border-slate-200/60 sticky bottom-0 bg-slate-50 py-4 px-6 sm:px-8 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 z-10 shadow-[0_-10px_15px_-3px_rgba(0,0,0,0.05)]">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="px-6 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-primary !px-8 !py-2.5 text-sm font-bold shadow-md hover:shadow-lg rounded-xl"
                  >
                    {isSubmitting ? 'Saving...' : 'Save Lead'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Bounced Leads Rescrape Report Modal */}
      {rescrapeReport.isOpen && rescrapeReport.data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 sm:p-8 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95 duration-200 my-6">

            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-5 mb-6">
              <div className="flex items-center gap-3.5">
                <div className="p-3.5 bg-gradient-to-tr from-orange-500 via-amber-500 to-yellow-400 text-white rounded-2xl shadow-lg shadow-orange-500/20">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-800">Bounced Leads Re-Scrape Report</h3>
                    <span className="text-[10px] font-black uppercase px-2.5 py-0.5 bg-emerald-100 text-emerald-700 rounded-full border border-emerald-200">
                      Auto-Recovered
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Search results & alternative contact email discovery breakdown
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRescrapeReport({ isOpen: false, data: null })}
                className="text-slate-400 hover:text-slate-700 p-2 rounded-2xl hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Summary Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
                <div className="p-2.5 bg-slate-200/70 text-slate-700 rounded-xl">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Checked</p>
                  <p className="text-2xl font-black text-slate-800">{rescrapeReport.data.totalBounced} <span className="text-xs text-slate-400 font-normal">leads</span></p>
                </div>
              </div>

              <div className="bg-blue-50/60 border border-blue-100 rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
                <div className="p-2.5 bg-blue-100 text-blue-700 rounded-xl">
                  <Search className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-blue-600 uppercase tracking-wider">Scraped & Processed</p>
                  <p className="text-2xl font-black text-blue-900">{rescrapeReport.data.rescrapedCount} <span className="text-xs text-blue-500 font-normal">processed</span></p>
                </div>
              </div>

              <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-4 flex items-center gap-3.5 shadow-xs">
                <div className="p-2.5 bg-emerald-500 text-white rounded-xl shadow-md shadow-emerald-500/20">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">New Emails Found</p>
                  <p className="text-2xl font-black text-emerald-600">+{rescrapeReport.data.newEmailsFoundCount} <span className="text-xs text-emerald-600 font-bold">recovered</span></p>
                </div>
              </div>
            </div>

            {/* List / Table of Updated Leads */}
            {rescrapeReport.data.updatedLeads.length > 0 ? (
              <div className="space-y-3 mb-6">
                <div className="flex items-center justify-between px-1">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Discovered Alternative Emails ({rescrapeReport.data.updatedLeads.length})
                  </h4>
                  <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
                    Primary Email Updated & Status Reset to Active
                  </span>
                </div>

                <div className="max-h-[380px] overflow-y-auto space-y-2.5 pr-1.5 scrollbar-thin scrollbar-thumb-slate-200">
                  {rescrapeReport.data.updatedLeads.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 bg-slate-50/70 hover:bg-emerald-50/40 border border-slate-200/80 hover:border-emerald-200 rounded-2xl transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs"
                    >
                      {/* Left: Name & Email Transition */}
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-800 text-sm truncate">{item.name}</span>
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-200/60 px-1.5 py-0.5 rounded">ID: #{item.id}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="text-red-500 bg-red-50 border border-red-100 line-through px-2 py-0.5 rounded-lg text-[11px]">
                            {item.oldEmail}
                          </span>
                          <span className="text-slate-400 font-bold">➔</span>
                          <span className="text-emerald-800 bg-emerald-100 border border-emerald-200 font-bold px-2.5 py-0.5 rounded-lg text-xs shadow-xs flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            {item.newEmail}
                          </span>
                        </div>
                      </div>

                      {/* Right: Badges */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                        <span className="text-[10px] font-extrabold uppercase px-2.5 py-1 bg-white text-slate-700 border border-slate-200 rounded-xl shadow-xs">
                          {item.source}
                        </span>
                        <span className="text-[10px] font-bold px-2.5 py-1 bg-emerald-500 text-white rounded-xl shadow-xs flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          Active Lead
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-8 bg-slate-50 rounded-3xl border border-slate-200/70 text-center mb-6 space-y-2">
                <AlertCircle className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-base font-bold text-slate-700">No new alternative emails found</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Checked secondary email fields and domain web pages. No additional public email addresses were discovered for the selected leads.
                </p>
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 mt-2">
              <div className="text-xs text-slate-400 font-medium">
                {rescrapeReport.data.updatedLeads.length} lead(s) updated in database & active campaign queue
              </div>
              <button
                onClick={() => setRescrapeReport({ isOpen: false, data: null })}
                className="btn-primary !px-8 !py-2.5 text-sm font-bold rounded-xl shadow-md hover:shadow-lg transition-all"
              >
                Done & Return to Leads
              </button>
            </div>
          </div>
        </div>
      )}

      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Select Export Columns</h3>
                <p className="text-xs text-slate-500 mt-0.5">Default 6 columns selected. Choose optional columns below.</p>
              </div>
              <button
                onClick={() => setShowExportModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between py-3">
              <span className="text-xs font-medium text-slate-600">
                {selectedExportColumns.length} of {ALL_EXPORT_COLUMNS.length} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedExportColumns(DEFAULT_EXPORT_COLUMNS)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200"
                >
                  Default (6)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedExportColumns([...ALL_EXPORT_COLUMNS])}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100"
                >
                  Select All
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto py-2">
              {ALL_EXPORT_COLUMNS.map((col) => {
                const checked = selectedExportColumns.includes(col);
                return (
                  <label
                    key={col}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50/70 border-blue-200 text-slate-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedExportColumns((prev) =>
                          prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
                        );
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="truncate">{col}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-4 mt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="btn-secondary !px-4 !py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isExporting || selectedExportColumns.length === 0}
                onClick={async () => {
                  setShowExportModal(false);
                  await handleExport();
                }}
                className="btn-primary !px-5 !py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export ({selectedExportColumns.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};