import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  Save,
  Plus,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiParseCV, apiRecomputeSkills } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AiKeywordHelper } from './AiKeywordHelper';
import { useT } from '../i18n';
import { profileStrings } from '../i18n/strings/profile';

export const ProfileView: React.FC = () => {
  const { user, session } = useAuth();
  const t = useT(profileStrings);
  const { showSuccess, showError } = useToast();
  const [recomputing, setRecomputing] = useState(false);

  const [fullName, setFullName] = useState('');
  const [currentTitle, setCurrentTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [experienceYears, setExperienceYears] = useState<number>(3);
  const [skills, setSkills] = useState<string[]>([]);
  const [targetRoles, setTargetRoles] = useState<string[]>([]);
  const [helperOpen, setHelperOpen] = useState(false);
  const [languages, setLanguages] = useState<string[]>([]);

  // Tag inputs
  const [newSkill, setNewSkill] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newLanguage, setNewLanguage] = useState('');

  // UI status
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Saving before stored profile data arrives would overwrite it with empty fields.
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [prevUserId, setPrevUserId] = useState<string | undefined>(user?.id);
  if (prevUserId !== user?.id) {
    setPrevUserId(user?.id);
    setProfileLoaded(false);
  }
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // Load existing profile from Supabase user_settings
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    let active = true;

    (async () => {
      try {
        const { data, error } = await supabase
          .from('user_settings')
          .select('profile_data, keywords')
          .eq('user_id', userId)
          .limit(1);
        if (!active) return;
        if (error) {
          setStatusMsg({ type: 'error', text: tRef.current('loadError') });
          return;
        }
        const p = data?.[0]?.profile_data;
        if (p) {
          if (p.name) setFullName(p.name);
          if (p.current_title) setCurrentTitle(p.current_title);
          if (p.summary) setSummary(p.summary);
          if (p.experience_years) setExperienceYears(p.experience_years);
          if (p.current_skills) setSkills(p.current_skills);
          if (p.target_roles) setTargetRoles(p.target_roles);
          if (p.languages) setLanguages(p.languages);
        }
        setProfileLoaded(true);
      } catch {
        if (active) {
          setStatusMsg({ type: 'error', text: tRef.current('loadError') });
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id]);

  // Handle PDF file upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsing(true);
    setStatusMsg(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await apiParseCV(formData, session?.access_token);
      if (res.name) setFullName(res.name);
      if (res.current_title) setCurrentTitle(res.current_title);
      if (res.summary) setSummary(res.summary);
      if (res.experience_years) setExperienceYears(res.experience_years);
      if (res.current_skills?.length) setSkills(res.current_skills);
      if (res.target_roles?.length) setTargetRoles(res.target_roles);
      if (res.languages?.length) setLanguages(res.languages);

      setStatusMsg({
        type: 'success',
        text: t('cvParsed', { name: file.name }),
      });
    } catch (err: unknown) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : t('cvError'),
      });
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  // Add tag helpers with multi-item (comma, semicolon, newline) splitting
  const addSkillsList = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setSkills((prev) => Array.from(new Set([...prev, ...pieces])));
    setNewSkill('');
  };

  const handleAddSkill = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();
    addSkillsList(newSkill);
  };

  const handleRecompute = async () => {
    setRecomputing(true);
    try {
      const { updated, total } = await apiRecomputeSkills(session?.access_token);
      showSuccess(t('recomputeDone', { updated, total }));
    } catch (err) {
      showError(err instanceof Error ? err.message : t('recomputeFailed'));
    } finally {
      setRecomputing(false);
    }
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setSkills(skills.filter((s) => s !== skillToRemove));
  };

  const addRolesList = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setTargetRoles((prev) => Array.from(new Set([...prev, ...pieces])));
    setNewRole('');
  };

  const handleAddRole = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();
    addRolesList(newRole);
  };

  const handleRemoveRole = (roleToRemove: string) => {
    setTargetRoles(targetRoles.filter((r) => r !== roleToRemove));
  };

  const addLanguagesList = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setLanguages((prev) => Array.from(new Set([...prev, ...pieces])));
    setNewLanguage('');
  };

  const handleAddLanguage = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();
    addLanguagesList(newLanguage);
  };

  const handleRemoveLanguage = (langToRemove: string) => {
    setLanguages(languages.filter((l) => l !== langToRemove));
  };

  // Save profile to Supabase user_settings
  const handleSaveProfile = async () => {
    if (!user || !profileLoaded) return;
    setSaving(true);
    setStatusMsg(null);

    const profileData = {
      name: fullName,
      current_title: currentTitle,
      summary,
      experience_years: experienceYears,
      current_skills: skills,
      target_roles: targetRoles,
      languages,
    };

    try {
      const { error } = await supabase.from('user_settings').upsert({
        user_id: user.id,
        profile_data: profileData,
        updated_at: new Date().toISOString(),
      });

      if (error) throw error;

      setStatusMsg({
        type: 'success',
        text: t('saved'),
      });
    } catch (err: unknown) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : t('saveError'),
      });
    } finally {
      setSaving(false);
    }
  };

  const sectionLabel = 'section-kicker';
  const inputCls =
    'w-full bg-surface border border-line rounded-lg px-3.5 min-h-[44px] text-base text-ink placeholder:text-muted transition-colors duration-200 ease-weighted focus:border-ink';
  const tagBox =
    'flex flex-wrap gap-2 p-3 rounded-lg border border-line bg-surface min-h-[50px] items-center transition-colors duration-200 ease-weighted focus-within:border-ink focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink';
  const tagCls =
    'inline-flex items-center gap-1.5 pl-2.5 pr-1 min-h-[32px] rounded-md border border-line bg-subtle text-ink text-sm font-medium';
  const tagRemove =
    'min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-muted hover:text-ink ui-interactive';
  const tagInput =
    'bg-transparent border-none text-base text-ink placeholder:text-muted outline-none w-full px-1 min-h-[32px]';
  const addBtn =
    'min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-line bg-transparent text-ink hover:bg-subtle shrink-0 ui-interactive';

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink mb-1">
            {t('title')}
          </h1>
          <p className="text-sm text-muted">
            {t('subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveProfile}
          disabled={saving || parsing || !profileLoaded}
          className="min-h-[42px] px-4 rounded-lg bg-accent text-on-accent font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('saving')}</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>{t('save')}</span>
            </>
          )}
        </button>
      </div>

      {statusMsg && (
        <div
          role={statusMsg.type === 'error' ? 'alert' : 'status'}
          className="p-4 rounded border border-line bg-subtle text-ink flex items-center gap-2.5 text-sm"
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      <div className="relative p-8 rounded-lg bg-surface border border-dashed border-line hover:bg-subtle focus-within:border-ink text-center cursor-pointer">
        <input
          type="file"
          accept=".pdf"
          disabled={parsing}
          onChange={handleFileUpload}
          aria-label={t('uploadCv')}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
        />
        <div className="flex flex-col items-center justify-center space-y-3">
          <div className="text-ink">
            {parsing ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Upload className="w-6 h-6" />
            )}
          </div>
          <div>
            <h2 className="text-base font-bold text-ink mb-1">
              {parsing ? t('analysing') : t('uploadCv')}
            </h2>
            <p className="text-sm text-muted max-w-sm mx-auto">
              {t('uploadHint')}
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 sm:p-8 rounded-lg bg-surface border border-line space-y-6">
        <h2 className={sectionLabel}>{t('personal')}</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pf-name" className={`block ${sectionLabel} mb-1.5`}>
              {t('fullName')}
            </label>
            <input
              id="pf-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t('fullNamePh')}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="pf-title" className={`block ${sectionLabel} mb-1.5`}>
              {t('currentTitle')}
            </label>
            <input
              id="pf-title"
              type="text"
              value={currentTitle}
              onChange={(e) => setCurrentTitle(e.target.value)}
              placeholder="Senior Software Engineer"
              className={inputCls}
            />
          </div>
        </div>

        <div>
          <label htmlFor="pf-years" className={`block ${sectionLabel} mb-1.5`}>
            {t('years')}
          </label>
          <div className="flex items-center gap-3">
            <input
              id="pf-years"
              type="number"
              min={0}
              max={50}
              value={experienceYears}
              onChange={(e) => setExperienceYears(Number(e.target.value))}
              className={`${inputCls} w-28 font-mono`}
            />
            <span className="text-base text-muted">{t('yearsUnit')}</span>
          </div>
        </div>

        <div>
          <label htmlFor="pf-summary" className={`block ${sectionLabel} mb-1.5`}>
            {t('summary')}
          </label>
          <textarea
            id="pf-summary"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('summaryPh')}
            className="w-full bg-surface border border-muted/70 rounded px-3.5 py-2.5 text-base text-ink placeholder:text-muted focus:border-ink resize-none leading-relaxed"
          />
        </div>

        <div className="pt-4 border-t border-line space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="pf-skill" className={sectionLabel}>
              {t('skills')} (<span className="font-mono">{skills.length}</span>)
            </label>
            <span className="text-sm text-muted">{t('pressEnter')}</span>
          </div>

          <div className={tagBox}>
            {skills.map((skill) => (
              <span key={skill} className={tagCls}>
                <span>{skill}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveSkill(skill)}
                  className={tagRemove}
                  aria-label={t('removeItem', { name: skill })}
                  title={t('remove')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}

            <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
              <input
                id="pf-skill"
                type="text"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                onKeyDown={handleAddSkill}
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  if (text && (text.includes(',') || text.includes('\n') || text.includes(';'))) {
                    e.preventDefault();
                    addSkillsList(text);
                  }
                }}
                placeholder={t('addSkillPh')}
                className={tagInput}
              />
              {newSkill.trim() && (
                <button
                  type="button"
                  onClick={handleAddSkill}
                  aria-label={t('addSkill')}
                  className={addBtn}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRecompute}
              disabled={recomputing}
              className="min-h-[44px] px-3.5 rounded border border-muted/70 bg-surface text-sm font-semibold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-70"
            >
              {recomputing ? t('recomputing') : t('recompute')}
            </button>
            <p className="text-sm text-muted flex-1 min-w-[200px]">{t('recomputeHint')}</p>
          </div>
        </div>

        <div className="pt-4 border-t border-line space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label htmlFor="pf-role" className={sectionLabel}>
              {t('roles')} (<span className="font-mono">{targetRoles.length}</span>)
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setHelperOpen(true)}
                className="min-h-[44px] px-2.5 rounded border border-muted/70 bg-surface text-sm font-semibold text-ink hover:bg-subtle"
              >
                {t('aiHelp')}
              </button>
              {[
                'Agentic AI Engineer',
                'AI Engineer',
                'LLM Application Developer',
                'GenAI Engineer',
                'Python AI Developer',
              ].map((rolePreset) => (
                <button
                  key={rolePreset}
                  type="button"
                  onClick={() => addRolesList(rolePreset)}
                  className="min-h-[44px] px-2.5 rounded border border-line bg-transparent text-sm text-ink hover:bg-subtle"
                >
                  + {rolePreset}
                </button>
              ))}
            </div>
          </div>

          <div className={tagBox}>
            {targetRoles.map((role) => (
              <span key={role} className={tagCls}>
                <span>{role}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveRole(role)}
                  className={tagRemove}
                  aria-label={t('removeItem', { name: role })}
                  title={t('remove')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}

            <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
              <input
                id="pf-role"
                type="text"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                onKeyDown={handleAddRole}
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  if (text && (text.includes(',') || text.includes('\n') || text.includes(';'))) {
                    e.preventDefault();
                    addRolesList(text);
                  }
                }}
                placeholder={t('addRolePh')}
                className={tagInput}
              />
              {newRole.trim() && (
                <button
                  type="button"
                  onClick={handleAddRole}
                  aria-label={t('addRole')}
                  className={addBtn}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-line space-y-3">
          <label htmlFor="pf-lang" className={`block ${sectionLabel}`}>
            {t('languages')} (<span className="font-mono">{languages.length}</span>)
          </label>

          <div className={tagBox}>
            {languages.map((lang) => (
              <span key={lang} className={tagCls}>
                <span>{lang}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveLanguage(lang)}
                  className={tagRemove}
                  aria-label={t('removeItem', { name: lang })}
                  title={t('remove')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}

            <div className="flex items-center gap-1.5">
              <input
                id="pf-lang"
                type="text"
                value={newLanguage}
                onChange={(e) => setNewLanguage(e.target.value)}
                onKeyDown={handleAddLanguage}
                placeholder={t('addLangPh')}
                className={`${tagInput} w-36`}
              />
              {newLanguage.trim() && (
                <button
                  type="button"
                  onClick={handleAddLanguage}
                  aria-label={t('addLang')}
                  className={addBtn}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <AiKeywordHelper
        open={helperOpen}
        onClose={() => setHelperOpen(false)}
        authToken={session?.access_token}
        profile={{ current_title: currentTitle, current_skills: skills }}
        showExclude={false}
        onAdd={(keywords) => setTargetRoles((prev) => Array.from(new Set([...prev, ...keywords])))}
      />
    </div>
  );
};
