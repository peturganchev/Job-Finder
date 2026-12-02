import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { useT } from '../i18n';
import { shellStrings } from '../i18n/strings/shell';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType) => void;
  showSuccess: (message: string) => void;
  showError: (message: string) => void;
  showInfo: (message: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const t = useT(shellStrings);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, message }]); // keep max 5 active
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  }, [removeToast]);

  const showSuccess = useCallback((msg: string) => showToast(msg, 'success'), [showToast]);
  const showError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const showInfo = useCallback((msg: string) => showToast(msg, 'info'), [showToast]);

  const contextValue = useMemo(
    () => ({ showToast, showSuccess, showError, showInfo }),
    [showToast, showSuccess, showError, showInfo]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {/* Toast Notification Container */}
      <div
        aria-live="polite"
        className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-[100] flex flex-col gap-2 pointer-events-none max-w-sm w-full px-2 sm:px-0"
      >
        {toasts.map((toast) => {
          const isError = toast.type === 'error';
          const isSuccess = toast.type === 'success';

          return (
            <div
              key={toast.id}
              role={isError ? 'alert' : 'status'}
              className="panel-enter pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border border-line bg-surface text-ink shadow-sm"
            >
              {isError && <AlertCircle aria-hidden="true" className="w-5 h-5 text-accent shrink-0 mt-0.5" />}
              {isSuccess && <CheckCircle2 aria-hidden="true" className="w-5 h-5 text-ink shrink-0 mt-0.5" />}
              {!isError && !isSuccess && <Info aria-hidden="true" className="w-5 h-5 text-muted shrink-0 mt-0.5" />}

              <div className="flex-1 text-sm font-medium leading-snug break-words">
                {toast.message}
              </div>

              <button
                type="button"
                aria-label={t('close')}
                onClick={() => removeToast(toast.id)}
                className="text-muted hover:text-ink p-1 rounded-md hover:bg-subtle shrink-0 ui-interactive"
              >
                <X aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
