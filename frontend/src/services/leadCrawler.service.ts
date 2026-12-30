import { apiClient, base_url } from './apiClient';

export interface CrawlerStats {
  leadsCount: number;
  queuedUrls: number;
  processingUrls: number;
  visitedUrls: number;
  keywordsTotal: number;
  keywordsPending: number;
  emailsFound: number;
  phonesFound: number;
  whatsappFound: number;
  activeWorkers: number;
}

export interface CrawlerKeyword {
  id: number;
  jobId: number;
  keyword: string;
  origin: 'seed' | 'expanded' | 'discovered' | string;
  status: 'pending' | 'searching' | 'done' | string;
  urlsFound: number;
  createdAt: string;
}

export interface CrawlerActivity {
  ts: string;
  level: string;
  message: string;
}

export interface CrawledLead {
  id: number;
  jobId: number;
  domain: string;
  websiteName: string;
  websiteUrl: string;
  sourceKeyword: string;
  emails: string[];
  phones: string[];
  whatsappNumbers: string[];
  whatsappLinks: string[];
  instagram: string[];
  linkedin: string[];
  facebook: string[];
  youtube: string[];
  twitterX: string[];
  telegram: string[];
  businessSummary: string;
  locationAddress: string;
  country: string;
  pagesCrawled: number;
  discoveredKeywords: string[];
  isImported: boolean;
  importedLeadId?: number | null;
  createdAt: string;
}

export interface CrawlerState {
  jobId: number | null;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'error' | string;
  seedKeyword: string;
  targetLimit: number;
  aiProvider: string;
  scraperMode: string;
  concurrency: number;
  stats: CrawlerStats;
  keywords: CrawlerKeyword[];
  activity: CrawlerActivity[];
  leads: CrawledLead[];
  envHasGroq: boolean;
  envHasGemini: boolean;
  envHasSerper: boolean;
}

export interface StartCrawlerPayload {
  seedKeyword: string;
  targetLimit: number;
  aiProvider: string;
  scraperMode: string;
  concurrency: number;
  maxSubpages: number;
  freshStart: boolean;
  groqApiKey?: string;
  geminiApiKey?: string;
  serperApiKey?: string;
  ollamaModel?: string;
  country?: string;
}

export const leadCrawlerService = {
  getState: async (): Promise<CrawlerState> => {
    const response = await apiClient.get('/lead-crawler/state');
    return response.data.data;
  },

  start: async (payload: StartCrawlerPayload) => {
    const response = await apiClient.post('/lead-crawler/start', payload);
    return response.data.data;
  },

  pause: async () => {
    const response = await apiClient.post('/lead-crawler/pause');
    return response.data.data;
  },

  resume: async () => {
    const response = await apiClient.post('/lead-crawler/resume');
    return response.data.data;
  },

  stop: async () => {
    const response = await apiClient.post('/lead-crawler/stop');
    return response.data.data;
  },

  reset: async () => {
    const response = await apiClient.post('/lead-crawler/reset');
    return response.data.data;
  },

  addKeywords: async (keywords: string | string[]) => {
    const response = await apiClient.post('/lead-crawler/keywords', { keywords });
    return response.data.data as {
      ok: boolean;
      jobId: number;
      added: string[];
      skipped: number;
      keywords: CrawlerKeyword[];
    };
  },

  deleteKeyword: async (id: number) => {
    const response = await apiClient.delete(`/lead-crawler/keywords/${id}`);
    return response.data;
  },

  importToLeads: async (ids?: number[], sourceLabel?: string, allJobs?: boolean) => {
    const response = await apiClient.post('/lead-crawler/import-to-leads', { ids, sourceLabel, allJobs });
    return response.data.data as { imported: number; skipped: number; message: string };
  },

  getHistoryLeads: async (params: {
    page?: number;
    limit?: number;
    search?: string;
    imported?: 'all' | 'true' | 'false';
  }) => {
    const response = await apiClient.get('/lead-crawler/history', { params });
    return response.data.data as {
      leads: CrawledLead[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
      };
    };
  },

  downloadHistoryCsv: async (params: { search?: string; imported?: 'all' | 'true' | 'false' }) => {
    const response = await apiClient.get('/lead-crawler/history/export/csv', {
      params,
      responseType: 'blob',
      timeout: 60000,
    });
    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'previous_crawled_leads.csv');
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },

  getApiKeys: async () => {
    const response = await apiClient.get('/lead-crawler/api-keys');
    return response.data.data as {
      geminiApiKey: { isSet: boolean; masked: string; value?: string };
      groqApiKey: { isSet: boolean; masked: string; value?: string };
      serperApiKey: { isSet: boolean; masked: string; value?: string };
    };
  },

  saveApiKeys: async (payload: {
    geminiApiKey?: string;
    groqApiKey?: string;
    serperApiKey?: string;
  }) => {
    const response = await apiClient.put('/lead-crawler/api-keys', payload);
    return response.data;
  },

  downloadExport: async (format: 'csv' | 'excel') => {
    const response = await apiClient.get(`/lead-crawler/export/${format}`, {
      responseType: 'blob',
      timeout: 60000,
    });
    const ext = format === 'csv' ? 'csv' : 'xlsx';
    const disposition = response.headers['content-disposition'] || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `crawled_leads.${ext}`;

    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },

  getExportUrl: (format: 'csv' | 'excel') => `${base_url}/lead-crawler/export/${format}`,
};
