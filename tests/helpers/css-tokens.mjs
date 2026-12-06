import fs from "node:fs";
import path from "node:path";
import { WORKSPACE_ROOT } from "./ts-loader.mjs";

export function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function splitDeclarations(block) {
  const decls = [];
  let cur = "";
  let parenDepth = 0;
  let quote = null;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (quote) {
      cur += ch;
      if (ch === quote && block[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    if (ch === ";" && parenDepth === 0) {
      const trimmed = cur.trim();
      if (trimmed) {
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx > 0) {
          decls.push({
            prop: trimmed.slice(0, colonIdx).trim(),
            value: trimmed.slice(colonIdx + 1).trim(),
          });
        }
      }
      cur = "";
    } else {
      cur += ch;
    }
  }
  const tail = cur.trim();
  if (tail) {
    const colonIdx = tail.indexOf(":");
    if (colonIdx > 0) {
      decls.push({
        prop: tail.slice(0, colonIdx).trim(),
        value: tail.slice(colonIdx + 1).trim(),
      });
    }
  }
  return decls;
}

export function parseCssRules(cssText) {
  const clean = stripCssComments(cssText);
  const rules = [];
  let order = 0;

  function parseBlock(src, media = null) {
    let i = 0;
    const len = src.length;
    while (i < len) {
      while (i < len && /\s/.test(src[i])) i++;
      if (i >= len) break;

      const braceOpen = src.indexOf("{", i);
      if (braceOpen < 0) break;
      const header = src.slice(i, braceOpen).trim();

      let depth = 1;
      let j = braceOpen + 1;
      let quote = null;
      while (j < len && depth > 0) {
        const ch = src[j];
        if (quote) {
          if (ch === quote && src[j - 1] !== "\\") quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "{") {
          depth++;
        } else if (ch === "}") {
          depth--;
        }
        j++;
      }
      const body = src.slice(braceOpen + 1, j - 1);
      i = j;

      if (header.startsWith("@media")) {
        const mediaCond = header.slice(6).trim();
        parseBlock(body, media ? `${media} && ${mediaCond}` : mediaCond);
      } else if (header.startsWith("@")) {
        // Ignore @keyframes, @property, etc. for rule matching, keep raw in source checks
      } else {
        const declarations = splitDeclarations(body);
        const declMap = {};
        for (const d of declarations) {
          declMap[d.prop] = d.value;
        }
        const selectors = header
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        for (const selector of selectors) {
          rules.push({
            selector,
            media,
            declarations,
            declMap,
            order: order++,
          });
        }
      }
    }
  }

  parseBlock(clean, null);
  return rules;
}

function matchesRootSelector(selector, ctx) {
  if (!selector.startsWith(":root")) return null;
  const suffix = selector.slice(5).trim();
  if (!suffix) return { attrCount: 0 };

  // Must only be attribute selectors on :root
  const attrRegex = /^(\[data-[a-z-]+="[^"]*"\])+$/;
  if (!attrRegex.test(suffix)) return null;

  const attrs = [...suffix.matchAll(/\[data-([a-z-]+)="([^"]*)"\]/g)];
  for (const [, key, val] of attrs) {
    if (key === "theme" && ctx.theme !== val) return null;
    if (key === "accent" && ctx.accent !== val) return null;
    if (key === "font" && ctx.font !== val) return null;
    if (key === "font-size" && ctx.fontSize !== val) return null;
    if (key === "aura" && ctx.aura !== val) return null;
  }
  return { attrCount: attrs.length };
}

function evaluateCalcExpressions(value) {
  let out = value;
  let guard = 0;
  while (out.includes("calc(") && guard++ < 12) {
    const replaced = out.replace(
      /calc\(([^()]+)\)/g,
      (full, inner) => {
        const expr = inner.trim();
        if (!/^[0-9.\s+\-*/]+$/.test(expr)) return full;
        try {
          const val = Function(`"use strict"; return (${expr});`)();
          if (typeof val === "number" && Number.isFinite(val)) {
            return String(Number(val.toFixed(6)));
          }
        } catch {
          return full;
        }
        return full;
      },
    );
    if (replaced === out) break;
    out = replaced;
  }
  return out;
}

export function resolveCssVars(value, vars, depth = 0) {
  if (depth > 16 || typeof value !== "string") return value;
  let out = value;
  let changed = false;

  // Replace innermost var(...) calls iteratively
  const varRegex = /var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^()]+(?:\([^()]*\)[^()]*)*))?\)/g;
  out = out.replace(varRegex, (match, name, fallback) => {
    if (name in vars && vars[name] !== undefined && vars[name] !== "") {
      changed = true;
      return vars[name];
    }
    if (fallback !== undefined) {
      changed = true;
      return fallback.trim();
    }
    return match;
  });

  if (changed) {
    out = resolveCssVars(out, vars, depth + 1);
  }
  return evaluateCalcExpressions(out);
}

export function loadStylesheetRules({ includeDist = false } = {}) {
  const tokensCss = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src/styles/tokens.css"),
    "utf8",
  );
  const globalCss = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src/styles/global.css"),
    "utf8",
  );

  const rawText = `${tokensCss}\n${globalCss}`;
  const rules = parseCssRules(rawText);

  let distCssText = null;
  let distRules = null;
  if (includeDist) {
    const assetsDir = path.join(WORKSPACE_ROOT, "dist/assets");
    if (fs.existsSync(assetsDir)) {
      const cssFiles = fs
        .readdirSync(assetsDir)
        .filter((f) => f.endsWith(".css"))
        .sort();
      if (cssFiles.length > 0) {
        distCssText = cssFiles
          .map((f) => fs.readFileSync(path.join(assetsDir, f), "utf8"))
          .join("\n");
        distRules = parseCssRules(distCssText);
      }
    }
  }

  return {
    tokensCss,
    globalCss,
    rawText,
    rules,
    distCssText,
    distRules,
  };
}

export function computeRootTokens(
  rules,
  {
    theme = "dark",
    accent = "violet",
    font = "sans",
    fontSize = "md",
    aura = "on",
    glassOpacity = 90,
  } = {},
) {
  const ctx = { theme, accent, font, fontSize, aura };
  const matched = [];
  for (const rule of rules) {
    if (rule.media) continue;
    const m = matchesRootSelector(rule.selector, ctx);
    if (m) {
      matched.push({ rule, attrCount: m.attrCount });
    }
  }
  matched.sort((a, b) => a.attrCount - b.attrCount || a.rule.order - b.rule.order);

  const rawVars = {};
  for (const { rule } of matched) {
    for (const d of rule.declarations) {
      if (d.prop.startsWith("--")) {
        rawVars[d.prop] = d.value;
      }
    }
  }

  // Apply dynamic runtime glass opacity just like useThemeSync.ts
  const clamped = Math.min(100, Math.max(70, Number(glassOpacity) || 90)) / 100;
  rawVars["--zenith-glass-alpha"] = String(clamped);

  const resolved = {};
  for (const key of Object.keys(rawVars)) {
    resolved[key] = resolveCssVars(rawVars[key], rawVars);
  }
  return { rawVars, resolved };
}

export function getResolvedRuleProps(
  rules,
  selectorPredicate,
  tokenCtx = {},
  mediaFilter = null,
) {
  const { rawVars } = computeRootTokens(rules, tokenCtx);
  const props = {};
  for (const rule of rules) {
    if (mediaFilter !== null && rule.media !== mediaFilter) continue;
    if (mediaFilter === null && rule.media !== null) continue;
    const matched =
      typeof selectorPredicate === "function"
        ? selectorPredicate(rule.selector)
        : rule.selector === selectorPredicate;
    if (matched) {
      for (const d of rule.declarations) {
        props[d.prop] = resolveCssVars(d.value, rawVars);
      }
    }
  }
  return props;
}

export function getRulesMatching(rules, selectorPredicate, mediaFilter = undefined) {
  return rules.filter((r) => {
    if (mediaFilter !== undefined && r.media !== mediaFilter) return false;
    return typeof selectorPredicate === "function"
      ? selectorPredicate(r.selector)
      : r.selector === selectorPredicate;
  });
}
