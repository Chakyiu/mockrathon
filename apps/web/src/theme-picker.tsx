import { useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import {
  getThemePreference,
  setThemePreference,
  subscribeTheme,
  type ThemePreference,
} from "./theme";

const OPTIONS: { value: ThemePreference; label: string; title?: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System", title: "Follows this computer." },
];

export function ThemePicker() {
  const preference = useSyncExternalStore(subscribeTheme, getThemePreference, () => "light" as const);
  const groupRef = useRef<HTMLDivElement>(null);
  const focusPref = useRef<ThemePreference | null>(null);

  useLayoutEffect(() => {
    if (focusPref.current === null) {
      return;
    }
    const next = focusPref.current;
    focusPref.current = null;
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-theme-option="${next}"]`)?.focus();
  }, [preference]);

  function choose(next: ThemePreference, focus = false): void {
    if (focus) {
      focusPref.current = next;
    }
    setThemePreference(next);
    if (focus && next === preference) {
      focusPref.current = null;
      groupRef.current?.querySelector<HTMLButtonElement>(`[data-theme-option="${next}"]`)?.focus();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const index = OPTIONS.findIndex((option) => option.value === preference);
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      choose(OPTIONS[(index + 1) % OPTIONS.length].value, true);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      choose(OPTIONS[(index - 1 + OPTIONS.length) % OPTIONS.length].value, true);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      choose("light", true);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      choose("system", true);
    }
  }

  return (
    <div className="theme-picker">
      <span className="theme-picker-label">Theme</span>
      <div
        ref={groupRef}
        className="theme-options"
        role="radiogroup"
        aria-label="Theme"
        onKeyDown={onKeyDown}
      >
        {OPTIONS.map((option) => {
          const checked = option.value === preference;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              data-theme-option={option.value}
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              title={option.title}
              aria-description={option.title}
              onClick={() => choose(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function GateScreen({ children }: { children: ReactNode }) {
  return (
    <div className="gate-screen">
      <ThemePicker />
      {children}
    </div>
  );
}
