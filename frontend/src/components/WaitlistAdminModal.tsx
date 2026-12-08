import React, { useCallback, useEffect, useState } from 'react';
import { X, Check, Trash2, Clock, RefreshCw, AlertCircle, Copy, CheckCircle2, UserCheck, ExternalLink } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useT, useLang, localeOf } from '../i18n';
import { waitlistAdminStrings } from '../i18n/strings/waitlistAdmin';
import { apiGetWaitlistRequests, apiApproveWaitlist, apiRejectWaitlist, type WaitlistRequestItem } from '../lib/api';
import { isSafeHttpUrl } from '../lib/url';

interface WaitlistAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'pending' | 'approved' | 'rejected';

export const WaitlistAdminModal: React.FC<WaitlistAdminModalProps> = ({ isOpen, onClose }) => {
  const { session } = useAuth();
  const t = useT(waitlistAdminStrings);
  const { lang } = useLang();
  const [requests, setRequests] = useState<WaitlistRequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('pending');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiGetWaitlistRequests(session?.access_token);
      setRequests(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('loadError');
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }, [session, t]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    apiGetWaitlistRequests(session?.access_token)
      .then((data) => {
        if (active) {
          setRequests(data);
          setErrorMsg(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : t('loadError'));
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, session?.access_token, t]);

  const handleApprove = async (req: WaitlistRequestItem) => {
    setActionLoadingId(req.id);
    setErrorMsg(null);
    try {
      const res = await apiApproveWaitlist(
        { id: req.id, email: req.email, full_name: req.full_name },
        session?.access_token
      );
      // Update state: immediately updates status so it disappears from 'pending' tab
      setRequests((prev) =>
        prev.map((item) => (item.id === req.id ? { ...item, status: 'approved' } : item))
      );
      setSuccessMsg(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('approveError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReject = async (req: WaitlistRequestItem) => {
    setActionLoadingId(req.id);
    setErrorMsg(null);
    try {
      const res = await apiRejectWaitlist(req.id, session?.access_token);
      setRequests((prev) =>
        prev.map((item) => (item.id === req.id ? { ...item, status: 'rejected' } : item))
      );
      setSuccessMsg(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('rejectError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  const getInviteUrl = (email: string) => {
    return `https://job-finder.archevyn.dev/?register=true&email=${encodeURIComponent(email)}`;
  };

  const handleCopyInvite = async (req: WaitlistRequestItem) => {
    const url = getInviteUrl(req.email);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(req.id);
      setTimeout(() => setCopiedId(null), 2500);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : lang === 'bg'
            ? 'Линкът не можа да се копира в клипборда.'
            : 'Could not copy invite link to clipboard.'
      );
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const pendingList = requests.filter((r) => r.status === 'pending');
  const approvedList = requests.filter((r) => r.status === 'approved');
  const rejectedList = requests.filter((r) => r.status === 'rejected');

  const currentList =
    activeTab === 'pending'
      ? pendingList
      : activeTab === 'approved'
      ? approvedList
      : rejectedList;

  const secondaryBtn =
    'min-h-[44px] px-3.5 rounded border border-line bg-transparent text-ink hover:bg-subtle text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

  const tabs: { key: TabType; label: string; count: number }[] = [
    { key: 'pending', label: t('tabPending'), count: pendingList.length },
    { key: 'approved', label: t('tabApproved'), count: approvedList.length },
    { key: 'rejected', label: t('tabRejected'), count: rejectedList.length },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="waitlist-admin-title"
        className="relative w-full max-w-3xl max-h-[85vh] bg-surface border border-line rounded-lg shadow-sm flex flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 p-6 border-b border-line">
          <div>
            <h2 id="waitlist-admin-title" className="text-2xl font-extrabold tracking-tight text-ink">{t('title')}</h2>
            <p className="text-sm text-muted mt-1">
              {t('subtitle')}
              {pendingList.length > 0 && (
                <> · <span className="font-mono text-ink">{pendingList.length}</span> {t('pendingSuffix')}</>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={fetchRequests}
              disabled={loading}
              aria-label={t('reload')}
              title={t('reload')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted hover:text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('close')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted hover:text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex border-b border-line px-6" role="tablist">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tb.key}
              onClick={() => { setActiveTab(tb.key); setErrorMsg(null); setSuccessMsg(null); }}
              className={`min-h-[44px] pr-6 text-sm font-semibold border-b-2 -mb-px ${
                activeTab === tb.key ? 'text-ink border-ink' : 'text-muted border-transparent hover:text-ink'
              }`}
            >
              {tb.label} (<span className="font-mono">{tb.count}</span>)
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto flex-1 min-h-0">
          {errorMsg && (
            <div role="alert" className="mb-4 p-3 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div role="status" className="mb-4 p-3 rounded border border-line bg-subtle text-ink text-sm flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                aria-label={t('closeMessage')}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {currentList.length === 0 && !loading ? (
            <div className="text-center py-12 text-muted text-base">
              {activeTab === 'pending'
                ? t('emptyPending')
                : activeTab === 'approved'
                ? t('emptyApproved')
                : t('emptyRejected')}
            </div>
          ) : (
            <div className="divide-y divide-line">
              {currentList.map((req) => (
                <div key={req.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-ink text-base">{req.full_name}</span>
                      <span className="text-sm text-muted">({req.email})</span>
                      <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">
                        {req.status === 'approved' ? t('statusApproved') : req.status === 'rejected' ? t('statusRejected') : t('statusPending')}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-sm text-muted flex-wrap">
                      {req.target_job_title && (
                        <span>{t('role')} <strong className="text-ink">{req.target_job_title}</strong></span>
                      )}
                      {req.years_of_experience && (
                        <span>{t('experience')} <strong className="text-ink font-mono">{req.years_of_experience} {t('yearsShort')}</strong></span>
                      )}
                      {req.linkedin_url && isSafeHttpUrl(req.linkedin_url) && (
                        <a
                          href={req.linkedin_url.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] inline-flex items-center gap-1 text-ink underline underline-offset-2"
                        >
                          LinkedIn <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {req.created_at && (
                      <div className="flex items-center gap-1 text-sm text-muted">
                        <Clock className="w-3 h-3" />
                        <span>{t('submitted')} <span className="font-mono">{new Date(req.created_at).toLocaleString(localeOf(lang))}</span></span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeTab === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApprove(req)}
                          disabled={actionLoadingId === req.id}
                          className="min-h-[44px] px-3.5 rounded bg-accent text-on-accent text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === req.id ? t('approving') : t('approve')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(req)}
                          disabled={actionLoadingId === req.id}
                          className={secondaryBtn}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === req.id ? '...' : t('reject')}</span>
                        </button>
                      </>
                    )}

                    {activeTab === 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(req)}
                        className={secondaryBtn}
                        title={t('copyTitle')}
                      >
                        {copiedId === req.id ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{t('copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{t('copyInvite')}</span>
                          </>
                        )}
                      </button>
                    )}

                    {activeTab === 'rejected' && (
                      <button
                        type="button"
                        onClick={() => handleApprove(req)}
                        disabled={actionLoadingId === req.id}
                        className={secondaryBtn}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{t('approveAnyway')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
