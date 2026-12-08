"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type ThemeMode = "system" | "light" | "dark";
const modes: ThemeMode[] = ["system", "light", "dark"];

function getThemeSnapshot(): ThemeMode {
  const savedMode = localStorage.getItem("crewpulse-theme");
  return modes.includes(savedMode as ThemeMode) ? (savedMode as ThemeMode) : "system";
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
  const mode = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, (): ThemeMode => "system");

  useEffect(() => {
    applyTheme(mode);
  }, [mode]);

  function cycleTheme() {
    const nextMode = modes[(modes.indexOf(mode) + 1) % modes.length];
    localStorage.setItem("crewpulse-theme", nextMode);
    window.dispatchEvent(new Event("crewpulse-theme-change"));
  }

  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;
  return (
    <button
      aria-label={`Theme: ${mode}. Select next theme.`}
      className="icon-button theme-toggle"
      onClick={cycleTheme}
      title={`Theme: ${mode}`}
      type="button"
    >
      <Icon aria-hidden="true" size={18} />
    </button>
  );
}
