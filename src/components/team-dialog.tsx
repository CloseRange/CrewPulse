"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";

export function TeamDialog({ open, title, onClose, children, wide = false, className = "", back = false }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; back?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={`directory-dialog${wide ? " directory-dialog-wide" : ""} ${className}`} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="directory-dialog-header">{back && <button className="directory-icon-button task-dialog-back" type="button" aria-label="Back to tasks" onClick={onClose}><ArrowLeft size={20} /></button>}<h2 id={titleId}>{title}</h2><button className="directory-icon-button task-dialog-close" type="button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>
    {open && children}
  </dialog>;
}
