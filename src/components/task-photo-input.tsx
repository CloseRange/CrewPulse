"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { TeamDialog } from "@/components/team-dialog";

export function TaskPhotoInput({ photo, onChange, disabled, required = false }: {
  photo: File | null; onChange: (photo: File | null) => void; disabled: boolean; required?: boolean;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<{ file: File; url: string } | null>(null);
  const [preview, setPreview] = useState(false);
  useEffect(() => () => { if (selected) URL.revokeObjectURL(selected.url); }, [selected]);
  const url = selected?.file === photo ? selected.url : "";
  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelected(file ? { file, url: URL.createObjectURL(file) } : null);
    onChange(file);
    event.target.value = "";
  }
  return <div className="task-photo-input">
    {required && <strong>Required photo</strong>}
    <div className="task-photo-actions">
      <button type="button" disabled={disabled} onClick={() => camera.current?.click()}><Camera size={18} /> Take Photo</button>
      <button type="button" disabled={disabled} onClick={() => gallery.current?.click()}><ImagePlus size={18} /> Choose from Gallery</button>
    </div>
    <input ref={camera} className="task-file-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={choose} disabled={disabled} tabIndex={-1} aria-hidden="true" />
    <input ref={gallery} className="task-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={choose} disabled={disabled} tabIndex={-1} aria-hidden="true" />
    {photo && url && <div className="task-photo-selected">
      <button type="button" className="task-photo-thumbnail" onClick={() => setPreview(true)} aria-label="Preview selected photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="" /></button>
      <span>{photo.name}</span><button type="button" disabled={disabled} onClick={() => { setSelected(null); onChange(null); }} aria-label="Remove photo"><Trash2 size={18} /></button>
    </div>}
    <TeamDialog open={preview && Boolean(photo)} title="Photo preview" onClose={() => setPreview(false)} className="task-photo-dialog">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Selected photo" />
    </TeamDialog>
  </div>;
}
