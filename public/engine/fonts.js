/**
 * Font stacks and browser font loading.
 *
 * Built-in fonts are always available. A custom font is a font file uploaded
 * to the local service (or supplied by an embedding host); before measuring
 * or drawing text we load it through the CSS Font Loading API.
 */

export const FONT_STACKS = Object.freeze({
  sans: '"Segoe UI", Arial, "Microsoft YaHei", "PingFang SC", sans-serif',
  serif: 'Georgia, "Times New Roman", "Songti SC", "SimSun", serif',
  mono: '"Cascadia Code", "SFMono-Regular", Consolas, "Courier New", monospace',
});

const CUSTOM_FONT_WEIGHT = 400;
const loadedCustomFonts = new Map();

function customFamily(fontId) {
  return `MoteFont_${String(fontId).replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function builtinSpec(fontKey) {
  return {
    key: fontKey,
    family: null,
    stack: FONT_STACKS[fontKey] ?? FONT_STACKS.serif,
    weight: 700,
  };
}

export function resolveDefaultFontUrl(fontId) {
  return `/api/v1/fonts/${encodeURIComponent(fontId)}/content`;
}

/**
 * Returns { key, family, stack, weight } ready for canvas text measuring.
 * Rejects when a custom font cannot be loaded, so the caller can show a clear
 * error instead of silently rendering a fallback font.
 */
export async function ensureTextFont(source, resolveFontUrl = resolveDefaultFontUrl) {
  if (source.font !== "custom") return builtinSpec(source.font);
  if (!source.fontId) throw new Error("自定义字体缺少字体编号。");

  let pending = loadedCustomFonts.get(source.fontId);
  if (!pending) {
    pending = (async () => {
      if (typeof FontFace === "undefined" || !document.fonts?.add) {
        throw new Error("当前浏览器不支持加载自定义字体。");
      }
      const url = resolveFontUrl(source.fontId);
      if (typeof url !== "string" || !url) throw new Error("无法确定自定义字体的地址。");
      const absolute = new URL(url, document.baseURI).href;
      const family = customFamily(source.fontId);
      const face = new FontFace(family, `url(${JSON.stringify(absolute)})`, {
        weight: String(CUSTOM_FONT_WEIGHT),
        style: "normal",
      });
      let loaded;
      try {
        loaded = await face.load();
      } catch {
        throw new Error("自定义字体无法加载。请确认字体文件有效、格式受浏览器支持，并重新上传。");
      }
      document.fonts.add(loaded);
      return {
        key: "custom",
        family,
        stack: `"${family}"`,
        weight: CUSTOM_FONT_WEIGHT,
      };
    })();
    loadedCustomFonts.set(source.fontId, pending);
    pending.catch(() => {
      if (loadedCustomFonts.get(source.fontId) === pending) {
        loadedCustomFonts.delete(source.fontId);
      }
    });
  }
  return pending;
}
