"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

type ThemeChoice = "system" | "light" | "dark";

type ThemeContextType = {
  theme: ThemeChoice;
  setTheme: (next: ThemeChoice) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function applyScheme(choice: ThemeChoice) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const metaValue = choice === "system" ? "light dark" : choice;
  if (meta) {
    meta.setAttribute("content", metaValue);
  }
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = choice === "dark" || (choice === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", isDark);
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("color-scheme");
      const initial: ThemeChoice =
        saved === "light" || saved === "dark" ? saved : "system";
      setThemeState(initial);
      applyScheme(initial);
    } catch {
      applyScheme("system");
    }

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      try {
        const stored = localStorage.getItem("color-scheme");
        if (!stored) applyScheme("system");
      } catch {
        applyScheme("system");
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const next: ThemeChoice =
          e.newValue === "light" || e.newValue === "dark" ? e.newValue : "system";
        setThemeState(next);
        applyScheme(next);
      }
    };

    mq.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setTheme = (next: ThemeChoice) => {
    setThemeState(next);
    try {
      if (next === "system") {
        localStorage.removeItem("color-scheme");
      } else {
        localStorage.setItem("color-scheme", next);
      }
    } catch {
      // Ignore storage errors
    }
    applyScheme(next);
  };

  const toggleTheme = () => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const currentlyDark = theme === "dark" || (theme === "system" && prefersDark);
    const target: ThemeChoice = currentlyDark ? "light" : "dark";
    const matchesSystem = (target === "dark") === prefersDark;
    setTheme(matchesSystem ? "system" : target);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
