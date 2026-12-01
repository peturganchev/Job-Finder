import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { LanguageProvider, useT } from './i18n';
import { shellStrings } from './i18n/strings/shell';
import { Navbar } from './components/Navbar';
import { MobileNav } from './components/MobileNav';
import { AuthModal } from './components/AuthModal';
import { WaitlistModal } from './components/WaitlistModal';
import { WaitlistAdminModal } from './components/WaitlistAdminModal';
import { JobsView } from './components/JobsView';
import { ApplicationsView } from './components/ApplicationsView';
import { ProfileView } from './components/ProfileView';
import { InsightsView } from './components/InsightsView';
import { SettingsView } from './components/SettingsView';
import { RoadmapPortfolioView } from './components/RoadmapPortfolioView';
import { PrivacyView } from './components/PrivacyView';
import { apiFetchJobs, apiUpdateJobStatus, apiDeleteJob, apiFetchMarketStats, apiGetSettings, apiCheckHealth, apiWakeBackend } from './lib/api';
import type { Job, ApplicationStatus, MarketStats } from './types';

const PAGE = 'max-w-6xl mx-auto px-4 sm:px-6 py-8';
const TABS = ['jobs', 'applications', 'profile', 'insights', 'settings', 'roadmap'];

function lastScanLabel(
  jobs: Job[],
  t: (key: 'lastScanMin' | 'lastScanHours' | 'lastScanDays', vars: { n: number }) => string,
): string | null {
  const times = jobs.map((j) => Date.parse(j.scraped_at || '')).filter((t) => !Number.isNaN(t));
  if (times.length === 0) return null;
  const minutes = Math.max(0, Math.round((Date.now() - Math.max(...times)) / 60000));
  if (minutes < 60) return t('lastScanMin', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('lastScanHours', { n: hours });
  return t('lastScanDays', { n: Math.round(hours / 24) });
}


function AppContent() {
  const { user, session, loading: authLoading, isWaitlistAdmin } = useAuth();
  const { applyServerTheme } = useTheme();
  const { showError, showInfo } = useToast();
  const t = useT(shellStrings);

  // 1. Detect if the user arrived via registration/invite link (?register=true, #register, or #type=invite)
  const initialInvite = (() => {
    try {
      const search = window.location.search || '';
      const hash = window.location.hash || '';

      // Check search query (e.g. ?register=true&email=...)
      if (search.includes('register') || search.includes('email=')) {
        const params = new URLSearchParams(search);
        return {
          isInvite: true,
          email: params.get('email') || '',
          mode: 'signup' as const,
        };
      }

      // Check hash (e.g. #register?email=... or #register)
      if (hash.startsWith('#register')) {
        const queryPart = hash.includes('?') ? hash.split('?')[1] : '';
        const params = new URLSearchParams(queryPart);
        return {
          isInvite: true,
          email: params.get('email') || '',
          mode: 'signup' as const,
        };
      }

      // Check Supabase invite/recovery token (e.g. #type=invite or #type=recovery)
      if (hash.includes('type=invite') || hash.includes('type=recovery')) {
        return {
          isInvite: true,
          email: '',
          mode: 'signup' as const,
        };
      }
    } catch {
      // ignore
    }
    return { isInvite: false, email: '', mode: 'signin' as const };
  })();

  const [currentTab, setCurrentTab] = useState<string>(() => {
    try {
      if (!initialInvite.isInvite) {
        const hash = window.location.hash.replace('#', '');
        if (hash && TABS.includes(hash)) {
          return hash;
        }
        const saved = localStorage.getItem('jobfinder_active_tab');
        if (saved && TABS.includes(saved)) {
          return saved;
        }
      }
    } catch {
      // ignore
    }
    return 'jobs';
  });

  // Modals state initialized directly from URL!
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(initialInvite.isInvite);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>(initialInvite.mode);
  const [authModalEmail, setAuthModalEmail] = useState<string>(initialInvite.email ? decodeURIComponent(initialInvite.email) : '');
  const [isWaitlistOpen, setIsWaitlistOpen] = useState<boolean>(false);
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(false);
  const [isPrivacyRoute, setIsPrivacyRoute] = useState<boolean>(() =>
    window.location.pathname.replace(/\/+$/, '') === '/privacy'
  );

  useEffect(() => {
    const onPop = () => setIsPrivacyRoute(window.location.pathname.replace(/\/+$/, '') === '/privacy');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openPrivacy = useCallback(() => {
    if (window.location.pathname.replace(/\/+$/, '') !== '/privacy') {
      window.history.pushState({}, '', '/privacy');
    }
    setIsPrivacyRoute(true);
  }, []);

  const closePrivacy = useCallback(() => {
    if (window.location.pathname.replace(/\/+$/, '') === '/privacy') {
      window.history.pushState({}, '', '/');
    }
    setIsPrivacyRoute(false);
  }, []);

  const handleSelectTab = useCallback(
    (tab: string) => {
      if (isPrivacyRoute) closePrivacy();
      setCurrentTab(tab);
    },
    [isPrivacyRoute, closePrivacy]
  );

  const handleOpenAuth = (mode: 'signin' | 'signup' = 'signin', email: string = '') => {
    setAuthModalMode(mode);
    setAuthModalEmail(email);
    setIsAuthOpen(true);
  };

  // Job shown in the detail pane of "Обяви" (also opened from "Кандидатури")
  const [selectedJobId, setSelectedJobId] = useState<string | number | null>(null);
  const [returnTab, setReturnTab] = useState<string | null>(null);

  // Jobs data (always loaded fresh from the API for the signed-in user)
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loadingJobs, setLoadingJobs] = useState<boolean>(true);

  // Market stats data for insights tab
  const [marketStats, setMarketStats] = useState<MarketStats | null>(null);
  const [loadingStats, setLoadingStats] = useState<boolean>(false);

  // FastAPI health check & wakeup state
  const [apiHealthy, setApiHealthy] = useState<boolean>(false);
  const [apiWaking, setApiWaking] = useState<boolean>(false);

  // Always use the latest access token without re-creating callbacks on every token refresh
  const tokenRef = useRef<string | undefined>(session?.access_token);
  useEffect(() => {
    tokenRef.current = session?.access_token;
  }, [session?.access_token]);

  // Monotonic counter: only the most recent jobs request may update the state
  const jobsRequestId = useRef(0);

  // Load jobs from API
  const loadJobs = useCallback(async () => {
    const requestId = ++jobsRequestId.current;
    setLoadingJobs(true);
    try {
      // High limit: scans add jobs, and saved/applied ones must never fall off the list.
      const data = await apiFetchJobs({ limit: 1000 }, tokenRef.current);
      if (requestId !== jobsRequestId.current) return; // stale response
      setJobs(data.jobs || []);
      setApiHealthy(true);
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      if (requestId === jobsRequestId.current) setLoadingJobs(false);
    }
  }, []);

  // Wake FastAPI backend on Render
  const handleWakeBackend = useCallback(async () => {
    if (apiWaking || apiHealthy) return;
    setApiWaking(true);
    showInfo(t('waking'));
    try {
      const ok = await apiWakeBackend(() => {});
      setApiWaking(false);
      if (ok) {
        setApiHealthy(true);
        loadJobs();
      } else {
        showError(t('wakeSlow'));
      }
    } catch (err) {
      console.error('Error waking backend:', err);
      setApiWaking(false);
      showError(t('wakeDown'));
    }
  }, [apiWaking, apiHealthy, showInfo, showError, loadJobs, t]);

  // Load market statistics (with deduplication support)
  const loadStats = useCallback(async (deduplicate: boolean = true) => {
    setLoadingStats(true);
    try {
      const data = await apiFetchMarketStats(deduplicate, tokenRef.current);
      setMarketStats(data);
      setApiHealthy(true);
    } catch (err) {
      console.error('Error fetching market stats:', err);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const activeTab = currentTab;

  useEffect(() => {
    try {
      if (!initialInvite.isInvite) {
        localStorage.setItem('jobfinder_active_tab', activeTab);
        window.location.hash = activeTab;
      }
    } catch {
      // ignore
    }
  }, [activeTab, initialInvite.isInvite]);

  const [activeSources, setActiveSources] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('jf_active_sources');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((s: string) => s.replace('.', '_'));
        }
      }
    } catch {}
    return [
      'dev_bg',
      'jobs_bg',
      'linkedin',
      'euremotejobs',
      'hackernews',
      'himalayas',
      'remoteok',
      'weworkremotely',
    ];
  });
  const [maxJobsPerSource, setMaxJobsPerSource] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('jf_max_jobs_per_source');
      if (saved) return Number(saved) || 25;
    } catch {}
    return 25;
  });

  // Load settings on login to sync UI Mode, Sources, and Limits
  const loadSettings = useCallback(async () => {
    try {
      const data = await apiGetSettings(tokenRef.current);
      if (data.theme) {
        applyServerTheme(data.theme);
      }
      if (data.active_sources && data.active_sources.length > 0) {
        const normalized = data.active_sources.map((s) => s.replace('.', '_'));
        setActiveSources(normalized);
        localStorage.setItem('jf_active_sources', JSON.stringify(normalized));
      }
      if (data.max_jobs_per_source) {
        setMaxJobsPerSource(data.max_jobs_per_source);
        localStorage.setItem('jf_max_jobs_per_source', String(data.max_jobs_per_source));
      }
      setApiHealthy(true);
    } catch (err) {
      console.error('Failed to load settings in App:', err);
    }
  }, [applyServerTheme]);

  // Initial health check & auto-wake on mount
  const wakeTriggeredRef = useRef(false);
  useEffect(() => {
    if (wakeTriggeredRef.current) return;
    wakeTriggeredRef.current = true;
    apiCheckHealth().then((isHealthy) => {
      if (isHealthy) {
        setApiHealthy(true);
      } else {
        handleWakeBackend();
      }
    });
  }, [handleWakeBackend]);

  const currentUserId = user?.id ?? null;
  const [prevAuthUserId, setPrevAuthUserId] = useState<string | null>(currentUserId);
  if (prevAuthUserId !== currentUserId) {
    setPrevAuthUserId(currentUserId);
    setJobs([]);
    setMarketStats(null);
    setSelectedJobId(null);
    setReturnTab(null);
    if (!currentUserId) {
      setLoadingJobs(false);
      setLoadingStats(false);
    }
  }

  useEffect(() => {
    if (!currentUserId) return;
    const initTimer = setTimeout(() => {
      loadJobs();
    }, 0);
    const timer = setTimeout(() => {
      loadSettings();
      loadStats();
    }, 400);
    return () => {
      clearTimeout(initTimer);
      clearTimeout(timer);
    };
  }, [currentUserId, loadJobs, loadStats, loadSettings]);

  // Auto-refresh whenever the user returns to the jobs tab
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (currentUserId && activeTab === 'jobs' && prevTabRef.current !== 'jobs') {
      const refreshTimer = setTimeout(() => {
        loadJobs();
      }, 0);
      prevTabRef.current = activeTab;
      return () => clearTimeout(refreshTimer);
    }
    prevTabRef.current = activeTab;
  }, [activeTab, currentUserId, loadJobs]);

  // Optimistic status update; on failure only this job is restored.
  const handleStatusChange = async (jobId: string | number, newStatus: ApplicationStatus) => {
    const before = jobs.find((j) => j.id === jobId);
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: newStatus, updated_at: new Date().toISOString() } : j))
    );
    try {
      await apiUpdateJobStatus(jobId, newStatus, session?.access_token);
    } catch (err) {
      console.error('Status update failed, rolling back:', err);
      if (before) setJobs((prev) => prev.map((j) => (j.id === jobId ? before : j)));
      showError(t('statusNotSaved'));
    }
  };

  const handleDeleteJob = async (jobId: string | number) => {
    const before = jobs;
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    setSelectedJobId(null);
    try {
      await apiDeleteJob(jobId, session?.access_token);
    } catch (err) {
      console.error('Job delete failed:', err);
      setJobs(before);
      showError(t('deleteFailed'));
    }
  };

  const handleCoverLetter = (jobId: string | number, coverLetter: string) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, cover_letter: coverLetter } : j)));
  };

  // Where "Назад" in the job detail should go (it can be opened from Кандидатури)

  const counts = {
    jobs: jobs.filter((j) => j.status === 'new').length,
    applications: jobs.filter((j) => !['new', 'rejected', 'archived'].includes(j.status)).length,
  };
  // "Обяви" is a split pane that scrolls inside itself; every other screen scrolls the main area.
  const lockedMain = !isPrivacyRoute && Boolean(user) && activeTab === 'jobs';

  if (authLoading && !isPrivacyRoute) {
    return (
      <div className="h-dvh flex items-center justify-center bg-bg text-muted" role="status">
        {t('loading')}
      </div>
    );
  }

  return (
    <div className="h-dvh flex flex-col bg-bg text-ink font-sans">
      <Navbar
        currentTab={isPrivacyRoute ? '' : activeTab}
        onSelectTab={handleSelectTab}
        onOpenAuth={() => handleOpenAuth('signin')}
        onOpenWaitlist={() => setIsWaitlistOpen(true)}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onOpenPrivacy={openPrivacy}
        apiHealthy={apiHealthy}
        apiWaking={apiWaking}
        onWakeBackend={handleWakeBackend}
        counts={counts}
        lastScanLabel={lastScanLabel(jobs, t)}
      />

      <main
        className={`flex-1 min-h-0 w-full ${
          lockedMain ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {isPrivacyRoute ? (
          <PrivacyView onBack={closePrivacy} />
        ) : !user ? (
          <section className="max-w-xl mx-auto px-6 py-16 sm:py-24 flex flex-col gap-6">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.05]">
              {t('heroTitle')}
            </h1>
            <p className="text-lg text-muted max-w-[52ch]">
              {t('heroBody')}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleOpenAuth('signin')}
                className="min-h-[48px] px-6 rounded-lg bg-accent text-on-accent font-bold"
              >
                {t('signIn')}
              </button>
              <button
                type="button"
                onClick={() => setIsWaitlistOpen(true)}
                className="min-h-[48px] px-6 rounded-lg border border-line text-ink font-semibold hover:bg-subtle"
              >
                {t('requestAccess')}
              </button>
            </div>
            <p className="text-sm text-muted">
              {t('inviteOnly')}{' '}
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  openPrivacy();
                }}
                className="font-semibold text-ink underline underline-offset-[3px]"
              >
                {t('privacy')}
              </a>
            </p>
          </section>
        ) : (
          <Fragment key={currentUserId ?? 'anon'}>
            {activeTab === 'jobs' && (
              <div className="h-full max-w-[1360px] mx-auto px-4 sm:px-6 py-4 sm:py-6">
              <JobsView
                jobs={jobs}
                loading={loadingJobs}
                onRefresh={loadJobs}
                onStatusChange={handleStatusChange}
                authToken={session?.access_token}
                activeSources={activeSources}
                maxJobsPerSource={maxJobsPerSource}
                selectedJobId={selectedJobId}
                onSelectedJobChange={(id) => {
                  setSelectedJobId(id);
                  if (id === null && returnTab) {
                    setCurrentTab(returnTab);
                    setReturnTab(null);
                  }
                }}
                onCoverLetter={handleCoverLetter}
                onDelete={handleDeleteJob}
              />
              </div>
            )}

            {activeTab === 'applications' && (
              <ApplicationsView
                jobs={jobs}
                onStatusChange={handleStatusChange}
                onOpenJob={(job) => {
                  setSelectedJobId(job.id);
                  setReturnTab('applications');
                  setCurrentTab('jobs');
                }}
              />
            )}

            {activeTab === 'roadmap' && isWaitlistAdmin && <div className={PAGE}><RoadmapPortfolioView /></div>}

            {activeTab === 'profile' && <div className={PAGE}><ProfileView /></div>}

            {activeTab === 'insights' && (
              <div className={PAGE}>
              <InsightsView
                stats={marketStats}
                jobs={jobs}
                loadingStats={loadingStats}
                onRefreshStats={loadStats}
              />
              </div>
            )}

            {activeTab === 'settings' && (
              <div className={PAGE}>
              <SettingsView
                onOpenAdmin={() => setIsAdminOpen(true)}
                onSettingsSaved={(newSources, newMaxJobs) => {
                  setActiveSources(newSources);
                  setMaxJobsPerSource(newMaxJobs);
                }}
              />
              </div>
            )}
          </Fragment>
        )}
      </main>

      {user && <MobileNav currentTab={isPrivacyRoute ? '' : activeTab} onSelectTab={handleSelectTab} counts={counts} />}

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onOpenWaitlist={() => setIsWaitlistOpen(true)}
        initialMode={authModalMode}
        prefilledEmail={authModalEmail}
      />

      <WaitlistModal isOpen={isWaitlistOpen} onClose={() => setIsWaitlistOpen(false)} />

      <WaitlistAdminModal isOpen={isAdminOpen} onClose={() => setIsAdminOpen(false)} />
    </div>
  );
}

export function App() {
  return (
    <LanguageProvider>
    <AuthProvider>
      <ThemeProvider>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </ThemeProvider>
    </AuthProvider>
    </LanguageProvider>
  );
}

export default App;
