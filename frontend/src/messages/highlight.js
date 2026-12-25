// Shiki, loaded on demand: the engine and each language are separate chunks that load the first time a code block needs them.
// One light and one dark theme; the HTML carries both colours as CSS variables, and CSS picks one from data-theme.
import { bundledLanguages, createHighlighter } from "shiki/bundle/web";

const THEMES = { light: "github-light-high-contrast", dark: "github-dark-high-contrast" };
let ready = null;
const loaded = new Set();

const ALIASES = { sh: "bash", shell: "bash", zsh: "bash", py: "python", js: "javascript", ts: "typescript", yml: "yaml", md: "markdown", "c++": "cpp", "c#": "csharp" };
export const normalizeLang = (lang) => {
  const l = (lang || "").toLowerCase().trim();
  return ALIASES[l] || l;
};

export async function highlightLines(code, lang) {
  const l = normalizeLang(lang);
  if (!l || !(l in bundledLanguages)) return null; // unknown language: plain text
  ready ||= createHighlighter({ themes: Object.values(THEMES), langs: [] });
  const hl = await ready;
  if (!loaded.has(l)) {
    await hl.loadLanguage(l);
    loaded.add(l);
  }
  const html = hl.codeToHtml(code, { lang: l, themes: THEMES, defaultColor: false });
  // We only need the lines inside <code>
  const m = /<code[^>]*>([\s\S]*)<\/code>/.exec(html);
  return m ? m[1] : null;
}
