import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  UploadCloud, FileSpreadsheet, CheckCircle2, Loader2,
  Target, AlertCircle, X, ExternalLink, Info
} from 'lucide-react';
import toast from 'react-hot-toast';
import { leadsService } from '../services/leads.service';

interface ImportLeadsModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (count: number) => void;
}

const PAGE_SIZE = 100;

export const ImportLeadsModal: React.FC<ImportLeadsModalProps> = ({ open, onClose, onSuccess }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mappings, setMappings] = useState<any>(null);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [existingRegNos, setExistingRegNos] = useState<Set<string>>(new Set());
  const [entityType, setEntityType] = useState('Research Analyst (RA)');
  const [importStatus, setImportStatus] = useState<{ success?: boolean; message?: string; count?: number } | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'new' | 'existing'>('all');
  const [previewPage, setPreviewPage] = useState(1);

  const resetState = () => {
    setFile(null);
    setMappings(null);
    setPreviewRows([]);
    setExistingRegNos(new Set());
    setImportStatus(null);
    setUploadProgress(0);
    setIsImporting(false);
    setIsProcessing(false);
    setPreviewFilter('all');
    setPreviewPage(1);
  };

  const handleClose = () => {
    if (isImporting) return; // prevent close during import
    resetState();
    onClose();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    const ext = selectedFile.name.substring(selectedFile.name.lastIndexOf('.')).toLowerCase();
    if (!['.xls', '.xlsx', '.csv'].includes(ext)) {
      toast.error('Please upload a valid Excel or CSV file.');
      return;
    }
    setFile(selectedFile);
    processFileHeaders(selectedFile);
  };

  const processFileHeaders = async (uploadedFile: File) => {
    setIsProcessing(true);
    setImportStatus(null);
    try {
      const CHUNK_SIZE = 2 * 1024 * 1024;
      const blob = uploadedFile.slice(0, Math.min(CHUNK_SIZE, uploadedFile.size));
      const data = await blob.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

      let headerRowIndex = -1;
      let extractedHeaders: string[] = [];

      for (let i = 0; i < Math.min(rawJson.length, 20); i++) {
        const row = rawJson[i];
        if (!row) continue;
        const rowStrings = row.map((col: any) => String(col || '').trim().toLowerCase());
        if (rowStrings.some(c => c.includes('name') || c.includes('email') || c.includes('registration') || c.includes('city'))) {
          headerRowIndex = i;
          extractedHeaders = row.map((col: any) => String(col || '').trim());
          break;
        }
      }

      if (headerRowIndex === -1 || extractedHeaders.length === 0) {
        throw new Error('Could not find a valid header row in the file.');
      }

      const findColumn = (possibleNames: string[]) => {
        const idx = extractedHeaders.findIndex(h =>
          h && possibleNames.some(p => String(h).toLowerCase().includes(p.toLowerCase()))
        );
        return idx !== -1 ? idx : undefined;
      };

      const mapObj = {
        nameCol: findColumn(['name of entity', 'name', 'company name', 'broker name']),
        regNoCol: findColumn(['registration no', 'sebi reg no', 'reg no']),
        contactPersonCol: findColumn(['contact person', 'principal officer', 'director']),
        emailCol: findColumn(['email-id', 'email', 'e-mail']),
        phoneCol: findColumn(['telephone', 'phone', 'mobile', 'contact no']),
        cityCol: findColumn(['city', 'district']),
        stateCol: findColumn(['state']),
        pincodeCol: findColumn(['pincode', 'pin code', 'zip']),
        addressCol: findColumn(['correspondence address', 'address']),
        faxCol: findColumn(['fax']),
        validityCol: findColumn(['validity']),
        exchangeNameCol: findColumn(['exchange name', 'exchange']),
        tradeNameCol: findColumn(['trade name']),
      };

      setMappings(mapObj);

      const jsonData = XLSX.utils.sheet_to_json(worksheet, { range: headerRowIndex });
      const preview = jsonData.map((row: any) => {
        const getVal = (colName?: string) => colName && row[colName] ? String(row[colName]) : undefined;
        return {
          name: mapObj.nameCol !== undefined ? getVal(extractedHeaders[mapObj.nameCol!]) : 'Unknown Entity',
          registrationNo: mapObj.regNoCol !== undefined ? getVal(extractedHeaders[mapObj.regNoCol!]) : undefined,
          email: mapObj.emailCol !== undefined ? getVal(extractedHeaders[mapObj.emailCol!]) : undefined,
          phone: mapObj.phoneCol !== undefined ? getVal(extractedHeaders[mapObj.phoneCol!]) : undefined,
          city: mapObj.cityCol !== undefined ? getVal(extractedHeaders[mapObj.cityCol!]) : undefined,
          state: mapObj.stateCol !== undefined ? getVal(extractedHeaders[mapObj.stateCol!]) : undefined,
        };
      }).filter(lead => lead.name && lead.name !== 'Unknown Entity');

      const allRegNos = Array.from(new Set(preview.map(r => r.registrationNo).filter(Boolean))) as string[];
      if (allRegNos.length > 0) {
        try {
          const existing = await leadsService.checkExistingRegNos(allRegNos);
          setExistingRegNos(new Set(existing));
        } catch (err) {
          console.error('Failed to check existing reg nos', err);
        }
      }

      setPreviewRows(preview);
    } catch (error: any) {
      toast.error(error.message || 'Error parsing file headers');
      setFile(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleImport = async () => {
    if (!file || !mappings) return;
    setIsImporting(true);
    setUploadProgress(0);

    const CHUNK_SIZE = 5 * 1024 * 1024;
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    const uniqueFilename = `${Date.now()}_${file.name}`;

    try {
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        const start = chunkIndex * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const chunk = file.slice(start, end);
        const formData = new FormData();
        formData.append('chunk', chunk);
        formData.append('filename', uniqueFilename);
        formData.append('chunkIndex', String(chunkIndex));
        formData.append('totalChunks', String(totalChunks));
        await leadsService.uploadChunk(formData);
        setUploadProgress(Math.round(((chunkIndex + 1) / totalChunks) * 50));
      }

      setUploadProgress(75);
      const res = await leadsService.processFile({ filename: uniqueFilename, entityType, mappings });
      setUploadProgress(100);
      setImportStatus({ success: true, message: 'Leads imported successfully!', count: res.count });
      toast.success(`✅ Successfully imported ${res.count} leads!`);

      setTimeout(() => {
        onSuccess?.(res.count);
        resetState();
        onClose();
      }, 2000);

    } catch (error: any) {
      const msg = error?.response?.data?.message || error?.message || 'Failed to upload or process file.';
      toast.error(msg);
      setImportStatus({ success: false, message: msg });
    } finally {
      setIsImporting(false);
    }
  };

  if (!open) return null;

  // const newCount = previewRows.filter(r => !r.registrationNo || !existingRegNos.has(r.registrationNo)).length;

  const filteredRows = previewRows.filter(lead => {
    if (previewFilter === 'new') return !lead.registrationNo || !existingRegNos.has(lead.registrationNo);
    if (previewFilter === 'existing') return lead.registrationNo && existingRegNos.has(lead.registrationNo);
    return true;
  });
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pagedRows = filteredRows.slice((previewPage - 1) * PAGE_SIZE, previewPage * PAGE_SIZE);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-4 overflow-y-auto">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={handleClose} />

      {/* Panel */}
      <div className="relative w-full max-w-7xl bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden">

        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <FileSpreadsheet className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-white font-bold text-lg leading-none">Import Leads</h2>
              <p className="text-emerald-100 text-xs mt-0.5">Streaming Excel/CSV import — supports 1GB+ files</p>
            </div>
          </div>
          <button onClick={handleClose} disabled={isImporting}
            className="text-white/70 hover:text-white transition-colors disabled:opacity-40 p-1">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* SEBI Source Banner */}
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-blue-100 px-6 py-3">
          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0 mt-0.5">
              <Info className="h-4 w-4 text-blue-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-blue-900">
                📌 Data Source Hint — SEBI Recognised Intermediaries
              </p>
              <p className="text-xs text-blue-700 mt-0.5 leading-relaxed">
                Download the official Excel list of SEBI-registered brokers, IAs, and RAs from SEBI's website and import it here.
                All imported leads will be tagged with source <span className="font-bold bg-blue-100 px-1.5 py-0.5 rounded text-blue-800">SEBI Import</span>.
              </p>
              <a
                href="https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognised=yes"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 mt-2 text-xs font-bold text-blue-700 hover:text-blue-900 bg-white border border-blue-200 px-3 py-1.5 rounded-lg hover:bg-blue-50 transition-all shadow-sm"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open SEBI — Download Lead List
              </a>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6">

          {/* Drop Zone */}
          {!file && (
            <div
              className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-12 text-center hover:bg-emerald-50/30 hover:border-emerald-300 transition-all cursor-pointer group"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="mx-auto h-14 w-14 text-slate-300 group-hover:text-emerald-400 transition-colors mb-4" />
              <h3 className="text-base font-bold text-slate-700 mb-1">
                Drop your Excel / CSV file here
              </h3>
              <p className="text-xs text-slate-400 mb-5">
                Files up to 1GB are fully supported. We slice the file into 5MB chunks and stream it to the database.
              </p>
              <span className="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-emerald-100 transition-all">
                <UploadCloud className="h-4 w-4" />
                Select File
              </span>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept=".xls,.xlsx,.csv"
                className="hidden"
              />
            </div>
          )}

          {/* Processing */}
          {isProcessing && (
            <div className="flex flex-col items-center justify-center py-16">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 flex items-center justify-center mb-4">
                <Loader2 className="h-8 w-8 text-emerald-500 animate-spin" />
              </div>
              <p className="text-sm font-bold text-slate-700">Analyzing file headers...</p>
              <p className="text-xs text-slate-400 mt-1">Reading first 2MB to detect column mappings</p>
            </div>
          )}

          {/* No valid rows found */}
          {file && !isProcessing && previewRows.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 bg-red-50/50 rounded-2xl border border-red-100">
              <AlertCircle className="h-10 w-10 text-red-400 mb-3" />
              <h3 className="text-base font-bold text-slate-700 mb-1">No Valid Leads Found</h3>
              <p className="text-xs text-slate-500 text-center mb-5 max-w-sm">
                We couldn't find any rows with valid entity names. Make sure the Excel file has headers like "Name", "Registration No", etc.
              </p>
              <button onClick={() => { setFile(null); setPreviewRows([]); setImportStatus(null); }}
                className="text-sm font-semibold px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-all">
                Try a Different File
              </button>
            </div>
          )}

          {/* Main Content — Config + Preview */}
          {file && !isProcessing && previewRows.length > 0 && (
            <div className="flex flex-col md:flex-row gap-5">

              {/* Left: Config */}
              <div className="w-full md:w-64 flex-shrink-0 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    <span className="text-sm font-bold text-slate-700">File Ready</span>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-100 rounded-lg p-3 mb-3">
                    <p className="text-xs font-bold text-emerald-700 break-all">{file.name}</p>
                    <p className="text-xs text-emerald-600 mt-1">{(file.size / (1024 * 1024)).toFixed(2)} MB</p>
                    
                    <div className="mt-3 pt-3 border-t border-emerald-200/50 space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-600 font-medium">Total Rows Found:</span>
                        <span className="font-bold text-slate-800">{previewRows.length}</span>
                      </div>
                      {existingRegNos.size > 0 && (
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-red-500 font-medium">Already in DB (Skipped):</span>
                          <span className="font-bold text-red-600">{previewRows.filter(r => existingRegNos.has(r.registrationNo)).length}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-emerald-600 font-medium">New to Import:</span>
                        <span className="font-bold text-emerald-700">
                          {previewRows.length - previewRows.filter(r => existingRegNos.has(r.registrationNo)).length}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 mb-2">
                    <Target className="h-4 w-4 text-blue-500" />
                    <span className="text-sm font-bold text-slate-700">Entity Type</span>
                  </div>
                  <select value={entityType} onChange={e => setEntityType(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-400 transition-all">
                    <option value="Research Analyst (RA)">Research Analyst (RA)</option>
                    <option value="Investment Advisor (IA)">Investment Advisor (IA)</option>
                    <option value="Sub Broker">Sub Broker</option>
                    <option value="Manual">General / Unknown</option>
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1.5">Used for filtering in Segments later.</p>
                </div>

                {/* Progress */}
                {isImporting && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-2">
                      <span>{uploadProgress < 50 ? 'Uploading chunks...' : 'Server processing...'}</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-600 rounded-full transition-all duration-300"
                        style={{ width: `${uploadProgress}%` }} />
                    </div>
                  </div>
                )}

                {/* Status */}
                {importStatus && (
                  importStatus.success ? (
                    <div className="rounded-xl bg-emerald-500 text-white p-4 text-center">
                      <CheckCircle2 className="h-6 w-6 mx-auto mb-1" />
                      <p className="text-sm font-bold">{importStatus.message}</p>
                      {importStatus.count && <p className="text-xs mt-1 text-emerald-100">{importStatus.count} leads imported</p>}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-red-500 text-white p-4 text-center">
                      <AlertCircle className="h-6 w-6 mx-auto mb-1" />
                      <p className="text-sm font-bold">{importStatus.message}</p>
                    </div>
                  )
                )}

                {/* Action Buttons */}
                {!importStatus && (
                  <div className="space-y-2">
                    <button onClick={handleImport} disabled={isImporting}
                      className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white px-4 py-3 rounded-xl text-sm font-bold shadow-lg shadow-emerald-100 transition-all disabled:opacity-60">
                      {isImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                      {isImporting ? 'Streaming...' : 'Start Import'}
                    </button>
                    <button onClick={() => { setFile(null); setPreviewRows([]); setImportStatus(null); }}
                      disabled={isImporting}
                      className="w-full py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-500 hover:bg-slate-50 transition-all disabled:opacity-50">
                      Change File
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Preview Table */}
              <div className="flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white flex flex-col" style={{ maxHeight: '520px' }}>
                {/* Table Header + Filter */}
                <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-700">Data Preview</p>
                    <p className="text-xs text-slate-400">
                      Showing {pagedRows.length} of {filteredRows.length} rows
                      {previewFilter !== 'all' && ` (filtered)`}
                    </p>
                  </div>
                  {/* Filter Tabs */}
                  <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                    {[
                      { key: 'all', label: `All (${previewRows.length})` },
                      { key: 'new', label: `✅ New (${previewRows.filter(r => !r.registrationNo || !existingRegNos.has(r.registrationNo)).length})` },
                      { key: 'existing', label: `🔴 In DB (${previewRows.filter(r => r.registrationNo && existingRegNos.has(r.registrationNo)).length})` },
                    ].map(f => (
                      <button key={f.key}
                        onClick={() => { setPreviewFilter(f.key as any); setPreviewPage(1); }}
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all ${previewFilter === f.key ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-auto flex-1">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="sticky top-0 bg-white border-b border-slate-100 z-10">
                      <tr>
                        <th className="px-3 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-10">#</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Name</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Reg No</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Email</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Phone</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Location</th>
                        <th className="px-4 py-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {pagedRows.map((lead, idx) => {
                        const exists = lead.registrationNo && existingRegNos.has(lead.registrationNo);
                        const globalIdx = (previewPage - 1) * PAGE_SIZE + idx + 1;
                        return (
                          <tr key={idx} className={`transition-colors ${exists ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50/70'}`}>
                            <td className="px-3 py-2 text-slate-400 font-mono text-[10px] w-10">{globalIdx}</td>
                            <td className="px-4 py-2 font-semibold text-slate-800 max-w-[200px]" title={lead.name}>
                              <span className="truncate block max-w-[200px]">{lead.name}</span>
                            </td>
                            <td className={`px-4 py-2 font-mono text-[11px] ${exists ? 'text-red-500' : 'text-slate-500'}`}>{lead.registrationNo || '—'}</td>
                            <td className={`px-4 py-2 max-w-[160px] ${exists ? 'text-red-400' : 'text-slate-500'}`} title={lead.email || ''}>
                              <span className="truncate block max-w-[160px]">{lead.email || '—'}</span>
                            </td>
                            <td className={`px-4 py-2 ${exists ? 'text-red-400' : 'text-slate-500'}`}>{lead.phone || '—'}</td>
                            <td className={`px-4 py-2 ${exists ? 'text-red-400' : 'text-slate-500'}`}>
                              <span className={exists ? 'text-red-600 font-medium' : 'text-emerald-600 font-medium'}>{lead.state || '—'}</span>
                              {lead.city && <span className={`ml-1 ${exists ? 'text-red-400' : 'text-slate-400'}`}>/ {lead.city}</span>}
                            </td>
                            <td className="px-4 py-2">
                              {exists
                                ? <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-[9px] font-bold text-red-600 uppercase tracking-wider">In DB</span>
                                : <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-600 uppercase tracking-wider">New</span>
                              }
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* Pagination Footer */}
                {totalPages > 1 && (
                  <div className="border-t border-slate-100 px-4 py-2.5 bg-slate-50/50 flex items-center justify-between gap-2 shrink-0">
                    <span className="text-xs text-slate-500 font-medium">
                      Page {previewPage} of {totalPages} &nbsp;·&nbsp; {filteredRows.length} rows
                    </span>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setPreviewPage(1)} disabled={previewPage === 1}
                        className="px-2 py-1 text-[11px] font-bold rounded-lg border border-slate-200 text-slate-500 hover:bg-white disabled:opacity-40 transition-all">«</button>
                      <button onClick={() => setPreviewPage(p => Math.max(1, p - 1))} disabled={previewPage === 1}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-slate-200 text-slate-500 hover:bg-white disabled:opacity-40 transition-all">‹ Prev</button>
                      {/* Page numbers */}
                      {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                        const start = Math.max(1, Math.min(previewPage - 2, totalPages - 4));
                        const pg = start + i;
                        return pg <= totalPages ? (
                          <button key={pg} onClick={() => setPreviewPage(pg)}
                            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-all ${pg === previewPage ? 'bg-emerald-500 text-white border-emerald-500' : 'border-slate-200 text-slate-500 hover:bg-white'}`}>
                            {pg}
                          </button>
                        ) : null;
                      })}
                      <button onClick={() => setPreviewPage(p => Math.min(totalPages, p + 1))} disabled={previewPage === totalPages}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-slate-200 text-slate-500 hover:bg-white disabled:opacity-40 transition-all">Next ›</button>
                      <button onClick={() => setPreviewPage(totalPages)} disabled={previewPage === totalPages}
                        className="px-2 py-1 text-[11px] font-bold rounded-lg border border-slate-200 text-slate-500 hover:bg-white disabled:opacity-40 transition-all">»</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
