import React, { useEffect, useState } from 'react';
import { X, Send, Loader2, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface WaitlistModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WaitlistModal: React.FC<WaitlistModalProps> = ({ isOpen, onClose }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase.from('access_requests').insert({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        notes: notes.trim() || null,
        status: 'pending',
      });

      if (error) {
        throw error;
      }

      setSubmitted(true);
    } catch (err: unknown) {
      // Supabase errors are plain objects with a message (e.g. the duplicate-email guard, migration 009).
      const msg = (err as { message?: string } | null)?.message || 'Възникна грешка при изпращане на заявката.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setFullName('');
    setEmail('');
    setNotes('');
    setSubmitted(false);
    setErrorMsg(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="waitlist-title"
        className="relative w-full max-w-md bg-surface border border-line rounded-lg shadow-sm overflow-hidden p-6 sm:p-8"
      >
        <button
          type="button"
          onClick={handleReset}
          aria-label="Затвори"
          className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted hover:text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="w-5 h-5" />
        </button>

        {submitted ? (
          <div className="py-4">
            <h2 id="waitlist-title" className="text-2xl font-extrabold tracking-tight text-ink mb-3 pr-10">Заявката е приета</h2>
            <p className="text-base text-muted leading-relaxed mb-6">
              Благодарим ви! Вашата заявка за ранен достъп до <span className="text-ink font-semibold">Job-Finder</span> беше записана в списъка на чакащите. Ще получите потвърждение на посочения имейл.
            </p>
            <button
              type="button"
              onClick={handleReset}
              className="w-full min-h-[44px] px-4 rounded bg-accent text-on-accent text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              Затвори
            </button>
          </div>
        ) : (
          <div>
            <h2 id="waitlist-title" className="text-2xl font-extrabold tracking-tight text-ink mb-2 pr-10">Поискай достъп</h2>
            <p className="text-base text-muted mb-6 leading-relaxed">
              Включете се в списъка за ранен достъп до Job-Finder.
            </p>

            {errorMsg && (
              <div role="alert" className="mb-4 p-3 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="wl-name" className="block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Две имена *
                </label>
                <input
                  id="wl-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Иван Иванов"
                  className="w-full px-3.5 min-h-[44px] rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink"
                />
              </div>

              <div>
                <label htmlFor="wl-email" className="block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Имейл адрес *
                </label>
                <input
                  id="wl-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ivan@example.com"
                  className="w-full px-3.5 min-h-[44px] rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink"
                />
              </div>

              <div>
                <label htmlFor="wl-notes" className="block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Желана роля / Технологии / Бележка
                </label>
                <textarea
                  id="wl-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Напр. AI Engineer, Python, LangChain, Remote позиции..."
                  className="w-full px-3.5 py-2.5 rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 min-h-[44px] px-4 rounded bg-accent text-on-accent font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Изпращане...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Изпрати заявка</span>
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
