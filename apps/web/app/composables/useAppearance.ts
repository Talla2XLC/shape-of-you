const key = "shape-of-you:theme";
type Theme = "system" | "light" | "dark";

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Storage is optional. */ }
  return "system";
}

/** Shares only the appearance preference, independent of the authenticated session. */
export function useAppearance() {
  const theme = useState<Theme>("appearance", readTheme);
  function choose(value: Theme) {
    theme.value = value;
    try {
      if (value === "system") localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* Keep the in-memory choice for this tab. */ }
  }
  return { theme, choose };
}
