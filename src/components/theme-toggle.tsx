"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { settingsAction } from "@/app/actions/settings";

export type ThemeMode = "system" | "light" | "dark";
const modes: ThemeMode[] = ["system", "light", "dark"];

function getThemeSnapshot(): ThemeMode {
  const savedMode = localStorage.getItem("crewpulse-theme");
  return modes.includes(savedMode as ThemeMode) ? (savedMode as ThemeMode) : "system";
}

export function useThemeMode() {
  return useSyncExternalStore(subscribeToTheme, getThemeSnapshot, (): ThemeMode => "system");
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem("crewpulse-theme", mode);
  applyTheme(mode);
  window.dispatchEvent(new Event("crewpulse-theme-change"));
}

function subscribeToTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("crewpulse-theme-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("crewpulse-theme-change", callback);
  };
}

function applyTheme(mode: ThemeMode) {
  if (mode === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = mode;
}

export function ThemeToggle() {
  const mode = useThemeMode();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    applyTheme(mode);
  }, [mode]);

  async function cycleTheme() {
    const nextMode = modes[(modes.indexOf(mode) + 1) % modes.length];
    setThemeMode(nextMode);
    setPending(true); setError("");
    try {
      const result = await settingsAction({ operation: "theme", theme: nextMode });
      if (result.error) { setThemeMode(mode); setError(result.error); }
    } catch (failure) {
      console.error("Unable to save theme:", failure);
      setThemeMode(mode); setError("Unable to save your theme.");
    } finally { setPending(false); }
  }

  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;
  return (
    <span><button
      aria-label={`Theme: ${mode}. Select next theme.`}
      className="icon-button theme-toggle"
      onClick={() => void cycleTheme()}
      disabled={pending}
      title={`Theme: ${mode}`}
      type="button"
    >
      <Icon aria-hidden="true" size={18} />
    </button>{error && <span role="alert">{error}</span>}</span>
  );
}

export function ThemeSync({ actorId, mode }: { actorId: number; mode: ThemeMode }) {
  useEffect(() => { setThemeMode(mode); }, [actorId, mode]);
  return null;
}
