"use client";

import { AlertTriangle, CircleHelp } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

export type ConfirmationOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "danger";
};

export function ConfirmationDialog({ options, dialogRef, onCancel, onConfirm }: {
  options: ConfirmationOptions | null;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const Icon = options?.variant === "danger" ? AlertTriangle : CircleHelp;
  return <dialog ref={dialogRef} className="confirmation-dialog" aria-labelledby={titleId}
    aria-describedby={options?.description ? descriptionId : undefined}
    onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    }}
    onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    {options && <div className="confirmation-content">
      <div className={`confirmation-icon${options.variant === "danger" ? " confirmation-icon-danger" : ""}`}>
        <Icon size={22} aria-hidden="true" />
      </div>
      <h2 id={titleId}>{options.title}</h2>
      {options.description && <p id={descriptionId}>{options.description}</p>}
      <div className="confirmation-actions">
        <button className="button-outline" type="button" onClick={onCancel}>{options.cancelLabel ?? "Cancel"}</button>
        <button className={options.variant === "danger" ? "button-primary confirmation-danger" : "button-primary"}
          type="button" onClick={onConfirm}>{options.confirmLabel ?? "Confirm"}</button>
      </div>
    </div>}
  </dialog>;
}

export function useConfirmation() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [options, setOptions] = useState<ConfirmationOptions | null>(null);
  useEffect(() => {
    if (options && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
  }, [options]);
  useEffect(() => () => {
    resolveRef.current?.(false);
    resolveRef.current = null;
  }, []);

  const confirm = useCallback((next: ConfirmationOptions) => new Promise<boolean>((resolve) => {
    if (resolveRef.current) {
      resolve(false);
      return;
    }
    resolveRef.current = resolve;
    setOptions(next);
  }), []);
  function finish(confirmed: boolean) {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    if (dialogRef.current?.open) dialogRef.current.close();
    setOptions(null);
    resolve?.(confirmed);
  }
  return {
    confirm,
    confirmationDialog: <ConfirmationDialog options={options} dialogRef={dialogRef}
      onCancel={() => finish(false)} onConfirm={() => finish(true)} />,
  };
}
