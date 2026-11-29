import React, { useState, useEffect } from 'react';
import { Save, Loader2, ExternalLink, CheckCircle2, ChevronDown, ChevronUp, Link2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

type ProjectStatus = 'production' | 'in_progress' | 'planned';

const ROADMAP_VERSION = 2;
const ROADMAP_STORAGE_KEY = 'jobfinder_v2_main_roadmap';

const ROADMAP_SKILLS = [
  { id: 'sk_p1', level: 1, title: 'Prompt Engineering for Developers (Завършен)', default: true },
  { id: 'sk_p2', level: 1, title: 'AI-Assisted Prototyping (Build with Andrew)', default: false },
  { id: 'sk_p3', level: 1, title: 'AI Python for Beginners (Тестване & Дебъгване)', default: false },
  { id: 'sk_p4', level: 1, title: 'Spec-Driven Development с Coding Agents', default: false },

  { id: 'sk_p5', level: 2, title: '4-те Агентни Модела (Reflection, Tools, Plan, Multi-Agent)', default: false },
  { id: 'sk_p6', level: 2, title: 'Structured LLM Output (Стриктни JSON Схеми)', default: false },
  { id: 'sk_p7', level: 2, title: 'Agentic RAG & Document Routing (LlamaIndex)', default: false },
  { id: 'sk_p8', level: 2, title: 'Multi-Step Tool Execution & Контекстни Пайплайни', default: false },

  { id: 'sk_p9', level: 3, title: 'Evaluating AI Agents & Trajectory Tracing (Arize AI)', default: false },
  { id: 'sk_p10', level: 3, title: 'Production RAG Architecture & Evaluation (35h Track)', default: false },
  { id: 'sk_p11', level: 3, title: 'Model Context Protocol (MCP) с Anthropic', default: false },
  { id: 'sk_p12', level: 3, title: 'Agent Skills Workflows (Coding, Research & Data)', default: false },
];

const DEEPLEARNING_COURSES = [
  {
    level: 1,
    title: 'Ниво 1: Foundation (Prompting, AI Python & Spec-Driven Разработка)',
    courses: [
      {
        name: 'ChatGPT Prompt Engineering for Developers',
        by: 'DeepLearning.AI & OpenAI',
        meta: 'Завършен',
        url: 'https://www.deeplearning.ai/short-courses/chatgpt-prompt-engineering-for-developers/',
      },
      {
        name: 'Build with Andrew',
        by: 'DeepLearning.AI',
        meta: '1.5h · Introductory',
        url: 'https://www.deeplearning.ai/courses/build-with-andrew/',
      },
      {
        name: 'AI Python for Beginners',
        by: 'DeepLearning.AI',
        meta: '4.5h · Introductory',
        url: 'https://www.deeplearning.ai/short-courses/ai-python-for-beginners/',
      },
      {
        name: 'Spec-Driven Development with Coding Agents',
        by: 'JetBrains',
        meta: '1.3h · Beginner',
        url: 'https://www.deeplearning.ai/courses/spec-driven-development-with-coding-agents',
      },
    ],
  },
  {
    level: 2,
    title: 'Ниво 2: Core Track (Агентни Архитектури, Agentic RAG & Structured Output)',
    courses: [
      {
        name: 'Agentic AI with Andrew Ng',
        by: 'DeepLearning.AI',
        meta: '8.2h · Intermediate',
        url: 'https://www.deeplearning.ai/courses/agentic-ai/',
      },
      {
        name: 'Getting Structured LLM Output',
        by: 'DotTxt',
        meta: '1.5h · Intermediate',
        url: 'https://www.deeplearning.ai/short-courses/getting-structured-llm-output/',
      },
      {
        name: 'Building Agentic RAG with LlamaIndex',
        by: 'LlamaIndex',
        meta: '1h · Introductory',
        url: 'https://www.deeplearning.ai/short-courses/building-agentic-rag-with-llamaindex/',
      },
    ],
  },
  {
    level: 3,
    title: 'Ниво 3: Specialization & Production (Eval Harness, RAG & Anthropic)',
    courses: [
      {
        name: 'Evaluating AI Agents',
        by: 'Arize AI',
        meta: '2.5h · Introductory',
        url: 'https://www.deeplearning.ai/short-courses/evaluating-ai-agents/',
      },
      {
        name: 'Retrieval Augmented Generation (RAG) Course',
        by: 'DeepLearning.AI',
        meta: '35h · Explore more',
        url: 'https://www.deeplearning.ai/courses/retrieval-augmented-generation-rag/',
      },
      {
        name: 'MCP: Build Rich-Context AI Apps with Anthropic',
        by: 'Anthropic',
        meta: '2h · Explore more',
        url: 'https://www.deeplearning.ai/short-courses/mcp-build-rich-context-ai-apps-with-anthropic/',
      },
      {
        name: 'Agent Skills with Anthropic',
        by: 'Anthropic',
        meta: '2.5h · Explore more',
        url: 'https://www.deeplearning.ai/short-courses/agent-skills-with-anthropic/',
      },
    ],
  },
];

const PORTFOLIO_PROJECTS: Array<{
  id: string;
  name: string;
  defaultStatus: ProjectStatus;
  level: string;
  desc: string;
  stack: string[];
  proof: string;
}> = [
  {
    id: '1',
    name: '1. Job-Finder & Market Intelligence Agent',
    defaultStatus: 'production',
    level: 'Intermediate',
    desc: 'Автономна система за агрегиране и оценяване на AI/ML позиции (dev.bg, jobs.bg, LinkedIn, EU Remote Jobs, HackerNews) с FastAPI, Supabase RLS, Cloudflare Workers, React 19 и структуриран Gemini BYOK анализ.',
    stack: ['FastAPI', 'React 19', 'TypeScript', 'Supabase RLS', 'Cloudflare Workers', 'Gemini API'],
    proof: 'End-to-end Spec-Driven разработка, мулти-тенант сигурност и структуриран LLM изход.',
  },
  {
    id: '2',
    name: '2. Spec-Driven Coding Agent & Reusable Agent Skills',
    defaultStatus: 'planned',
    level: 'Beginner to Intermediate',
    desc: 'Колекция от специализирани Agent Skills и Spec-Driven работни потоци (spec -> plan -> test -> verify), които снабдяват кодиращи агенти с детерминистични правила и контекст без vibe coding.',
    stack: ['Spec-Driven Dev', 'Agent Skills', 'Python', 'pytest', 'Markdown Specs'],
    proof: 'Умение за изграждане на предвидими, поддържаеми системи с кодиращи агенти.',
  },
  {
    id: '3',
    name: '3. Personal Context & Knowledge Server (MCP Server)',
    defaultStatus: 'planned',
    level: 'Intermediate',
    desc: 'Персонализиран сървър по Model Context Protocol (MCP) на Anthropic, който излага локални ресурси, бази данни и инструменти със стриктни JSON схеми към AI клиенти и автономни агенти.',
    stack: ['Python', 'Anthropic MCP SDK', 'JSON Schema', 'Pydantic', 'FastAPI'],
    proof: 'Свързване на външен контекст и надеждни tool контракти към LLM приложения.',
  },
  {
    id: '4',
    name: '4. Agentic RAG Document Router & Research Assistant',
    defaultStatus: 'planned',
    level: 'Intermediate to Advanced',
    desc: 'Агентен RAG пайплайн с LlamaIndex, който интелигентно маршрутизира заявки между хетерогенни документи, синтезира отговори и прилага итеративни агентни модели (Reflection, Planning, Tool Use).',
    stack: ['LlamaIndex', 'Python', 'Agentic RAG', 'Structured Output', 'Vector Retrieval'],
    proof: 'Интелигентно извличане и маршрутизиране на сложни колекции от документи.',
  },
  {
    id: '5',
    name: '5. AI Agent Trajectory Eval & Tracing Harness',
    defaultStatus: 'planned',
    level: 'Intermediate to Advanced',
    desc: 'Систематична рамка за трасиране и оценка (benchmarking) на многостъпкови агентни траектории. Диагностицира грешки при извикване на инструменти, халюцинации, латентност и разход на токени.',
    stack: ['Arize Phoenix / Evals', 'OpenTelemetry', 'Python', 'pytest', 'JSON Schema'],
    proof: 'Eval-Driven инженерство и систематична диагностика на автономни AI агенти.',
  },
];

const STATUS_LABELS: Record<ProjectStatus, string> = {
  production: 'В производство',
  in_progress: 'В разработка',
  planned: 'Планиран',
};

const buildDefaultSkills = (): Record<string, boolean> => {
  const initial: Record<string, boolean> = {};
  ROADMAP_SKILLS.forEach((s) => {
    initial[s.id] = s.default;
  });
  return initial;
};

const buildDefaultProjectLinks = (): Record<string, string> => {
  const initial: Record<string, string> = {};
  PORTFOLIO_PROJECTS.forEach((p) => {
    initial[p.id] = '';
  });
  return initial;
};

const buildDefaultProjectStatuses = (): Record<string, ProjectStatus> => {
  const initial: Record<string, ProjectStatus> = {};
  PORTFOLIO_PROJECTS.forEach((p) => {
    initial[p.id] = p.defaultStatus;
  });
  return initial;
};

const isSafeHttpUrl = (value: string): boolean => /^https?:\/\/\S+/i.test(value.trim());

const parseStoredPayload = (raw: unknown) => {
  const defaultSkills = buildDefaultSkills();
  const defaultLinks = buildDefaultProjectLinks();
  const defaultStatuses = buildDefaultProjectStatuses();

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      skills: defaultSkills,
      links: defaultLinks,
      statuses: defaultStatuses,
      uiPrefs: undefined as Record<string, unknown> | undefined,
    };
  }

  const obj = raw as Record<string, unknown>;
  const uiPrefs =
    obj._ui_preferences && typeof obj._ui_preferences === 'object' && !Array.isArray(obj._ui_preferences)
      ? (obj._ui_preferences as Record<string, unknown>)
      : undefined;

  if (obj._roadmap_version !== ROADMAP_VERSION) {
    return { skills: defaultSkills, links: defaultLinks, statuses: defaultStatuses, uiPrefs };
  }

  const skills: Record<string, boolean> = { ...defaultSkills };
  ROADMAP_SKILLS.forEach((s) => {
    if (typeof obj[s.id] === 'boolean') {
      skills[s.id] = obj[s.id] as boolean;
    }
  });

  const links: Record<string, string> = { ...defaultLinks };
  if (obj._project_links && typeof obj._project_links === 'object' && !Array.isArray(obj._project_links)) {
    const rawLinks = obj._project_links as Record<string, unknown>;
    PORTFOLIO_PROJECTS.forEach((p) => {
      if (typeof rawLinks[p.id] === 'string') {
        links[p.id] = rawLinks[p.id] as string;
      }
    });
  }

  const statuses: Record<string, ProjectStatus> = { ...defaultStatuses };
  if (obj._project_statuses && typeof obj._project_statuses === 'object' && !Array.isArray(obj._project_statuses)) {
    const rawStatuses = obj._project_statuses as Record<string, unknown>;
    PORTFOLIO_PROJECTS.forEach((p) => {
      const val = rawStatuses[p.id];
      if (val === 'production' || val === 'in_progress' || val === 'planned') {
        statuses[p.id] = val;
      }
    });
  }

  return { skills, links, statuses, uiPrefs };
};

const readInitialLocalState = () => {
  try {
    const saved = localStorage.getItem(ROADMAP_STORAGE_KEY);
    if (saved) {
      return parseStoredPayload(JSON.parse(saved));
    }
  } catch {
    // ignore storage errors
  }
  return parseStoredPayload(null);
};

export const RoadmapPortfolioView: React.FC = () => {
  const { user } = useAuth();
  const isOwner = user?.app_metadata?.role === 'admin';
  const userId = user?.id;

  const [initialState] = useState(readInitialLocalState);
  const [skillProgress, setSkillProgress] = useState<Record<string, boolean>>(initialState.skills);
  const [projectLinks, setProjectLinks] = useState<Record<string, string>>(initialState.links);
  const [projectStatuses, setProjectStatuses] = useState<Record<string, ProjectStatus>>(initialState.statuses);
  const [uiPrefs, setUiPrefs] = useState<Record<string, unknown> | undefined>(initialState.uiPrefs);

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [openCourses, setOpenCourses] = useState<number | null>(1);

  useEffect(() => {
    if (!userId || !isOwner) return;
    supabase
      .from('user_settings')
      .select('roadmap_progress')
      .eq('user_id', userId)
      .limit(1)
      .then(({ data, error }) => {
        if (error || !data || !data[0]?.roadmap_progress) return;
        const parsed = parseStoredPayload(data[0].roadmap_progress);
        if (parsed.uiPrefs) {
          setUiPrefs(parsed.uiPrefs);
        }
        const remoteObj = data[0].roadmap_progress as Record<string, unknown>;
        if (remoteObj._roadmap_version === ROADMAP_VERSION) {
          setSkillProgress(parsed.skills);
          setProjectLinks(parsed.links);
          setProjectStatuses(parsed.statuses);
          try {
            localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(remoteObj));
          } catch {
            // ignore
          }
        }
      });
  }, [userId, isOwner]);

  const buildPayload = (
    nextSkills: Record<string, boolean>,
    nextLinks: Record<string, string>,
    nextStatuses: Record<string, ProjectStatus>
  ): Record<string, unknown> => {
    const payload: Record<string, unknown> = {
      ...nextSkills,
      _roadmap_version: ROADMAP_VERSION,
      _project_links: nextLinks,
      _project_statuses: nextStatuses,
    };
    if (uiPrefs) {
      payload._ui_preferences = uiPrefs;
    }
    return payload;
  };

  const toggleSkill = (id: string) => {
    setSkillProgress((prev) => {
      const updated = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(buildPayload(updated, projectLinks, projectStatuses)));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const handleLinkChange = (projectId: string, url: string) => {
    setProjectLinks((prev) => {
      const updated = { ...prev, [projectId]: url };
      try {
        localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(buildPayload(skillProgress, updated, projectStatuses)));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const handleStatusChange = (projectId: string, nextStatus: ProjectStatus) => {
    setProjectStatuses((prev) => {
      const updated = { ...prev, [projectId]: nextStatus };
      try {
        localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(buildPayload(skillProgress, projectLinks, updated)));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg(null);
    const payload = buildPayload(skillProgress, projectLinks, projectStatuses);
    try {
      localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(payload));
      if (userId) {
        const { error } = await supabase.from('user_settings').upsert(
          {
            user_id: userId,
            roadmap_progress: payload,
          },
          { onConflict: 'user_id' }
        );
        if (error) throw error;
        setSaveMsg('Прогресът и линковете бяха успешно запазени успешно!');
      } else {
        setSaveMsg('Прогресът е запазен локално в браузъра!');
      }
    } catch (e: unknown) {
      setSaveMsg(e instanceof Error ? e.message : 'Грешка при запис.');
    } finally {
      setSaving(false);
      setTimeout(() => setSaveMsg(null), 3000);
    }
  };

  const completedCount = ROADMAP_SKILLS.filter((s) => Boolean(skillProgress[s.id])).length;
  const totalCount = ROADMAP_SKILLS.length;
  const progressRatio = Math.round((completedCount / totalCount) * 100);

  const sectionLabel = 'text-[13px] font-semibold uppercase tracking-wider text-muted';
  const card = 'p-6 sm:p-8 rounded-lg bg-surface border border-line space-y-6';
  const levels = [
    { level: 1, title: 'Ниво 1: Foundation' },
    { level: 2, title: 'Ниво 2: Core Track' },
    { level: 3, title: 'Ниво 3: Specialization' },
  ];

  if (!isOwner) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center space-y-4">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">Пътна карта и портфолио</h1>
        <p className="text-base text-muted max-w-md mx-auto leading-relaxed">
          Този профил няма конфигурирана персонална пътна карта за умения. В бъдеще тук ще се генерира интерактивен план, съобразен с желаните от вас роли и пазарни изисквания.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink mb-1">
            Пътна карта и портфолио
          </h1>
          <p className="text-base text-muted">
            Специализация: Engineering and Evaluating Autonomous AI Agents и GitHub портфолио
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="min-h-[44px] px-4 rounded bg-accent text-on-accent font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 self-start sm:self-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>Запази прогреса</span>
        </button>
      </div>

      {saveMsg && (
        <div role="status" className="p-3.5 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveMsg}</span>
        </div>
      )}

      <div className="p-6 rounded-lg bg-subtle border border-line space-y-2">
        <h2 className={sectionLabel}>Ключово инженерно предимство</h2>
        <p className="text-base text-ink leading-relaxed">
          За разлика от кандидатите, идващи от стандартен уеб девелъпмънт, инженерното образование по <b>Роботика и Мехатроника (ТУ-Варна)</b> и <b>8+ години програмиране на комплексна логика в Dynata</b> дават стабилен фундамент. Теорията на автоматичното управление, крайните автомати (<b>Finite State Machines</b>) и обратните връзки (<b>Feedback Loops</b>) са <u>точно фундаментът</u>, върху който стъпват съвременните агентни графи и многостъпкови цикли (<b>Reflection, Planning, Tool Execution</b>).
        </p>
      </div>

      <section className={card} aria-labelledby="rm-progress">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-line">
          <div>
            <h2 id="rm-progress" className={sectionLabel}>Напредък по 3-те нива на специализация</h2>
            <p className="text-sm text-muted mt-1">
              Синхронизиран с твоя DeepLearning.AI Learning Path + Prompt Engineering
            </p>
          </div>
          <div className="text-sm font-mono text-ink self-start sm:self-auto">
            {completedCount} от {totalCount} модула ({progressRatio}%)
          </div>
        </div>

        <div className="space-y-2">
          <div className="w-full bg-subtle h-2 rounded-full overflow-hidden">
            <div className="h-full bg-ink rounded-full" style={{ width: `${progressRatio}%` }} />
          </div>
          <p className="text-sm text-muted flex justify-between font-mono">
            <span>0% Основи</span>
            <span>50% Агентно ядро</span>
            <span>100% Production и Evals</span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
          {levels.map((lv) => (
            <div key={lv.level} className="p-5 rounded-lg bg-bg border border-line space-y-3">
              <h3 className={`${sectionLabel} pb-2 border-b border-line`}>{lv.title}</h3>
              <div className="space-y-1">
                {ROADMAP_SKILLS.filter((s) => s.level === lv.level).map((s) => (
                  <label
                    key={s.id}
                    className="flex items-start gap-2.5 cursor-pointer text-base min-h-[44px] py-2 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(skillProgress[s.id])}
                      onChange={() => toggleSkill(s.id)}
                      className="mt-1 w-4 h-4 cursor-pointer"
                    />
                    <span className={skillProgress[s.id] ? 'text-ink font-medium' : 'text-muted'}>
                      {s.title}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="rm-courses">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 id="rm-courses" className={sectionLabel}>Личен учебен път (DeepLearning.AI, 11 курса)</h2>
            <p className="text-sm text-muted mt-1">
              Engineering and Evaluating Autonomous AI Agents + Prompt Engineering и допълнителни курсове
            </p>
          </div>
          <a
            href="https://learningpath.deeplearning.ai/share/f5cebde71b3d05be9027b53afd8e3f44"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[44px] text-sm text-ink underline underline-offset-2 font-semibold shrink-0"
          >
            <span>Отвори Learning Path</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="space-y-3 pt-2">
          {DEEPLEARNING_COURSES.map((group) => {
            const isOpen = openCourses === group.level;
            return (
              <div key={group.level} className="rounded-lg border border-line bg-surface overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenCourses(isOpen ? null : group.level)}
                  aria-expanded={isOpen}
                  className="w-full min-h-[44px] p-4 flex items-center justify-between text-left hover:bg-subtle"
                >
                  <span className="text-base font-bold text-ink">{group.title}</span>
                  {isOpen ? <ChevronUp className="w-4 h-4 text-muted" /> : <ChevronDown className="w-4 h-4 text-muted" />}
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 space-y-2 border-t border-line pt-3">
                    {group.courses.map((c) => (
                      <a
                        key={c.name}
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[44px] p-2.5 rounded border border-line hover:bg-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm"
                      >
                        <span className="font-medium text-ink inline-flex items-center gap-1.5">
                          <span>{c.name}</span>
                          <ExternalLink className="w-3 h-3 text-muted shrink-0" />
                        </span>
                        <span className="flex items-center gap-2 shrink-0 text-muted">
                          <span>{c.meta}</span>
                          <span className="font-mono">{c.by}</span>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className={card} aria-labelledby="rm-portfolio">
        <div>
          <h2 id="rm-portfolio" className={sectionLabel}>GitHub портфолио: Architecting AI Agents</h2>
          <p className="text-sm text-muted mt-1">
            5 примерни проекта, съпоставени към твоя учебен път. Добави своя GitHub URL и статус, след което натисни „Запази прогреса“.
          </p>
        </div>

        <div className="space-y-4">
          {PORTFOLIO_PROJECTS.map((proj) => {
            const currentLink = projectLinks[proj.id] || '';
            const currentStatus = projectStatuses[proj.id] || proj.defaultStatus;
            const hasValidUrl = isSafeHttpUrl(currentLink);

            return (
              <div key={proj.id} className="p-5 rounded-lg bg-surface border border-line space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-base font-bold text-ink">{proj.name}</h3>
                    <select
                      aria-label={`Статус на ${proj.name}`}
                      value={currentStatus}
                      onChange={(e) => handleStatusChange(proj.id, e.target.value as ProjectStatus)}
                      className="bg-surface border border-line rounded px-2 min-h-[44px] text-[13px] font-semibold uppercase tracking-wider text-muted cursor-pointer focus:outline-none focus:border-ink"
                    >
                      <option value="production">{STATUS_LABELS.production}</option>
                      <option value="in_progress">{STATUS_LABELS.in_progress}</option>
                      <option value="planned">{STATUS_LABELS.planned}</option>
                    </select>
                  </div>
                  <span className="text-sm text-muted font-mono">Ниво: {proj.level}</span>
                </div>

                <p className="text-base text-ink leading-relaxed">{proj.desc}</p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {proj.stack.map((tech) => (
                    <span
                      key={tech}
                      className="px-2 py-0.5 rounded border border-line text-sm font-mono text-muted"
                    >
                      {tech}
                    </span>
                  ))}
                </div>

                <div className="pt-3 border-t border-line space-y-2.5 text-sm">
                  <div className="text-muted">Доказва: {proj.proof}</div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1">
                      <Link2 className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        aria-label={`GitHub линк за ${proj.name}`}
                        value={currentLink}
                        onChange={(e) => handleLinkChange(proj.id, e.target.value)}
                        placeholder="https://github.com/peturganchev/..."
                        className="w-full bg-surface border border-line rounded pl-9 pr-3.5 min-h-[44px] text-base text-ink placeholder:text-muted focus:outline-none focus:border-ink"
                      />
                    </div>
                    {hasValidUrl ? (
                      <a
                        href={currentLink.trim()}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded border border-line bg-transparent text-ink hover:bg-subtle font-semibold text-sm shrink-0"
                      >
                        <span>Виж в GitHub</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <span className="inline-flex items-center justify-center min-h-[44px] px-3.5 text-muted text-sm shrink-0">
                        Няма добавен линк
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
