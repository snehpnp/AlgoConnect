import React from 'react';
import { BookOpen, X, AlertTriangle, HelpCircle, Server, CheckCircle2, ShieldAlert } from 'lucide-react';

interface BounceGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const BounceGuideModal: React.FC<BounceGuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  const bounceTypes = [
    {
      title: 'Hard Bounce - Domain Not Found',
      icon: <Server className="h-5 w-5 text-red-500" />,
      color: 'bg-red-50 border-red-100',
      why: 'The company\'s website or email server no longer exists. This usually happens if the company shut down or changed their domain name (e.g. from abc.com to abc.in).',
      solution: 'Use the "Re-Scrape" button. The system will search for their new website and extract the updated domain.'
    },
    {
      title: 'Hard Bounce - Address Not Found',
      icon: <HelpCircle className="h-5 w-5 text-orange-500" />,
      color: 'bg-orange-50 border-orange-100',
      why: 'The email domain exists, but the specific person or inbox (e.g. rahul@abc.com) has been deleted or the employee left the company.',
      solution: 'Scrape for a different contact email (like info@abc.com) or manually call the company to get a new email.'
    },
    {
      title: 'Blocked - Spam or Policy',
      icon: <ShieldAlert className="h-5 w-5 text-purple-500" />,
      color: 'bg-purple-50 border-purple-100',
      why: 'Their email server thinks our email is spam, or they have strict firewall policies that block external automated emails.',
      solution: 'Change the email content, remove spammy keywords, and try sending from a different authenticated domain/IP.'
    },
    {
      title: 'Soft Bounce - Mailbox Full',
      icon: <AlertTriangle className="h-5 w-5 text-amber-500" />,
      color: 'bg-amber-50 border-amber-100',
      why: 'The recipient\'s inbox is full and cannot accept new emails right now. This is a temporary issue.',
      solution: 'You don\'t need to change the email. Just wait a few days and try sending the campaign again.'
    },
    {
      title: 'Unknown Bounce',
      icon: <HelpCircle className="h-5 w-5 text-slate-500" />,
      color: 'bg-slate-50 border-slate-200',
      why: 'The recipient server rejected the email but did not provide a clear error code.',
      solution: 'Treat it like a Hard Bounce. Re-scrape to see if a newer email address is available.'
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="relative w-full max-w-3xl max-h-[85vh] flex flex-col bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-6 py-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center border border-white/10 shadow-inner">
              <BookOpen className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-white font-bold tracking-tight text-lg">Email Bounce Guide</h2>
              <p className="text-slate-400 text-xs mt-0.5">Understand why emails fail and how to fix them</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors bg-white/5 hover:bg-white/10 p-2 rounded-xl">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto bg-slate-50/50 space-y-4">
          {bounceTypes.map((item, idx) => (
            <div key={idx} className={`rounded-2xl border p-5 ${item.color} shadow-sm transition-all hover:shadow-md`}>
              <div className="flex items-center gap-3 mb-3">
                <div className="bg-white p-2 rounded-xl shadow-sm">
                  {item.icon}
                </div>
                <h3 className="font-bold text-slate-800">{item.title}</h3>
              </div>
              
              <div className="grid sm:grid-cols-2 gap-4 mt-2">
                <div className="bg-white/60 rounded-xl p-4 border border-black/5">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                    <AlertTriangle className="h-3 w-3" /> Why this happens
                  </p>
                  <p className="text-sm text-slate-700 leading-relaxed font-medium">
                    {item.why}
                  </p>
                </div>
                <div className="bg-white/60 rounded-xl p-4 border border-black/5">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" /> How to fix it
                  </p>
                  <p className="text-sm text-slate-700 leading-relaxed font-medium">
                    {item.solution}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
