/**
 * API client library for Job-Finder v2 FastAPI backend.
 */
import { API_BASE_URL, supabase } from './supabase';
import { getLang } from '../i18n';
import { apiText } from '../i18n/strings/api';
import type { Job, MarketStats, KeywordHelperAnswers, KeywordHelperResponse } from '../types';

export interface JobListResponse {
  jobs: Job[];
  total: number;
}

export interface SearchStartResponse {
  task_id: string;
  status: string;
  progress: number;
  logs: string[];
  jobs_found: number;
}

export interface SearchStatusResponse {
  task_id: string;
  status: string;
  progress: number;
  logs: string[];
  jobs_found: number;
  error?: string | null;
}

export interface CVParseResult {
  name?: string;
  current_title?: string;
  summary?: string;
  current_skills: string[];
  experience_years?: number;
  target_roles: string[];
  languages: string[];
  raw_text?: string;
  success: boolean;
}

export interface CoverLetterResponse {
  job_id?: string | number | null;
  cover_letter: string;
  success: boolean;
}

function getHeaders(token?: string | null): HeadersInit {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    'X-UI-Language': getLang(),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Executes a fetch request with automatic retries for cold-start delays (502, 503, 504),
 * rate limits (429), and network wakeup failures common on free-tier cloud backends like Render.
 */
export async function fetchWithColdStartRetry(
  url: string,
  options?: RequestInit,
  maxRetries: number = 7,
  initialDelayMs: number = 2000
): Promise<Response> {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, options);
      // A real rate limit (X-Rate-Limited) is not a cold start: return it instead of retrying.
      const rateLimited = res.status === 429 && res.headers.get('X-Rate-Limited') === '1';
      if (!rateLimited && [429, 502, 503, 504].includes(res.status) && attempt < maxRetries) {
        const delay = res.status === 429
          ? Math.min(3500 * Math.pow(1.3, attempt), 8000)
          : Math.min(initialDelayMs * Math.pow(1.25, attempt), 5000);
        console.warn(`[ColdStart] Received HTTP ${res.status} from ${url}. Retrying in ${Math.round(delay)}ms (attempt ${attempt + 1}/${maxRetries})...`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      return res;
    } catch (err: any) {
      lastError = err;
      if (attempt < maxRetries && (err.name === 'TypeError' || err.message?.includes('fetch') || err.message?.includes('network') || err.message?.includes('Failed'))) {
        const delay = Math.min(initialDelayMs * Math.pow(1.25, attempt), 5000);
        console.warn(`[ColdStart] Network connection failed for ${url}. Retrying in ${Math.round(delay)}ms...`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      break;
    }
  }
  throw lastError || new Error(`Failed to connect to ${url}`);
}

/** Check health of FastAPI backend server */
export async function apiCheckHealth(): Promise<boolean> {
  try {
    const res = await fetchWithColdStartRetry(`${API_BASE_URL}/api/health`, { method: 'GET' }, 3, 1000);
    if (!res.ok) {
      return false;
    }
    const data = await res.json().catch(() => null);
    const status = typeof data?.status === 'string' ? data.status.toLowerCase() : '';
    return status === 'healthy' || status === 'ok';
  } catch {
    return false;
  }
}

/**
 * Polls backend health every 3500ms up to 14 attempts (~50s) to wake cold cloud backends (e.g. Render).
 */
export async function apiWakeBackend(
  onProgress?: (attempt: number, maxAttempts: number) => void
): Promise<boolean> {
  const maxAttempts = 14;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const healthy = await apiCheckHealth();
    if (healthy) {
      return true;
    }
    onProgress?.(attempt, maxAttempts);
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 3500));
    }
  }
  return false;
}

/** Fetch jobs with optional filtering */
export async function apiFetchJobs(
  params?: {
    status?: string;
    min_score?: number;
    source?: string;
    search_keyword?: string;
    limit?: number;
  },
  token?: string | null
): Promise<JobListResponse> {
  const query = new URLSearchParams();
  if (params?.status) query.append('status', params.status);
  if (params?.min_score !== undefined) query.append('min_score', params.min_score.toString());
  if (params?.source) query.append('source', params.source);
  if (params?.search_keyword) query.append('search_keyword', params.search_keyword);
  if (params?.limit) query.append('limit', params.limit.toString());

  const url = `${API_BASE_URL}/api/jobs${query.toString() ? `?${query.toString()}` : ''}`;
  const res = await fetchWithColdStartRetry(url, { headers: getHeaders(token) }, 5, 2000);
  if (!res.ok) {
    throw new Error(`Failed to fetch jobs: ${res.statusText}`);
  }
  return res.json();
}

/** Update application status */
export async function apiUpdateJobStatus(
  jobId: string | number,
  newStatus: string,
  token?: string | null
): Promise<{ success: boolean; message: string }> {
  const url = `${API_BASE_URL}/api/jobs/${jobId}/status`;
  const res = await fetchWithColdStartRetry(
    url,
    {
      method: 'PATCH',
      headers: getHeaders(token),
      body: JSON.stringify({ status: newStatus }),
    },
    4,
    1500
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to update status`);
  }
  return res.json();
}

/** Delete a job */
export async function apiDeleteJob(
  jobId: string | number,
  token?: string | null
): Promise<{ success: boolean }> {
  const url = `${API_BASE_URL}/api/jobs/${jobId}`;
  const res = await fetchWithColdStartRetry(
    url,
    {
      method: 'DELETE',
      headers: getHeaders(token),
    },
    4,
    1500
  );
  if (!res.ok) {
    throw new Error(`Failed to delete job`);
  }
  return res.json();
}

/** Generate a customized cover letter */
export async function apiGenerateCoverLetter(
  payload: {
    job_id?: string | number;
    title?: string;
    company?: string;
    description?: string;
    profile_data?: Record<string, unknown>;
  },
  token?: string | null
): Promise<CoverLetterResponse> {
  const url = `${API_BASE_URL}/api/jobs/cover-letter`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to generate cover letter`);
  }
  return res.json();
}

/** Start asynchronous scraping search with automatic cold-start retry */
export async function apiStartSearch(
  payload: {
    keywords?: string[];
    sources?: string[];
    max_jobs?: number;
    clear_new?: boolean;
    clear_all?: boolean;
  },
  token?: string | null
): Promise<SearchStartResponse> {
  const url = `${API_BASE_URL}/api/search/start`;
  const res = await fetchWithColdStartRetry(
    url,
    {
      method: 'POST',
      headers: getHeaders(token),
      body: JSON.stringify(payload),
    },
    7,
    2000
  );

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    let errorMsg = `HTTP ${res.status}: ${apiText('searchStartFailed')}`;
    if (data?.detail) {
      if (typeof data.detail === 'string') {
        errorMsg = data.detail;
      } else if (Array.isArray(data.detail)) {
        errorMsg = data.detail.map((d: any) => d.msg || JSON.stringify(d)).join(', ');
      }
    }
    throw new Error(errorMsg);
  }

  return res.json();
}

/** Re-check saved jobs against the current skills and roadmap (no AI) */
export async function apiRecomputeSkills(
  token?: string | null
): Promise<{ updated: number; total: number }> {
  const res = await fetch(`${API_BASE_URL}/api/jobs/recompute-skills`, {
    method: 'POST',
    headers: getHeaders(token),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err.detail === 'string' ? err.detail : `Failed to recalculate coverage (HTTP ${res.status})`);
  }
  return res.json();
}

/** Ask the AI helper for keyword suggestions */
export async function apiSuggestKeywords(
  answers: KeywordHelperAnswers,
  token?: string | null
): Promise<KeywordHelperResponse> {
  const url = `${API_BASE_URL}/api/cv/suggest-keywords`;
  const res = await fetchWithColdStartRetry(
    url,
    { method: 'POST', headers: getHeaders(token), body: JSON.stringify(answers) },
    2,
    2000
  );
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    let errorMsg = `HTTP ${res.status}: ${apiText('aiHelpFailed')}`;
    if (typeof data?.detail === 'string') errorMsg = data.detail;
    else if (Array.isArray(data?.detail)) errorMsg = data.detail.map((d: any) => d.msg || JSON.stringify(d)).join(', ');
    throw new Error(errorMsg);
  }
  return res.json();
}

/** Get search task status and logs */
export async function apiGetSearchStatus(
  taskId: string,
  token?: string | null
): Promise<SearchStatusResponse> {
  const url = `${API_BASE_URL}/api/search/status/${taskId}`;
  const res = await fetchWithColdStartRetry(url, { headers: getHeaders(token) }, 3, 1000);
  if (!res.ok) {
    throw new Error(`Failed to get search task status`);
  }
  return res.json();
}

/** Parse CV from text or PDF file */
export async function apiParseCV(
  formData: FormData,
  token?: string | null
): Promise<CVParseResult> {
  const url = `${API_BASE_URL}/api/cv/parse`;
  const headers: HeadersInit = {
    'X-UI-Language': getLang(),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let res: Response;
  try {
    res = await fetchWithColdStartRetry(
      url,
      {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      },
      3,
      2000
    );
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        getLang() === 'bg'
          ? 'Анализът на CV отне твърде дълго. Провери Gemini модела/ключа в Настройки и опитай пак.'
          : 'CV analysis timed out. Check your Gemini model/key in Settings and try again.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to parse CV`);
  }
  return res.json();
}

/** Parse CV from plain text */
export async function apiParseCVText(
  text: string,
  token?: string | null
): Promise<CVParseResult> {
  const url = `${API_BASE_URL}/api/cv/parse-text`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to parse CV text`);
  }
  return res.json();
}

/** Fetch market statistics */
export async function apiFetchMarketStats(
  deduplicate: boolean = true,
  token?: string | null
): Promise<MarketStats> {
  const url = `${API_BASE_URL}/api/market/stats?deduplicate=${deduplicate}`;
  const res = await fetchWithColdStartRetry(url, { headers: getHeaders(token) }, 4, 1500);
  if (!res.ok) {
    throw new Error(`Failed to fetch market stats`);
  }
  return res.json();
}

/** Fetch or generate AI market insights report */
export async function apiFetchMarketReport(
  limit: number = 40,
  token?: string | null
): Promise<{ report: string; generated_at: string }> {
  const url = `${API_BASE_URL}/api/market/report?limit=${limit}`;
  const res = await fetchWithColdStartRetry(url, { headers: getHeaders(token) }, 4, 1500);
  if (!res.ok) {
    throw new Error(`Failed to fetch market report`);
  }
  return res.json();
}


export interface SettingsData {
  gemini_api_key_masked?: string | null;
  gemini_model: string;
  available_models: string[];
  blacklist_title: string[];
  blacklist_companies: string[];
  search_keywords: string[];
  active_sources: string[];
  max_jobs_per_source: number;
  location: string;
  remote_location: string;
  roadmap_progress: Record<string, unknown>;
  ui_mode?: 'simple' | 'pro';
  theme?: 'dark' | 'light';
}

export interface GeminiVerifyResponse {
  valid: boolean;
  models: string[];
  message: string;
}

/** Fetch user settings: Supabase-first (~150ms), quick FastAPI fetch fallback (2500ms timeout), then sensible defaults */
export async function apiGetSettings(token?: string | null): Promise<SettingsData> {
  let isSignedIn = Boolean(token);
  let supabaseFailed = false;

  // 1. FIRST execute the Supabase query against 'user_settings' for immediate response
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    let userId = sessionData?.session?.user?.id;
    let userError: unknown = null;
    if (!userId && token) {
      const userResp = await supabase.auth.getUser(token);
      userId = userResp.data?.user?.id;
      userError = userResp.error;
    }
    if (sessionError || userError || (isSignedIn && !userId)) {
      supabaseFailed = true;
    }

    if (userId) {
      isSignedIn = true;
      // gemini_api_key is not readable from the browser (migration 007); only its masked form.
      const { data: row, error: sbError } = await supabase
        .from('user_settings')
        .select('gemini_api_key_masked, gemini_model, keywords, location, remote_location, sources, blacklist_titles, blacklist_companies, roadmap_progress, ui_mode, theme, max_jobs_per_source')
        .eq('user_id', userId)
        .maybeSingle();

      if (sbError) {
        supabaseFailed = true;
        console.warn('[apiGetSettings] Supabase query returned error:', sbError);
      } else if (row) {
        const rp = row.roadmap_progress || {};
        const uiPrefs = rp._ui_preferences || {};

        let activeSources = ['dev_bg', 'jobs_bg', 'linkedin', 'euremotejobs', 'hackernews', 'himalayas', 'remoteok', 'weworkremotely'];
        if (row.sources && typeof row.sources === 'object') {
          activeSources = Object.keys(row.sources).filter((k) => row.sources[k]);
        }

        const rawModel = (row.gemini_model || 'antigravity-preview-latest').trim();
        return {
          gemini_api_key_masked: row.gemini_api_key_masked || null,
          gemini_model: rawModel === 'antigravity' ? 'antigravity-preview-latest' : rawModel,
          available_models: [
            'antigravity-preview-latest',
            'gemini-3.8-flash',
            'gemini-3.5-flash',
            'gemini-3.5-flash-lite',
            'gemini-flash-lite-latest',
          ],
          blacklist_title: row.blacklist_titles || [],
          blacklist_companies: row.blacklist_companies || [],
          search_keywords: row.keywords || [],
          active_sources: activeSources,
          max_jobs_per_source: row.max_jobs_per_source || uiPrefs.max_jobs_per_source || 25,
          location: row.location || 'Bulgaria',
          remote_location: row.remote_location || 'Europe',
          roadmap_progress: rp,
          ui_mode: row.ui_mode || uiPrefs.ui_mode || 'simple',
          theme: row.theme || uiPrefs.theme || 'dark',
        };
      }
    }
  } catch (err) {
    supabaseFailed = true;
    console.warn('[apiGetSettings] Supabase-first query failed:', err);
  }

  // 2. If Supabase returns no row or user is not signed in, make ONE quick fetch with 2500ms timeout (no retries)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${API_BASE_URL}/api/settings`, {
        headers: getHeaders(token),
        signal: controller.signal,
      });
      if (res.ok) {
        return await res.json();
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn('[apiGetSettings] Quick FastAPI fetch failed/timed out:', err);
  }

  // Never hand empty defaults to a signed-in user when both reads failed, or a subsequent Save would wipe their data.
  if (isSignedIn && supabaseFailed) {
    throw new Error('Failed to load settings');
  }

  // 3. Return sensible defaults immediately
  return {
    gemini_api_key_masked: null,
    gemini_model: 'antigravity-preview-latest',
    available_models: [
      'antigravity-preview-latest',
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
    ],
    blacklist_title: [],
    blacklist_companies: [],
    search_keywords: [],
    active_sources: ['dev_bg', 'jobs_bg', 'linkedin', 'euremotejobs', 'hackernews', 'himalayas', 'remoteok', 'weworkremotely'],
    max_jobs_per_source: 25,
    location: 'Bulgaria',
    remote_location: 'Europe',
    roadmap_progress: {},
    ui_mode: 'simple',
    theme: 'dark',
  };
}

/** Update user settings */
export async function apiUpdateSettings(
  payload: {
    gemini_api_key?: string | null;
    gemini_model?: string;
    blacklist_title?: string[];
    blacklist_companies?: string[];
    search_keywords?: string[];
    active_sources?: string[];
    max_jobs_per_source?: number;
    location?: string;
    remote_location?: string;
    roadmap_progress?: Record<string, unknown>;
    ui_mode?: 'simple' | 'pro';
    theme?: 'dark' | 'light';
  },
  token?: string | null
): Promise<{ success: boolean; message: string }> {
  let supabaseUpsertSucceeded = false;

  // 1. Direct resilient upsert to Supabase 'user_settings' if an active user exists
  try {
    let activeUserId: string | null = null;
    const { data: sessionData } = await supabase.auth.getSession();
    activeUserId = sessionData?.session?.user?.id || null;
    if (!activeUserId) {
      const { data: userData } = await supabase.auth.getUser(token || undefined);
      activeUserId = userData?.user?.id || null;
    }

    if (activeUserId) {
      const supabasePayload: Record<string, any> = {
        user_id: activeUserId,
        updated_at: new Date().toISOString(),
      };

      if (payload.gemini_model !== undefined) {
        supabasePayload.gemini_model = payload.gemini_model.trim();
      }
      if (payload.blacklist_title !== undefined) {
        supabasePayload.blacklist_titles = payload.blacklist_title.map((t) => t.trim()).filter(Boolean);
      }
      if (payload.blacklist_companies !== undefined) {
        supabasePayload.blacklist_companies = payload.blacklist_companies.map((c) => c.trim()).filter(Boolean);
      }
      if (payload.search_keywords !== undefined) {
        supabasePayload.keywords = payload.search_keywords.map((k) => k.trim()).filter(Boolean);
      }
      if (payload.location !== undefined) {
        supabasePayload.location = payload.location.trim();
      }
      if (payload.remote_location !== undefined) {
        supabasePayload.remote_location = payload.remote_location.trim();
      }
      if (payload.active_sources !== undefined) {
        const activeSet = new Set(payload.active_sources.map((s) => s.replace('.', '_')));
        const sourcesObj: Record<string, boolean> = {};
        for (const src of ['dev_bg', 'jobs_bg', 'linkedin', 'euremotejobs', 'hackernews', 'himalayas', 'remoteok', 'weworkremotely']) {
          sourcesObj[src] = activeSet.has(src);
        }
        for (const src of payload.active_sources) {
          sourcesObj[src.replace('.', '_')] = true;
        }
        supabasePayload.sources = sourcesObj;
      }

      // Prepare roadmap_progress with embedded _ui_preferences only if read succeeded, to avoid wiping existing progress.
      let curRp: Record<string, any> | null = payload.roadmap_progress ? { ...payload.roadmap_progress } : null;
      if (!payload.roadmap_progress) {
        try {
          const { data: existingData, error: rpError } = await supabase
            .from('user_settings')
            .select('roadmap_progress')
            .eq('user_id', activeUserId)
            .maybeSingle();
          if (rpError) {
            console.warn('[apiUpdateSettings] Failed to read existing roadmap_progress; skipping write:', rpError);
          } else {
            curRp = (existingData?.roadmap_progress && typeof existingData.roadmap_progress === 'object')
              ? { ...existingData.roadmap_progress }
              : {};
          }
        } catch (rpErr) {
          console.warn('[apiUpdateSettings] Failed to read existing roadmap_progress; skipping write:', rpErr);
        }
      }

      if (curRp !== null) {
        const curUi: Record<string, any> = (curRp._ui_preferences && typeof curRp._ui_preferences === 'object')
          ? { ...curRp._ui_preferences }
          : {};

        if (payload.ui_mode !== undefined) {
          curUi.ui_mode = payload.ui_mode;
        } else if (!curUi.ui_mode) {
          curUi.ui_mode = (typeof window !== 'undefined' && window.localStorage?.getItem('jf_ui_mode')) || 'simple';
        }

        if (payload.theme !== undefined) {
          curUi.theme = payload.theme;
        } else if (!curUi.theme) {
          curUi.theme = (typeof window !== 'undefined' && window.localStorage?.getItem('jf_theme')) || 'dark';
        }

        if (payload.max_jobs_per_source !== undefined) {
          curUi.max_jobs_per_source = payload.max_jobs_per_source;
        } else if (curUi.max_jobs_per_source === undefined) {
          const storedMax = typeof window !== 'undefined' ? Number(window.localStorage?.getItem('jf_max_jobs_per_source')) : 0;
          curUi.max_jobs_per_source = storedMax || 25;
        }

        curRp._ui_preferences = curUi;
        supabasePayload.roadmap_progress = curRp;
      }

      const { error: sbError } = await supabase
        .from('user_settings')
        .upsert(supabasePayload, { onConflict: 'user_id' });

      if (sbError) {
        console.warn('[apiUpdateSettings] Direct Supabase upsert error:', sbError);
      } else {
        supabaseUpsertSucceeded = true;
      }
    }
  } catch (err) {
    console.warn('[apiUpdateSettings] Supabase sync attempt failed:', err);
  }

  // 2. Call FastAPI POST /api/settings (the only path that saves gemini_api_key)
  const keyInPayload = payload.gemini_api_key !== undefined;
  const url = `${API_BASE_URL}/api/settings`;
  try {
    const res = await fetchWithColdStartRetry(
      url,
      {
        method: 'POST',
        headers: getHeaders(token),
        body: JSON.stringify(payload),
      },
      6,
      2000
    );

    if (!res.ok) {
      if (supabaseUpsertSucceeded && !keyInPayload) {
        console.warn(`[apiUpdateSettings] FastAPI returned HTTP ${res.status}, but Supabase upsert succeeded. Returning fallback success.`);
        return { success: true, message: apiText('settingsSaved') };
      }
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to update settings');
    }

    return await res.json();
  } catch (apiErr: any) {
    if (supabaseUpsertSucceeded && !keyInPayload) {
      console.warn('[apiUpdateSettings] FastAPI call failed, but Supabase upsert succeeded:', apiErr);
      return { success: true, message: apiText('settingsSaved') };
    }
    throw apiErr;
  }
}

/** Verify a Gemini API Key */
export async function apiVerifyGeminiKey(
  apiKey: string,
  token?: string | null
): Promise<GeminiVerifyResponse> {
  const url = `${API_BASE_URL}/api/settings/verify-gemini`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({ api_key: apiKey }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Failed to verify key');
  }
  return res.json();
}

export interface WaitlistRequestItem {
  id: string;
  full_name: string;
  email: string;
  role?: string;
  target_job_title?: string;
  years_of_experience?: string;
  linkedin_url?: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at?: string;
  updated_at?: string;
}

export interface WaitlistActionResponse {
  success: boolean;
  message: string;
  invite_url?: string;
  email_sent: boolean;
}

export interface WhitelistCheckResponse {
  allowed: boolean;
  status: string;
  message: string;
}

/** Check if email is whitelisted for signup */
export async function apiCheckWaitlist(email: string): Promise<WhitelistCheckResponse> {
  const url = `${API_BASE_URL}/api/waitlist/check/${encodeURIComponent(email)}`;
  const failMsg =
    getLang() === 'bg'
      ? 'Неуспешна проверка на достъпа. Опитайте отново след малко.'
      : 'Could not verify waitlist access. Please try again shortly.';
  try {
    const res = await fetchWithColdStartRetry(url, { headers: getHeaders() }, 4, 1500);
    if (res.status === 429) {
      return { allowed: false, status: 'rate_limited', message: apiText('rateLimited') };
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const detail = typeof err?.detail === 'string' && err.detail.trim() ? err.detail : failMsg;
      return { allowed: false, status: 'error', message: detail };
    }
    return res.json();
  } catch {
    return { allowed: false, status: 'error', message: failMsg };
  }
}

/** Get all waitlist access requests (Admin only) */
export async function apiGetWaitlistRequests(token?: string | null): Promise<WaitlistRequestItem[]> {
  const url = `${API_BASE_URL}/api/waitlist/requests`;
  const res = await fetchWithColdStartRetry(url, { headers: getHeaders(token) }, 4, 1500);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || apiText('waitlistLoadFailed'));
  }
  return res.json();
}

/** Approve a waitlist request */
export async function apiApproveWaitlist(
  payload: { id: string; email?: string; full_name?: string },
  token?: string | null
): Promise<WaitlistActionResponse> {
  const url = `${API_BASE_URL}/api/waitlist/approve`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || apiText('approveFailed'));
  }
  return res.json();
}

/** Reject a waitlist request */
export async function apiRejectWaitlist(
  id: string,
  token?: string | null
): Promise<WaitlistActionResponse> {
  const url = `${API_BASE_URL}/api/waitlist/reject`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({ id }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || apiText('rejectFailed'));
  }
  return res.json();
}

