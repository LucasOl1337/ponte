'use strict';
// Dev: an agent terminal on the whole screen. It reads the same private tmux
// session as Terminals, with colours (format=ansi), sized to the phone's own
// character grid, and with the keys Claude Code uses a tap away.
const DEV_FONT_MIN = 9, DEV_FONT_MAX = 22, DEV_FONT_DEFAULT = 12, DEV_LINE_HEIGHT = 1.25;
const DEV_TEXT_LIMIT = 16000;
const ANSI_16 = ['#20231e','#e8766b','#a6d189','#e5c07b','#7fb4f0','#c9a0f0','#6fcfd6','#d7dccd','#6b7563','#ff9187','#c3f09a','#ffd68a','#9fcbff','#e1bcff','#8ee6ee','#ffffff'];
const ANSI_SPLIT_RE = /(\x1b\[[0-9;:]*m)/;
const ANSI_SGR_RE = /^\x1b\[[0-9;:]*m$/;
const ANSI_STRIP_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b[^[\]]?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
// xterm's 256 colours: 16 named, a 6×6×6 cube, then 24 greys.
function ansiColor(index) {
  if (!Number.isInteger(index) || index < 0 || index > 255) return null;
  if (index < 16) return ANSI_16[index];
  const hex = value => (value < 16 ? '0' : '') + value.toString(16);
  if (index < 232) { const n = index - 16, step = value => value ? value * 40 + 55 : 0; return `#${hex(step(Math.floor(n / 36)))}${hex(step(Math.floor(n / 6) % 6))}${hex(step(n % 6))}`; }
  const grey = 8 + (index - 232) * 10; return `#${hex(grey)}${hex(grey)}${hex(grey)}`;
}
function sgrApply(style, source) {
  const params = source === '' ? [0] : source.replace(/:/g,';').split(';').map(value => value === '' ? -1 : Number(value));
  for (let i = 0; i < params.length; i++) {
    const code = params[i] < 0 ? 0 : params[i];
    if (code === 0) { style.fg = style.bg = null; style.bold = style.dim = style.italic = style.underline = style.inverse = style.strike = false; }
    else if (code === 1) style.bold = true;
    else if (code === 2) style.dim = true;
    else if (code === 3) style.italic = true;
    else if (code === 4) style.underline = true;
    else if (code === 7) style.inverse = true;
    else if (code === 9) style.strike = true;
    else if (code === 22) style.bold = style.dim = false;
    else if (code === 23) style.italic = false;
    else if (code === 24) style.underline = false;
    else if (code === 27) style.inverse = false;
    else if (code === 29) style.strike = false;
    else if (code >= 30 && code <= 37) style.fg = ANSI_16[code - 30];
    else if (code === 39) style.fg = null;
    else if (code >= 40 && code <= 47) style.bg = ANSI_16[code - 40];
    else if (code === 49) style.bg = null;
    else if (code >= 90 && code <= 97) style.fg = ANSI_16[code - 82];
    else if (code >= 100 && code <= 107) style.bg = ANSI_16[code - 92];
    else if (code === 38 || code === 48) {
      let color = null;
      if (params[i + 1] === 5 && Number.isInteger(params[i + 2]) && params[i + 2] >= 0 && params[i + 2] < 256) { color = ansiColor(params[i + 2]); i += 2; }
      else if (params[i + 1] === 2) {
        // 38;2;r;g;b, or the colon form 38:2::r:g:b with an empty colour space.
        let j = i + 2; if (params[j] === -1 && params.length - j > 3) j++;
        const r = params[j], g = params[j + 1], b = params[j + 2];
        if (Number.isInteger(r) && Number.isInteger(g) && Number.isInteger(b) && r >= 0 && r < 256 && g >= 0 && g < 256 && b >= 0 && b < 256) {
          color = `rgb(${r},${g},${b})`;
        }
        i = j + 2;
      } else break;
      if (color) { if (code === 38) style.fg = color; else style.bg = color; }
    }
  }
}
function devStyle(style) {
  const fg = style.inverse ? (style.bg || 'var(--dev-bg)') : style.fg, bg = style.inverse ? (style.fg || 'var(--dev-fg)') : style.bg;
  const css = [];
  if (fg) css.push(`color:${fg}`);
  if (bg) css.push(`background:${bg}`);
  if (style.bold) css.push('font-weight:700');
  if (style.dim) css.push('opacity:.6');
  if (style.italic) css.push('font-style:italic');
  if (style.underline || style.strike) css.push(`text-decoration:${style.underline && style.strike ? 'underline line-through' : style.underline ? 'underline' : 'line-through'}`);
  return css.join(';');
}
// Terminal cells: wide East Asian characters and emoji take two, combining
// marks none. Enough to put the cursor where tmux says it is.
function devCellWidth(code) {
  if (code >= 0x300 && code <= 0x36f || code === 0x200d || code >= 0xfe00 && code <= 0xfe0f) return 0;
  if (code >= 0x1100 && code <= 0x115f || code >= 0x2e80 && code <= 0xa4cf || code >= 0xac00 && code <= 0xd7a3 || code >= 0xf900 && code <= 0xfaff || code >= 0xfe30 && code <= 0xfe4f || code >= 0xff00 && code <= 0xff60 || code >= 0xffe0 && code <= 0xffe6 || code >= 0x1f300 && code <= 0x1faff || code >= 0x20000 && code <= 0x3fffd) return 2;
  return 1;
}
// Claude Code draws these symbols, which no font on the phone has (Droid Sans
// Mono, Roboto, Noto Symbols; ⏸ only as a wide colour emoji): each becomes a
// one-cell look-alike the phone can draw, so columns stay aligned.
const DEV_GLYPHS = {'\u23f4':'\u25c2','\u23f5':'\u25b8','\u23f6':'\u25b4','\u23f7':'\u25be','\u23f8':'\u2016','\u23fa':'\u25cf','\u23f9':'\u25a0','\u23bf':'\u2514'};
const DEV_GLYPH_PATTERN = /[\u23f4-\u23f8\u23fa\u23f9\u23bf]/g;
// Only SGR survives from the server; anything else that slips through is
// dropped, and every character is escaped before it becomes HTML.
function ansiToHtml(text, cursor, rows) {
  const lines = String(text || '').replace(/\n$/,'').split('\n');
  const cursorLine = cursor && cursor.visible && rows > 0 ? lines.length - rows + cursor.y : -1;
  return lines.map((line, index) => {
    const style = {fg:null,bg:null,bold:false,dim:false,italic:false,underline:false,inverse:false,strike:false};
    let html = '', column = 0, cursorDone = index !== cursorLine;
    const flush = (chunk, css) => { if (chunk) html += css ? `<span style="${escaped(css)}">${escaped(chunk)}</span>` : escaped(chunk); };
    const parts = line.indexOf('\x1b') === -1 ? [line] : line.split(ANSI_SPLIT_RE);
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (!part) continue;
      if (part.charCodeAt(0) === 27 && ANSI_SGR_RE.test(part)) { sgrApply(style, part.slice(2,-1)); continue; }
      const clean = part.replace(ANSI_STRIP_RE,'').replace(DEV_GLYPH_PATTERN, ch => DEV_GLYPHS[ch]);
      const css = devStyle(style);
      if (cursorDone) { flush(clean, css); continue; }
      let chunk = '';
      for (const ch of clean) {
        if (!cursorDone && column >= cursor.x) { flush(chunk, css); chunk = ''; html += `<span class="dev-cursor">${escaped(ch)}</span>`; cursorDone = true; column += devCellWidth(ch.codePointAt(0)); continue; }
        chunk += ch; column += devCellWidth(ch.codePointAt(0));
      }
      flush(chunk, css);
    }
    if (!cursorDone) html += `${' '.repeat(Math.max(0, cursor.x - column))}<span class="dev-cursor"> </span>`;
    return html;
  }).join('\n');
}
function devGrid(width, height, cellWidth, cellHeight) {
  if (!(width > 0 && height > 0 && cellWidth > 0 && cellHeight > 0)) return null;
  return { cols: Math.max(20, Math.min(240, Math.floor(width / cellWidth))), rows: Math.max(8, Math.min(100, Math.floor(height / cellHeight))) };
}
