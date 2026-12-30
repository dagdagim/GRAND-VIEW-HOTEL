import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react';

type ToastKind = 'success' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
  leaving?: boolean;
}
interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

let nextId = 1;
let pushToast: (item: ToastItem) => void = () => undefined;
let openConfirm: (options: ConfirmOptions) => Promise<boolean> = async () => false;

/** Short message in the corner of the screen. */
export const toast = {
  success: (text: string) => pushToast({ id: nextId++, kind: 'success', text }),
  error: (text: string) => pushToast({ id: nextId++, kind: 'error', text })
};

/** Ask before doing something that is hard to undo. Resolves to true when confirmed. */
export const confirmDialog = (options: ConfirmOptions): Promise<boolean> => openConfirm(options);

/** Mounted once in App; shows the messages and questions raised above. */
export const FeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [question, setQuestion] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((answer: boolean) => void) | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  const dismiss = (id: number) => {
    setToasts((items) => items.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 180);
  };

  const answer = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setQuestion(null);
  };

  useEffect(() => {
    pushToast = (item) => {
      setToasts((items) => [...items.slice(-3), item]);
      window.setTimeout(() => dismiss(item.id), item.kind === 'error' ? 8000 : 4500);
    };
    openConfirm = (options) => {
      resolver.current?.(false);
      setQuestion(options);
      return new Promise<boolean>((resolve) => {
        resolver.current = resolve;
      });
    };
  }, []);

  useEffect(() => {
    if (!question) return;
    cancelButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      answer(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [question]);

  return (
    <>
      <div
        aria-live="polite"
        className="no-print fixed z-[70] inset-x-4 bottom-4 sm:left-auto sm:right-6 sm:bottom-6 sm:w-96 space-y-2 pointer-events-none"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800 shadow-xl ${item.leaving ? 'animate-leave' : 'animate-pop-in'}`}
          >
            {item.kind === 'success' ? (
              <CheckCircle2 className="draw w-5 h-5 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="draw w-5 h-5 shrink-0 text-rose-600" />
            )}
            <span className="flex-1 leading-snug break-words">{item.text}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => dismiss(item.id)}
              className="-m-1 p-1 rounded text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {question && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fade-in">
          <div className="absolute inset-0 bg-slate-900/60" onClick={() => answer(false)} />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-message"
            className="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl animate-pop-in"
          >
            <div className="flex items-start gap-3">
              {question.danger && (
                <span className="shrink-0 rounded-full bg-rose-50 p-2 text-rose-600">
                  <AlertTriangle className="w-5 h-5" />
                </span>
              )}
              <div>
                <h2 id="confirm-title" className="text-lg font-bold text-slate-900">
                  {question.title}
                </h2>
                <p id="confirm-message" className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {question.message}
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                ref={cancelButton}
                type="button"
                onClick={() => answer(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {question.cancelLabel || 'Go back'}
              </button>
              <button
                type="button"
                onClick={() => answer(true)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
                  question.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {question.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
