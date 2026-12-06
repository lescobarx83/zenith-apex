import assert from "node:assert/strict";

export function parseColor(input) {
  if (!input || typeof input !== "string") {
    throw new Error(`Invalid CSS color: ${String(input)}`);
  }
  const s = input.trim().toLowerCase();
  if (s === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  if (s === "black") return { r: 0, g: 0, b: 0, a: 1 };
  if (s === "white") return { r: 255, g: 255, b: 255, a: 1 };

  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
    throw new Error(`Unsupported hex color: ${input}`);
  }

  const rgbaComma = s.match(
    /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+%?))?\s*\)$/,
  );
  if (rgbaComma) {
    const r = Number(rgbaComma[1]);
    const g = Number(rgbaComma[2]);
    const b = Number(rgbaComma[3]);
    let a = 1;
    if (rgbaComma[4] !== undefined) {
      a = rgbaComma[4].endsWith("%")
        ? parseFloat(rgbaComma[4]) / 100
        : Number(rgbaComma[4]);
    }
    if ([r, g, b, a].some((n) => Number.isNaN(n))) {
      throw new Error(`NaN channel in color: ${input}`);
    }
    return { r, g, b, a };
  }

  const rgbaSpace = s.match(
    /^rgba?\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/,
  );
  if (rgbaSpace) {
    const r = Number(rgbaSpace[1]);
    const g = Number(rgbaSpace[2]);
    const b = Number(rgbaSpace[3]);
    let a = 1;
    if (rgbaSpace[4] !== undefined) {
      a = rgbaSpace[4].endsWith("%")
        ? parseFloat(rgbaSpace[4]) / 100
        : Number(rgbaSpace[4]);
    }
    if ([r, g, b, a].some((n) => Number.isNaN(n))) {
      throw new Error(`NaN channel in color: ${input}`);
    }
    return { r, g, b, a };
  }

  throw new Error(`Cannot parse CSS color: ${input}`);
}

export function srgbChannelToLinear(c255) {
  const s = Math.min(1, Math.max(0, c255 / 255));
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color) {
  const c = typeof color === "string" ? parseColor(color) : color;
  const r = srgbChannelToLinear(c.r);
  const g = srgbChannelToLinear(c.g);
  const b = srgbChannelToLinear(c.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function compositeOver(fgInput, bgInput) {
  const fg = typeof fgInput === "string" ? parseColor(fgInput) : fgInput;
  const bg = typeof bgInput === "string" ? parseColor(bgInput) : bgInput;
  const a = Math.min(1, Math.max(0, fg.a ?? 1));
  return {
    r: a * fg.r + (1 - a) * bg.r,
    g: a * fg.g + (1 - a) * bg.g,
    b: a * fg.b + (1 - a) * bg.b,
    a: a + (1 - a) * (bg.a ?? 1),
  };
}

export function compositeLayers(layersBottomUp) {
  if (layersBottomUp.length === 0) {
    throw new Error("compositeLayers requires at least one layer");
  }
  let acc =
    typeof layersBottomUp[0] === "string"
      ? parseColor(layersBottomUp[0])
      : { ...layersBottomUp[0] };
  for (let i = 1; i < layersBottomUp.length; i++) {
    acc = compositeOver(layersBottomUp[i], acc);
  }
  return acc;
}

export function contrastRatio(fgInput, bgInput) {
  const bg = typeof bgInput === "string" ? parseColor(bgInput) : bgInput;
  const fgRaw = typeof fgInput === "string" ? parseColor(fgInput) : fgInput;
  const fg = fgRaw.a < 1 ? compositeOver(fgRaw, bg) : fgRaw;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatColor(c) {
  return `rgba(${c.r.toFixed(1)}, ${c.g.toFixed(1)}, ${c.b.toFixed(1)}, ${(c.a ?? 1).toFixed(3)})`;
}

export function assertContrast(label, fgInput, bgInput, minRatio = 4.5) {
  const fg = typeof fgInput === "string" ? parseColor(fgInput) : fgInput;
  const bg = typeof bgInput === "string" ? parseColor(bgInput) : bgInput;
  const ratio = contrastRatio(fg, bg);
  assert.ok(
    ratio >= minRatio,
    `WCAG AA fail [${label}]: CR=${ratio.toFixed(2)}:1 < ${minRatio.toFixed(2)}:1 (fg=${formatColor(fg)} over bg=${formatColor(bg)})`,
  );
  return ratio;
}
