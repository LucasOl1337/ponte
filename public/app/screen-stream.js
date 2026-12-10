'use strict';
// Screen stream parser (MJPEG), adaptive quality chooser, coordinate mapping, and layout math.
const MAX_FRAME_BYTES = 8 * 1024 * 1024;
const LONG_PRESS_MS = 500;
const REGION_RECONNECT_PX = 8;
// A fingertip never lands as a mathematically fixed point. At phone scale,
// 12 CSS px was small enough for ordinary taps to vanish as fake pans.
const SCREEN_GESTURE_SLOP = 24;
// Hold one finger still this long, then drag another: the wheel scrolls under
// the held finger. A pinch lands both fingers together, well under this.
const ANCHOR_SCROLL_MS = 250;

class MjpegParser {
  constructor(onFrame,boundary = 'ponte-frame') {
    this.onFrame = onFrame;
    this.boundary = boundary;
    this.header = new Uint8Array(8192);
    this.headerLength = 0;
    this.frame = null;
    this.frameOffset = 0;
    this.timestamp = null;
    this.captureMs = null;
  }
  push(chunk) {
    if (!(chunk instanceof Uint8Array)) throw new Error(t("Resposta de vídeo inválida."));
    let offset = 0;
    while (offset < chunk.length) {
      if (this.frame) {
        const count = Math.min(this.frame.length-this.frameOffset,chunk.length-offset);
        this.frame.set(chunk.subarray(offset,offset+count),this.frameOffset);
        this.frameOffset += count; offset += count;
        if (this.frameOffset === this.frame.length) {
          const frame = this.frame;
          this.frame = null; this.frameOffset = 0;
          if (frame[0] !== 255 || frame[1] !== 216 || frame[frame.length-2] !== 255 || frame[frame.length-1] !== 217) throw new Error(t("Quadro JPEG inválido."));
          this.onFrame(frame,this.timestamp,this.captureMs);
        }
        continue;
      }
      if (this.headerLength >= this.header.length) throw new Error(t("Cabeçalho do vídeo inválido."));
      this.header[this.headerLength++] = chunk[offset++];
      const n = this.headerLength;
      if (n < 4 || this.header[n-4] !== 13 || this.header[n-3] !== 10 || this.header[n-2] !== 13 || this.header[n-1] !== 10) continue;
      const header = new TextDecoder().decode(this.header.subarray(0,n-4)).replace(/^(?:\r\n)+/,'');
      if (header.split('\r\n')[0] !== `--${this.boundary}` || !/^Content-Type:\s*image\/jpeg\s*$/mi.test(header)) throw new Error(t("Formato de transmissão não reconhecido."));
      const match = /^Content-Length:\s*(\d+)\s*$/mi.exec(header);
      const length = match ? Number(match[1]) : 0;
      if (!Number.isSafeInteger(length) || length < 4 || length > MAX_FRAME_BYTES) throw new Error(t("Tamanho do quadro inválido."));
      const timestamp = /^X-Frame-Timestamp:\s*(\d+)\s*$/mi.exec(header);
      this.timestamp = timestamp ? Number(timestamp[1]) : Date.now();
      const capture = /^X-Capture-Ms:\s*(\d+)\s*$/mi.exec(header);
      this.captureMs = capture ? Number(capture[1]) : null;
      this.frame = new Uint8Array(length);
      this.frameOffset = 0; this.headerLength = 0;
    }
  }
}

function mapTouchToMonitorPixel(localX, localY, layout) {
  const imageWidth = Number(layout.imageWidth);
  const imageHeight = Number(layout.imageHeight);
  const monitorWidth = Number(layout.monitorWidth);
  const monitorHeight = Number(layout.monitorHeight);
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(monitorWidth > 0) || !(monitorHeight > 0)) return null;
  const fx = localX / imageWidth, fy = localY / imageHeight;
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx < 0 || fy < 0 || fx > 1 || fy > 1) return null;
  const source = layout.region && layout.region.w > 0 && layout.region.h > 0 ? layout.region : { x: 0, y: 0, w: monitorWidth, h: monitorHeight };
  return {
    x: Math.max(0, Math.min(monitorWidth - 1, Math.round(source.x + fx * source.w))),
    y: Math.max(0, Math.min(monitorHeight - 1, Math.round(source.y + fy * source.h))),
  };
}

function visibleMonitorRegion(layout) {
  const left = Math.max(0, Number(layout.scrollLeft) || 0);
  const top = Math.max(0, Number(layout.scrollTop) || 0);
  const previewWidth = Number(layout.previewWidth);
  const previewHeight = Number(layout.previewHeight);
  const imageWidth = Number(layout.imageWidth);
  const imageHeight = Number(layout.imageHeight);
  if (!(previewWidth > 0) || !(previewHeight > 0) || !(imageWidth > 0) || !(imageHeight > 0)) return null;
  const right = Math.min(imageWidth, left + previewWidth);
  const bottom = Math.min(imageHeight, top + previewHeight);
  if (right - left < 1 || bottom - top < 1) return null;
  const a = mapTouchToMonitorPixel(left, top, layout);
  const b = mapTouchToMonitorPixel(right, bottom, layout);
  if (!a || !b) return null;
  return { x: a.x, y: a.y, w: Math.max(1, b.x - a.x), h: Math.max(1, b.y - a.y) };
}

function isFullMonitorRegion(region, monitorWidth, monitorHeight) {
  if (!region) return true;
  return region.x <= monitorWidth * 0.02 && region.y <= monitorHeight * 0.02
    && region.w >= monitorWidth * 0.98 && region.h >= monitorHeight * 0.98;
}

// Adaptive quality. The PC paces frames at the requested rate and only slows
// down when the phone cannot drain them, so the rate that actually arrives is
// the link's honest capacity: ~49 Mbit/s for Sharp, ~7 for Balanced, ~2 for
// Light on a 1440p monitor. Auto climbs while frames arrive on time and steps
// down as soon as they lag, holding longer after each fall so the picture does
// not flap on a mobile link. "On time" is against what the PC can capture:
// grim scales on the CPU, so on a 3440×1440 monitor Balanced takes ~140 ms a
// frame and can never reach its 10 fps even on a LAN. That is not the link,
// and it must not keep Auto away from Sharp (18 ms a frame).
const LIVE_LADDER = ['light','balanced','sharp'];
// Where Auto opens. Climbing from Light took ~12 s to reach Sharp, and every
// monitor switch (a workspace on another monitor) or return from the
// background is a new session: the picture was unreadable each time. A slow
// link shows itself in the first 3 s window, so a session opens where the last
// one on this PC settled, or at Sharp when there is none from the last 30 min.
const LIVE_RUNG_TTL_MS = 30 * 60000;
function liveStartRung(saved, at) {
  const [rung, when] = String(saved || '').split('|');
  return LIVE_LADDER.includes(rung) && at - Number(when) >= 0 && at - Number(when) < LIVE_RUNG_TTL_MS ? rung : 'sharp';
}
// Auto with the video: what matters is reading the terminal when zoomed in.
// Below the monitor's own width the video is never readable (a 3440 monitor
// sent at 1920 px is as soft as Balanced), while the JPEG Sharp frame is, even
// at one frame a second. So a video held under the native width for longer
// than the WAN opening needs to climb hands over to JPEG Sharp; back on the
// video only after two JPEG windows showing room for a native step (8 Mbit/s,
// twice W4), and no sooner than a wait that doubles on every hand-over (20 s
// up to 5 min) and resets once the native picture held a minute.
// The JPEG window counts only the time spent sending: a PC whose grim takes
// most of the second would otherwise read as a slow link and never let the
// video back. The capture time comes from X-Capture-Ms and is capped at two
// thirds of the window, so a stale header cannot make a slow link look roomy.
function jpegLinkKbps(bytes, elapsedMs, captureMs) {
  return bytes * 8 / Math.max(elapsedMs - (captureMs || 0), elapsedMs / 3, 1);
}
const AUTO_SOFT_GRACE_MS = 8000, AUTO_RETURN_KBPS = 8000, AUTO_RETURN_WINDOWS = 2;
const AUTO_RETRY_MS = 20000, AUTO_RETRY_MAX_MS = 5 * 60000, AUTO_NATIVE_HELD_MS = 60000;
function createAutoChooser({ now = Date.now } = {}) {
  let mode = 'video', wait = AUTO_RETRY_MS, retryAt = 0, softSince = null, nativeSince = null, good = 0;
  return {
    get mode() { return mode; },
    // A video run starts: its first frames say nothing about the last one.
    start() { softSince = null; nativeSince = null; },
    // Each video frame: native when the encoder sends the monitor's full width.
    video(native) {
      const t = now();
      if (native) {
        softSince = null; if (nativeSince === null) nativeSince = t;
        if (t - nativeSince >= AUTO_NATIVE_HELD_MS) wait = AUTO_RETRY_MS;
        return null;
      }
      nativeSince = null; if (softSince === null) softSince = t;
      if (t - softSince < AUTO_SOFT_GRACE_MS) return null;
      mode = 'jpeg'; softSince = null; good = 0;
      retryAt = t + wait; wait = Math.min(AUTO_RETRY_MAX_MS, wait * 2);
      return 'jpeg';
    },
    // Each JPEG window (about 3 s): the kbps that arrived.
    jpeg(kbps) {
      if (mode !== 'jpeg') return null;
      good = kbps >= AUTO_RETURN_KBPS ? good + 1 : 0;
      if (good < AUTO_RETURN_WINDOWS || now() < retryAt) return null;
      mode = 'video'; good = 0;
      return 'video';
    },
  };
}
function createLiveAdapter({start = 'light', windowMs = 3000, climbAfter = 2, holdMs = 20000, maxHoldMs = 120000, now = Date.now} = {}) {
  let rung = Math.max(0, LIVE_LADDER.indexOf(start));
  let frames = 0, captureTotal = 0, captured = 0, windowStart = now(), healthy = 0, holdUntil = 0, hold = holdMs;
  function drop(at) {
    healthy = 0;
    if (rung === 0) return null;
    rung -= 1;
    holdUntil = at + hold;
    hold = Math.min(maxHoldMs, hold * 2);
    return LIVE_LADDER[rung];
  }
  return {
    get profile() { return LIVE_LADDER[rung]; },
    // captureMs: what the PC said this frame took to capture (older PCs say nothing).
    frame(captureMs) { frames += 1; if (Number.isFinite(captureMs) && captureMs > 0) { captureTotal += captureMs; captured += 1; } },
    // A stream that broke or stalled is treated as one lagging window.
    stall() { return drop(now()); },
    // Called about once a second; answers the new profile key on a change.
    evaluate(requestedFps) {
      const at = now();
      const elapsed = at - windowStart;
      if (elapsed < windowMs) return null;
      const captureFps = captured ? 1000 * captured / captureTotal : Infinity;
      const ratio = frames * 1000 / elapsed / Math.min(requestedFps, captureFps);
      frames = 0; captureTotal = 0; captured = 0; windowStart = at;
      // A window far longer than planned means the page was throttled or
      // paused, not that the link was slow: measure again from here.
      if (elapsed > windowMs * 2) return null;
      if (ratio < 0.6) return drop(at);
      if (ratio < 0.9) { healthy = 0; return null; }
      healthy += 1;
      if (healthy < climbAfter || rung === LIVE_LADDER.length - 1 || at < holdUntil) return null;
      healthy = 0; rung += 1;
      return LIVE_LADDER[rung];
    },
  };
}
const liveRungKey = () => targetNode ? `ponte-live-rung:${targetNode}` : 'ponte-live-rung';
function newLiveAdapter() { return createLiveAdapter({ start: liveStartRung(savedPreference(liveRungKey()), Date.now()) }); }
function applyLiveProfile(session, key) {
  const profile = LIVE_PROFILES[key];
  if (session.adapter) savePreference(liveRungKey(), `${key}|${Date.now()}`);
  session.fps = profile.fps; session.scale = profile.scale; session.quality = profile.quality;
  session.profileLabel = session.adapter ? `${t('Automático')} · ${t(profile.label)}` : profile.label;
}
function liveStreamPath(session) {
  let path = `/stream?monitor=${encodeURIComponent(session.monitor)}&fps=${session.fps}&scale=${session.scale}`;
  if (Number.isInteger(session.quality)) path += `&q=${session.quality}`;
  const region = session.region;
  if (region && [region.x, region.y, region.w, region.h].every(value => Number.isInteger(value))) {
    path += `&x=${region.x}&y=${region.y}&w=${region.w}&h=${region.h}`;
  }
  return path;
}

function regionsClose(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) < REGION_RECONNECT_PX && Math.abs(a.y - b.y) < REGION_RECONNECT_PX
    && Math.abs(a.w - b.w) < REGION_RECONNECT_PX && Math.abs(a.h - b.h) < REGION_RECONNECT_PX;
}

function classifyScreenGesture({ pointerCount, moved, durationMs }) {
  if (pointerCount >= 2) return 'pinch';
  if (moved) return 'pan';
  if (durationMs >= LONG_PRESS_MS) return 'longpress';
  return 'tap';
}

function workspaceDropTargetIds(workspaces, currentId) {
  // Only actual workspaces on the selected monitor are offered.
  const ids = new Set();
  for (const item of workspaces || []) {
    const id = Number(item?.id);
    if (Number.isInteger(id) && id >= 1 && id <= 100) ids.add(id);
  }
  if (Number.isInteger(currentId) && currentId >= 1 && currentId <= 100) ids.add(currentId);
  return [...ids].sort((a, b) => a - b);
}

function scaleMonitorRegion(region, factor, origin, monitorWidth, monitorHeight) {
  const source = region && region.w > 0 && region.h > 0 ? region : { x: 0, y: 0, w: monitorWidth, h: monitorHeight };
  const ox = origin?.x ?? source.x + source.w / 2;
  const oy = origin?.y ?? source.y + source.h / 2;
  const w = Math.max(8, Math.min(monitorWidth, source.w * factor));
  const h = Math.max(8, Math.min(monitorHeight, source.h * factor));
  const x = Math.max(0, Math.min(monitorWidth - w, ox - (ox - source.x) * (w / source.w)));
  const y = Math.max(0, Math.min(monitorHeight - h, oy - (oy - source.y) * (h / source.h)));
  const next = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  return isFullMonitorRegion(next, monitorWidth, monitorHeight) ? null : next;
}

function nativePreviewRegion(previewWidth, previewHeight, monitorWidth, monitorHeight, origin) {
  const pw = Math.round(Number(previewWidth));
  const ph = Math.round(Number(previewHeight));
  if (!(pw > 0) || !(ph > 0) || !(monitorWidth > 0) || !(monitorHeight > 0)) return null;
  const previewRatio = pw / ph;
  let w = Math.min(monitorWidth, Math.max(8, pw));
  let h = Math.max(8, Math.round(w / previewRatio));
  if (h > monitorHeight) {
    h = monitorHeight;
    w = Math.min(monitorWidth, Math.max(8, Math.round(h * previewRatio)));
  }
  const ox = origin && Number.isFinite(Number(origin.x)) ? Number(origin.x) : w / 2;
  const oy = origin && Number.isFinite(Number(origin.y)) ? Number(origin.y) : h / 2;
  const x = Math.max(0, Math.min(monitorWidth - w, Math.round(ox - w / 2)));
  const y = Math.max(0, Math.min(monitorHeight - h, Math.round(oy - h / 2)));
  const next = { x: x, y: y, w: w, h: h };
  return isFullMonitorRegion(next, monitorWidth, monitorHeight) ? null : next;
}

// ---- The free area: the part of the preview no control sits on.
// Controls that stay over the monitor (the button rail, the workspace strip)
// each hug one edge of the preview. Whatever they cover is taken off that
// edge, so the image is fitted inside what is left and a zoomed view can be
// panned until any PC pixel sits inside it. Nothing on the PC is ever stuck
// under a button: move it into the free area and tap it.
function screenControlInsets(preview, boxes) {
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  if (!(pw > 0) || !(ph > 0)) return insets;
  const px = Number(preview.left) || 0, py = Number(preview.top) || 0;
  const MARGIN = 6;
  for (const box of boxes || []) {
    if (!box || !(box.width > 0) || !(box.height > 0)) continue;
    const left = Math.max(0, box.left - px), top = Math.max(0, box.top - py);
    const right = Math.max(0, px + pw - (box.left + box.width)), bottom = Math.max(0, py + ph - (box.top + box.height));
    // Off the preview entirely: nothing to clear.
    if (box.left >= px + pw || box.left + box.width <= px || box.top >= py + ph || box.top + box.height <= py) continue;
    // The edge it hugs is the nearest one; a long bar picks its long side.
    const wide = box.width >= box.height;
    const side = wide ? (top <= bottom ? 'top' : 'bottom') : (left <= right ? 'left' : 'right');
    const reach = side === 'top' ? top + box.height : side === 'bottom' ? bottom + box.height : side === 'left' ? left + box.width : right + box.width;
    insets[side] = Math.max(insets[side], Math.round(reach + MARGIN));
  }
  // Never let controls eat more than 45% of either axis: a huge inset would
  // shrink the monitor to nothing. The overscroll still covers the rest.
  const cap = (a, b, size) => { const total = insets[a] + insets[b], max = size * 0.45; if (total > max) { const k = max / total; insets[a] = Math.floor(insets[a] * k); insets[b] = Math.floor(insets[b] * k); } };
  cap('left', 'right', pw); cap('top', 'bottom', ph);
  return insets;
}
function fitScreenBase(preview, natural, insets) {
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  const freeW = Math.max(1, pw - (insets?.left || 0) - (insets?.right || 0));
  const freeH = Math.max(1, ph - (insets?.top || 0) - (insets?.bottom || 0));
  const ratio = (natural?.w || 16) / (natural?.h || 9);
  let w = freeW, h = freeW / ratio;
  if (h > freeH) { h = freeH; w = freeH * ratio; }
  return { w, h };
}
// Pan limits for an image of size sw x sh. At 1x (it fits the free area) it is
// centred in the free area. Zoomed, each image edge may travel to the matching
// free-area edge, past the preview edge by exactly the control inset: that
// overscroll is what lets the corner of the PC come out from under the rail.
function screenPanBounds(preview, insets, sw, sh) {
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  const t = insets?.top || 0, r = insets?.right || 0, b = insets?.bottom || 0, l = insets?.left || 0;
  const freeW = pw - l - r, freeH = ph - t - b;
  // Smaller than the free area: it moves freely inside it (no jump when a
  // pinch starts). Larger: its edges travel to the free area's edges.
  const axis = (size, free, start, end, full) => size <= free + 0.5
    ? { min: start, max: Math.max(start, full - end - size) }
    : { min: Math.min(full - end - size, start), max: start };
  return { x: axis(sw, freeW, l, r, pw), y: axis(sh, freeH, t, b, ph) };
}
function clampPan(value, bounds) { return Math.min(bounds.max, Math.max(bounds.min, value)); }
const centerPan = bounds => (bounds.min + bounds.max) / 2;
// The 1x frame: the biggest fitted image that touches no control. Leftover
// letterbox often has room for the controls already (an ultrawide in portrait
// leaves most of the height empty), so only the edges that collide give up
// space. Zoomed, every control edge is honoured for the overscroll.
function screenFrame(preview, natural, boxes) {
  const all = screenControlInsets(preview, boxes);
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const live = (boxes || []).filter(box => box && box.width > 0 && box.height > 0);
  const hits = rect => live.some(box => rect.left < box.left + box.width - 0.5 && box.left < rect.left + rect.width - 0.5 && rect.top < box.top + box.height - 0.5 && box.top < rect.top + rect.height - 0.5);
  let best = null;
  for (const insets of [zero, { ...zero, left: all.left, right: all.right }, { ...zero, top: all.top, bottom: all.bottom }, all]) {
    const base = fitScreenBase(preview, natural, insets);
    const bounds = screenPanBounds(preview, insets, base.w, base.h);
    const rect = { left: (Number(preview?.left) || 0) + centerPan(bounds.x), top: (Number(preview?.top) || 0) + centerPan(bounds.y), width: base.w, height: base.h };
    if (hits(rect)) continue;
    if (!best || base.w > best.w + 0.5) best = { w: base.w, h: base.h, fit: insets };
  }
  if (!best) { const base = fitScreenBase(preview, natural, all); best = { w: base.w, h: base.h, fit: all }; }
  return { ...best, pan: all };
}
// The state HUD (top left: monitor, "No new frames", RECONNECTING) and the
// status note (bottom: "Connection interrupted. Retrying in 4s.") are text the
// owner must read, so no control may sit on them. The workspace strip hugs the
// top right and the button rail the bottom right; either can reach across a
// phone, and the owner can move buttons anywhere (Organize). Each label keeps
// its spot when it is clear, else tries the alternatives in order and takes
// the first one that touches no control and stays on the preview:
//   HUD:  its spot, then narrowed (wrapping) to the room left of the strip,
//         so it stays in the top band, then under whatever covers it;
//   note: its spot, then narrowed (wrapping) to the room left of the rail,
//         then raised above the rail;
//   both: on a short preview (360 px phone, keyboard and typing bar open)
//         none of that fits, so the HUD goes compact (one row, without the
//         "No new frames" line the RECONNECTING badge already says) and the
//         note is tried again in the room that frees under it.
// measure(width) is the label's height at that width (it wraps);
// measureHudCompact(maxWidth) is the compact HUD's {width, height}. Boxes are
// page coordinates. The result says where each label's box goes, or null to
// leave it as it is.
function screenStatusPlacement({ area, hud, note, blockers, measureHud, measureNote, measureHudCompact, gap = 6, minWidth = 120 }) {
  const live = (blockers || []).filter(box => box && box.width > 0 && box.height > 0);
  const hits = (rect, list) => list.some(box => rect.left < box.left + box.width - 0.5 && box.left < rect.left + rect.width - 0.5 && rect.top < box.top + box.height - 0.5 && box.top < rect.top + rect.height - 0.5);
  const onArea = rect => !area || (rect.left >= area.left - 0.5 && rect.top >= area.top - 0.5 && rect.left + rect.width <= area.left + area.width + 0.5 && rect.top + rect.height <= area.top + area.height + 0.5);
  const free = (rect, list) => !hits(rect, list) && onArea(rect);
  // The nearest control edge to the right of `left` inside the band [top, top+height].
  const roomRight = (left, top, height, fallback) => live
    .filter(box => box.top < top + height && top < box.top + box.height && box.left + box.width > left && box.left > left)
    .reduce((edge, box) => Math.min(edge, box.left - gap), fallback);
  const pick = (candidates, list) => candidates.find(rect => rect && free(rect, list)) || null;
  let hudBox = null, hudPlace = null;
  if (hud && hud.width > 0 && hud.height > 0) {
    let below = { ...hud };
    for (let i = 0; i < 4; i++) {
      const over = live.filter(box => hits(below, [box]));
      if (!over.length) break;
      below = { ...below, top: Math.max(...over.map(box => box.top + box.height)) + gap };
    }
    const width = roomRight(hud.left, hud.top, hud.height, hud.left + hud.width) - hud.left;
    const narrow = width >= minWidth && width < hud.width && measureHud ? { left: hud.left, top: hud.top, width, height: measureHud(width) } : null;
    const chosen = pick([hud, narrow, below], live);
    hudBox = chosen || hud;
    hudPlace = chosen && chosen !== hud ? { top: chosen.top, width: chosen.width < hud.width ? chosen.width : null } : null;
  }
  let notePlace = null;
  if (note && note.width > 0 && note.height > 0) {
    const bottom = note.top + note.height;
    let narrow = null;
    const width = roomRight(note.left, note.top, note.height, note.left + note.width) - note.left;
    if (width >= minWidth && width < note.width && measureNote) {
      const height = measureNote(width);
      // Taller once it wraps: check the room again over the new band.
      const room = roomRight(note.left, bottom - height, height, note.left + note.width) - note.left;
      if (room >= width - 0.5) narrow = { left: note.left, top: bottom - height, width, height };
    }
    const noteSpot = others => {
      let above = { ...note };
      for (let i = 0; i < 4; i++) {
        const over = others.filter(box => hits(above, [box]));
        if (!over.length) break;
        above = { ...above, top: Math.min(...over.map(box => box.top)) - gap - note.height };
      }
      return pick([note, narrow, above], others);
    };
    let chosen = noteSpot(hudBox ? [...live, hudBox] : live);
    if (!chosen && hud && hud.width > 0 && hud.height > 0 && measureHudCompact) {
      // Up to the next control itself: free() below still keeps it off it.
      const room = roomRight(hud.left, hud.top, hud.height, area ? area.left + area.width : hud.left + hud.width + gap) + gap - hud.left;
      const size = room > 0 ? measureHudCompact(room) : null;
      const compact = size && size.width <= room + 0.5 ? { left: hud.left, top: hud.top, width: size.width, height: size.height } : null;
      const spot = compact && free(compact, live) ? noteSpot([...live, compact]) : null;
      if (spot) { chosen = spot; hudPlace = { top: hud.top, width: null, compact: true }; }
    }
    notePlace = chosen && chosen !== note ? { bottom: chosen.top + chosen.height, width: chosen.width < note.width ? chosen.width : null } : null;
  }
  return { hud: hudPlace, note: notePlace };
}

