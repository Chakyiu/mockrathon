export const THEME_KEY = "mockrathon:theme";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const listeners = new Set<() => void>();

let preference: ThemePreference = "light";
let started = false;

export function isThemePreference(value: string | null): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function readStoredPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return isThemePreference(stored) ? stored : "light";
  } catch {
    return "light";
  }
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "dark") {
    return "dark";
  }
  if (pref === "light") {
    return "light";
  }
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(pref: ThemePreference): void {
  const resolved = resolveTheme(pref);
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-pref", pref);
  root.style.colorScheme = resolved;
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Keep the in-memory choice when storage is unavailable.
  }
  applyTheme(preference);
  emit();
}

function syncFromStorage(): void {
  preference = readStoredPreference();
  applyTheme(preference);
  emit();
}

export function startTheme(): void {
  if (started) {
    applyTheme(preference);
    return;
  }
  started = true;
  preference = readStoredPreference();
  applyTheme(preference);

  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onScheme = () => {
    if (preference === "system") {
      applyTheme(preference);
      emit();
    }
  };
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onScheme);
  } else {
    media.addListener(onScheme);
  }

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY || event.key === null) {
      syncFromStorage();
    }
  });
}
