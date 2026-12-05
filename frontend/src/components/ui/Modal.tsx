import { ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-ink-900/40 backdrop-blur-[2px] sm:items-start sm:p-4 sm:pt-16">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92dvh] w-full overflow-hidden rounded-t-xl bg-white shadow-xl sm:max-h-none sm:rounded-lg ${
          wide ? "max-w-2xl" : "max-w-md"
        }`}
      >
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h3 className="font-display text-lg font-semibold text-ink-800">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* A sheet on phones (full-height, scrolls inside), a card on desktop. */}
        <div className="max-h-[calc(92dvh-3.75rem)] overflow-y-auto px-4 py-4 sm:max-h-[70vh] sm:px-5">{children}</div>
      </div>
    </div>
  );
}
