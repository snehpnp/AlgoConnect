import React, { useState, useEffect } from 'react';
import { Save, Loader2, Server, Eye, EyeOff, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient } from '../services/apiClient';

export function SystemSettings() {
  const [settings, setSettings] = useState({
    TAVILY_API_KEYS: '',
    GROQ_API_KEY: '',
    SERPER_API_KEY: '',
    GEMINI_API_KEY: '',
    BACKEND_URL: ''
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await apiClient.get('/settings/system');
        setSettings(prev => ({
          ...prev,
          ...(response.data || {})
        }));
      } catch (error) {
        toast.error('Failed to load system settings');
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSettings({ ...settings, [e.target.name]: e.target.value });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiClient.post('/settings/system', settings);
      toast.success('System settings saved successfully!');
    } catch (error) {
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (keyType: string) => {
    const val = settings[keyType as keyof typeof settings];
    if (!val) {
      toast.error('Please enter a key first.');
      return;
    }
    setTestingKey(keyType);
    try {
      const resp = await apiClient.post('/settings/system/test', { keyType, key: val });
      if (resp.data.success) {
        toast.success(resp.data.message);
      } else {
        toast.error(resp.data.message);
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Error testing key');
    } finally {
      setTestingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Server className="h-6 w-6 text-indigo-600" />
          System Settings
        </h1>
        <p className="text-slate-500 mt-1">Configure global API keys and backend URLs</p>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 space-y-6">
          {/* TAVILY API KEYS */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                Tavily API Keys (comma separated)
              </label>
              <a href="https://app.tavily.com/home" target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1">
                Get API Key <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showKeys ? "text" : "password"}
                  name="TAVILY_API_KEYS"
                  value={settings.TAVILY_API_KEYS || ''}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-300 pl-4 pr-10 py-2 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="tvly-dev-..."
                />
                <button
                  type="button"
                  onClick={() => setShowKeys(!showKeys)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showKeys ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleTest('TAVILY_API_KEYS')}
                disabled={testingKey === 'TAVILY_API_KEYS'}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg border border-slate-300 transition-colors disabled:opacity-50 flex items-center justify-center min-w-[80px]"
              >
                {testingKey === 'TAVILY_API_KEYS' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Test'}
              </button>
            </div>
          </div>

          {/* GROQ API KEY */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                Groq API Key
              </label>
              <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1">
                Get API Key <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showKeys ? "text" : "password"}
                  name="GROQ_API_KEY"
                  value={settings.GROQ_API_KEY || ''}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-300 pl-4 pr-10 py-2 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="gsk_..."
                />
                <button
                  type="button"
                  onClick={() => setShowKeys(!showKeys)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showKeys ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleTest('GROQ_API_KEY')}
                disabled={testingKey === 'GROQ_API_KEY'}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg border border-slate-300 transition-colors disabled:opacity-50 flex items-center justify-center min-w-[80px]"
              >
                {testingKey === 'GROQ_API_KEY' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Test'}
              </button>
            </div>
          </div>

          {/* SERPER API KEY */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                Serper API Key
              </label>
              <a href="https://serper.dev/dashboard" target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1">
                Get API Key <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showKeys ? "text" : "password"}
                  name="SERPER_API_KEY"
                  value={settings.SERPER_API_KEY || ''}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-300 pl-4 pr-10 py-2 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="..."
                />
                <button
                  type="button"
                  onClick={() => setShowKeys(!showKeys)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showKeys ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleTest('SERPER_API_KEY')}
                disabled={testingKey === 'SERPER_API_KEY'}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg border border-slate-300 transition-colors disabled:opacity-50 flex items-center justify-center min-w-[80px]"
              >
                {testingKey === 'SERPER_API_KEY' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Test'}
              </button>
            </div>
          </div>

          {/* GEMINI API KEY */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                Gemini API Key (Website & Contact Scraping)
              </label>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1">
                Get API Key <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showKeys ? "text" : "password"}
                  name="GEMINI_API_KEY"
                  value={settings.GEMINI_API_KEY || ''}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-300 pl-4 pr-10 py-2 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="AIza..."
                />
                <button
                  type="button"
                  onClick={() => setShowKeys(!showKeys)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showKeys ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleTest('GEMINI_API_KEY')}
                disabled={testingKey === 'GEMINI_API_KEY'}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg border border-slate-300 transition-colors disabled:opacity-50 flex items-center justify-center min-w-[80px]"
              >
                {testingKey === 'GEMINI_API_KEY' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Test'}
              </button>
            </div>
          </div>

          {/* BACKEND URL */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Backend URL
            </label>
            <input
              type="text"
              name="BACKEND_URL"
              value={settings.BACKEND_URL || ''}
              onChange={handleChange}
              className="w-full rounded-lg border border-slate-300 px-4 py-2 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="https://..."
            />
          </div>
        </div>
      
        <div className="bg-slate-50 px-6 py-4 flex justify-end border-t border-slate-200">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
