import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { makeDocument, makeWindow } from './helpers/dom.mjs';
import { runAppWithModules } from './helpers/app-scripts.mjs';

// Evaluate the production parser alone: no DOM initialization, network access,
// actual monitor capture or microphone permission is involved in these tests.
const [source, parserSource, mediaSource, htmlSource, i18nSource] = await Promise.all([
  readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/app/screen-stream.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/app/media-ui.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/i18n.js', import.meta.url), 'utf8'),
]);
const MAX_FRAME = 8 * 1024 * 1024;
const timestamp = 1770000000000;

function harness(onFrame = () => {}) {
  let allocated = 0;
  let copied = 0;
  const TrackedArray = new Proxy(Uint8Array, {
    construct(target, args) {
      const array = Reflect.construct(target, args);
      allocated += array.byteLength;
      Object.defineProperty(array, 'set', { value(input, offset) {
        copied += input.byteLength;
        return Uint8Array.prototype.set.call(this, input, offset);
      } });
      return array;
    },
  });
  const context = vm.createContext({ Uint8Array: TrackedArray, TextDecoder, Date, t: key => key });
  vm.runInContext(`${parserSource}\nglobalThis.Parser = MjpegParser;`, context);
  return { parser: new context.Parser(onFrame), allocated: () => allocated, copied: () => copied };
}

function packet(size = 32, frameTimestamp = timestamp) {
  const bytes = Buffer.alloc(size, 0x61);
  bytes[0] = 255; bytes[1] = 216; bytes[size - 2] = 255; bytes[size - 1] = 217;
  return Buffer.concat([
    Buffer.from(`--ponte-frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${size}\r\nX-Frame-Timestamp: ${frameTimestamp}\r\n\r\n`),
    bytes, Buffer.from('\r\n'),
  ]);
}

test('MJPEG reconstructs headers, timestamps and multiple frames at every split boundary', () => {
  const input = Buffer.concat([packet(32), packet(64, timestamp + 100)]);
  for (let split = 0; split <= input.length; split++) {
    const frames = [];
    const { parser } = harness((bytes, at) => frames.push({ length: bytes.length, at }));
    parser.push(input.subarray(0, split));
    parser.push(input.subarray(split));
    assert.deepEqual(frames, [{ length: 32, at: timestamp }, { length: 64, at: timestamp + 100 }], `split ${split}`);
  }
});

test('MJPEG accepts one-byte fragments and does not emit a partial image', () => {
  const frames = [];
  const { parser } = harness(bytes => frames.push(bytes.length));
  const input = packet(128);
  for (let index = 0; index < input.length - 3; index++) parser.push(input.subarray(index, index + 1));
  assert.equal(frames.length, 0);
  parser.push(input.subarray(input.length - 3));
  assert.deepEqual(frames, [128]);
});

test('MJPEG accepts valid frames whose combined transport chunk exceeds the per-frame cap', () => {
  const size = 4 * 1024 * 1024 + 40000;
  const frames = [];
  const h = harness(bytes => frames.push(bytes.length));
  h.parser.push(Buffer.concat([packet(size), packet(size)]));
  assert.deepEqual(frames, [size, size]);
  assert.ok(h.allocated() <= size * 2 + 8192);
  assert.ok(h.copied() <= size * 2);
});

test('MJPEG accepts an 8 MiB frame tail coalesced with the next frame', () => {
  const frames = [];
  const { parser } = harness(bytes => frames.push(bytes.length));
  const first = packet(MAX_FRAME);
  parser.push(first.subarray(0, first.length - 64));
  parser.push(Buffer.concat([first.subarray(first.length - 64), packet(128 * 1024 - 300)]));
  assert.deepEqual(frames, [MAX_FRAME, 128 * 1024 - 300]);
});

test('MJPEG allocates and copies linearly for a large frame split into 4 KiB chunks', () => {
  const size = 2 * 1024 * 1024;
  const frames = [];
  const h = harness(bytes => frames.push(bytes.length));
  const input = packet(size);
  for (let offset = 0; offset < input.length; offset += 4096) h.parser.push(input.subarray(offset, offset + 4096));
  assert.deepEqual(frames, [size]);
  assert.ok(h.allocated() <= size + 8192, `allocated ${h.allocated()} for ${size} image bytes`);
  assert.ok(h.copied() <= size, `copied ${h.copied()} for ${size} image bytes`);
});

test('MJPEG rejects malformed or oversized frame headers before allocating a body', () => {
  for (const length of ['0', '3', '8388609', '9007199254740992', 'nope']) {
    const h = harness(() => assert.fail('must not emit'));
    assert.throws(() => h.parser.push(Buffer.from(`--ponte-frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${length}\r\n\r\n`)), /Tamanho/);
    assert.ok(h.allocated() <= 8192);
  }
  assert.throws(() => harness().parser.push(Buffer.from('x'.repeat(8193))), /Cabeçalho/);
  assert.throws(() => harness().parser.push(Buffer.from('--wrong\r\nContent-Type: image/jpeg\r\nContent-Length: 32\r\n\r\n')), /Formato/);
  assert.throws(() => harness().parser.push(Buffer.from('--ponte-frame\r\nContent-Type: text/html\r\nContent-Length: 32\r\n\r\n')), /Formato/);
});

test('MJPEG rejects a body without JPEG markers', () => {
  const input = packet(32);
  input[input.length - 3] = 0;
  assert.throws(() => harness().parser.push(input), /JPEG/);
});

function mappingContext() {
  const context = vm.createContext({ Uint8Array, TextDecoder, Date, t: key => key, Number, Math, URL, encodeURIComponent });
  vm.runInContext(`${parserSource}
    globalThis.mapTouchToMonitorPixel = mapTouchToMonitorPixel;
    globalThis.visibleMonitorRegion = visibleMonitorRegion;
    globalThis.isFullMonitorRegion = isFullMonitorRegion;
    globalThis.liveStreamPath = liveStreamPath;
    globalThis.classifyScreenGesture = classifyScreenGesture;
    globalThis.workspaceDropTargetIds = workspaceDropTargetIds;
    globalThis.scaleMonitorRegion = scaleMonitorRegion;
    globalThis.regionsClose = regionsClose;
    globalThis.nativePreviewRegion = nativePreviewRegion;
    globalThis.screenControlInsets = screenControlInsets;
    globalThis.fitScreenBase = fitScreenBase;
    globalThis.screenPanBounds = screenPanBounds;
    globalThis.clampPan = clampPan;
    globalThis.screenFrame = screenFrame;
    globalThis.screenStatusPlacement = screenStatusPlacement;
  `, context);
  return context;
}

test('touch mapping converts zoom and pan into monitor pixels', () => {
  const m = mappingContext();
  const plain = value => value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
  assert.deepEqual(plain(m.mapTouchToMonitorPixel(480, 270, { imageWidth: 960, imageHeight: 540, monitorWidth: 1920, monitorHeight: 1080 })), { x: 960, y: 540 });
  assert.deepEqual(plain(m.mapTouchToMonitorPixel(0, 0, { imageWidth: 960, imageHeight: 540, monitorWidth: 1920, monitorHeight: 1080 })), { x: 0, y: 0 });
  assert.deepEqual(plain(m.mapTouchToMonitorPixel(200, 150, {
    imageWidth: 400, imageHeight: 300, monitorWidth: 1920, monitorHeight: 1080, region: { x: 100, y: 100, w: 800, h: 600 },
  })), { x: 500, y: 400 });
  assert.equal(m.mapTouchToMonitorPixel(-1, 0, { imageWidth: 400, imageHeight: 300, monitorWidth: 1920, monitorHeight: 1080 }), null);
  assert.deepEqual(plain(m.visibleMonitorRegion({
    previewWidth: 960, previewHeight: 540, scrollLeft: 0, scrollTop: 0, imageWidth: 1920, imageHeight: 1080, monitorWidth: 1920, monitorHeight: 1080,
  })), { x: 0, y: 0, w: 960, h: 540 });
  assert.deepEqual(plain(m.visibleMonitorRegion({
    previewWidth: 400, previewHeight: 300, scrollLeft: 200, scrollTop: 150, imageWidth: 800, imageHeight: 600,
    monitorWidth: 1920, monitorHeight: 1080, region: { x: 100, y: 100, w: 800, h: 600 },
  })), { x: 300, y: 250, w: 400, h: 300 });
  assert.equal(m.isFullMonitorRegion({ x: 0, y: 0, w: 1920, h: 1080 }, 1920, 1080), true);
  assert.equal(m.isFullMonitorRegion({ x: 100, y: 80, w: 640, h: 360 }, 1920, 1080), false);
  assert.equal(m.liveStreamPath({ monitor: 'DP-1', fps: 10, scale: 0.5 }), '/stream?monitor=DP-1&fps=10&scale=0.5');
  assert.equal(m.liveStreamPath({ monitor: 'DP-1', fps: 6, scale: 0.65, region: { x: 10, y: 20, w: 30, h: 40 } }), '/stream?monitor=DP-1&fps=6&scale=0.65&x=10&y=20&w=30&h=40');
  assert.equal(m.classifyScreenGesture({ pointerCount: 1, moved: false, durationMs: 20 }), 'tap');
  assert.equal(m.classifyScreenGesture({ pointerCount: 1, moved: false, durationMs: 500 }), 'longpress');
  assert.equal(m.classifyScreenGesture({ pointerCount: 1, moved: true, durationMs: 20 }), 'pan');
  assert.equal(m.classifyScreenGesture({ pointerCount: 2, moved: false, durationMs: 20 }), 'pinch');
  assert.deepEqual(plain(m.workspaceDropTargetIds([{ id: 8 }, { id: 3 }, { id: -1 }, { id: 101 }], 7)), [3, 7, 8]);
  assert.equal(m.scaleMonitorRegion({ x: 100, y: 100, w: 800, h: 600 }, 4, null, 1920, 1080), null);
  assert.equal(m.regionsClose({ x: 10, y: 10, w: 100, h: 100 }, { x: 12, y: 11, w: 101, h: 99 }), true);
  const oneToOne = plain(m.nativePreviewRegion(390, 220, 1920, 1080, { x: 960, y: 540 }));
  assert.deepEqual(oneToOne, { x: 765, y: 430, w: 390, h: 220 });
  assert.equal(m.isFullMonitorRegion(oneToOne, 1920, 1080), false);
  assert.ok(Math.abs(oneToOne.w / oneToOne.h - 390 / 220) < 0.02);
  assert.equal(m.nativePreviewRegion(1920, 1080, 1920, 1080, { x: 960, y: 540 }), null);
  const fitted = plain(m.nativePreviewRegion(2000, 2000, 1920, 1080, { x: 960, y: 540 }));
  assert.deepEqual(fitted, { x: 420, y: 0, w: 1080, h: 1080 });
  const pinched = plain(m.scaleMonitorRegion(null, 0.5, { x: 960, y: 540 }, 1920, 1080));
  assert.deepEqual(pinched, { x: 480, y: 270, w: 960, h: 540 });
});

// Poco F7 em retrato (394x769 css de preview), monitor ultrawide 3440x1440.
const portraitPreview = { left: 0, top: 0, width: 394, height: 769 };
const portraitRow = { left: 70, top: 700, width: 320, height: 62 }; // linha de botões na faixa de baixo
const workspaceStrip = { left: 196, top: 8, width: 190, height: 44 };
const landscapePreview = { left: 0, top: 0, width: 853, height: 394 };
const landscapeRail = { left: 793, top: 40, width: 52, height: 340 }; // trilho vertical à direita

test('free area: each control takes its own edge off the preview, with a cap', () => {
  const m = mappingContext();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(m.screenControlInsets(portraitPreview, [portraitRow, workspaceStrip])), { top: 58, right: 0, bottom: 75, left: 0 });
  assert.deepEqual(plain(m.screenControlInsets(landscapePreview, [landscapeRail])), { top: 0, right: 66, bottom: 0, left: 0 });
  // Hidden or off-preview controls cost nothing.
  assert.deepEqual(plain(m.screenControlInsets(portraitPreview, [{ left: 0, top: 0, width: 0, height: 0 }, { left: 500, top: 0, width: 40, height: 40 }])), { top: 0, right: 0, bottom: 0, left: 0 });
  // A control as tall as the preview never shrinks the monitor below 55%.
  const huge = plain(m.screenControlInsets(landscapePreview, [{ left: 300, top: 0, width: 553, height: 394 }]));
  assert.ok(huge.right <= 853 * 0.45 + 1);
});

// Revisão 1105: the parent's capture 08-390-teclado-aberto (390x460, phone
// keyboard open, typing bar open, reconnecting). Boxes as the lab measured
// them: the workspace strip covered the right end of RECONNECTING, and the
// rail row (scroll, keyboard, mic) sat on "Connection interrupted. Retrying".
const keyboardOpen390 = {
  area: { left: 0, top: 0, width: 390, height: 185 },
  hud: { left: 10, top: 10, width: 236, height: 34 },
  note: { left: 12, top: 136, width: 366, height: 37 },
  strip: { left: 208, top: 8, width: 174, height: 38 },
  rail: [{ left: 176, top: 124, width: 90, height: 46 }, { left: 274, top: 125, width: 44, height: 44 }, { left: 266, top: 72, width: 44, height: 44 }, { left: 326, top: 121, width: 52, height: 52 }],
};
// Text wraps: one line per 190px of width, 18px a line plus padding.
const wrapHeight = (chars, pad) => width => pad + 18 * Math.ceil(chars * 6.2 / Math.max(1, width - 2 * pad));
const touches = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
function placedBoxes(m, scene) {
  const blockers = [scene.strip, ...scene.rail].filter(Boolean);
  const measureHud = wrapHeight(34, 8), measureNote = wrapHeight(40, 10);
  // Compact HUD (one row, no "No new frames"): 163x34, as the lab measured.
  const measureHudCompact = max => (163 <= max ? { width: 163, height: 34 } : null);
  const place = JSON.parse(JSON.stringify(m.screenStatusPlacement({ area: scene.area, hud: scene.hud, note: scene.note, blockers, measureHud, measureNote, measureHudCompact })));
  const hud = scene.hud && (place.hud ? (place.hud.compact ? { left: scene.hud.left, top: place.hud.top, width: 163, height: 34 } : { left: scene.hud.left, top: place.hud.top, width: place.hud.width || scene.hud.width, height: place.hud.width ? measureHud(place.hud.width) : scene.hud.height }) : scene.hud);
  const note = scene.note && (place.note ? (() => { const width = place.note.width || scene.note.width, height = place.note.width ? measureNote(width) : scene.note.height; return { left: scene.note.left, top: place.note.bottom - height, width, height }; })() : scene.note);
  return { place, hud, note, blockers };
}

test('reconnecting with the phone keyboard open: no control sits on RECONNECTING or on the retry note', () => {
  const m = mappingContext();
  const before = keyboardOpen390;
  // The defect as the parent saw it.
  assert.ok(touches(before.hud, before.strip));
  assert.ok(before.rail.some(button => touches(before.note, button)));
  const { place, hud, note, blockers } = placedBoxes(m, before);
  for (const control of blockers) {
    assert.ok(!touches(hud, control), `HUD under ${JSON.stringify(control)}`);
    assert.ok(!touches(note, control), `note under ${JSON.stringify(control)}`);
  }
  assert.ok(!touches(hud, note));
  // Both stay in view, on the monitor above the typing bar, and keep their
  // place: the HUD still starts at the top, the note still ends at the bottom.
  for (const box of [hud, note]) assert.ok(box.top >= 0 && box.top + box.height <= before.area.height && box.left + box.width <= before.area.width);
  assert.equal(hud.top, before.hud.top);
  assert.equal(note.top + note.height, before.note.top + before.note.height);
  // Narrowed, not hidden: the full text wraps in what is left.
  assert.ok(place.hud.width >= 120 && place.note.width >= 120);
  assert.ok(!place.hud.compact);
});

// Revisão 1105, second lab round: 360x430 with the keyboard and the bar open
// (08-360-teclado-aberto). The ⌘ button sits left on the note's row, so the
// note cannot narrow beside the rail, and raising it alone hits the two-row
// HUD. The HUD goes compact (one row) and the note fits under it.
test('360 with the phone keyboard open: the note clears the rail via a compact HUD, nothing hidden', () => {
  const m = mappingContext();
  const scene = {
    area: { left: 0, top: 0, width: 360, height: 155 },
    hud: { left: 10, top: 10, width: 239, height: 34 },
    note: { left: 12, top: 106, width: 336, height: 37 },
    strip: { left: 178, top: 8, width: 174, height: 38 },
    rail: [{ left: 146, top: 94, width: 90, height: 46 }, { left: 244, top: 95, width: 44, height: 44 }, { left: 94, top: 103, width: 44, height: 44 }, { left: 296, top: 91, width: 52, height: 52 }],
  };
  assert.ok(scene.rail.some(button => touches(scene.note, button)));
  const { place, hud, note, blockers } = placedBoxes(m, scene);
  assert.equal(place.hud.compact, true);
  for (const control of blockers) assert.ok(!touches(hud, control) && !touches(note, control), JSON.stringify({ hud, note, control }));
  assert.ok(!touches(hud, note));
  for (const box of [hud, note]) assert.ok(box.top >= 0 && box.top + box.height <= scene.area.height);
  // The note keeps its full width and one line: raised, not cut.
  assert.equal(place.note.width, null);
  assert.equal(note.height, scene.note.height);
  // 390 tall again: plenty of room, so the HUD is not compact there.
  const tall = { ...scene, area: { left: 0, top: 0, width: 360, height: 505 }, note: { left: 12, top: 456, width: 336, height: 37 },
    rail: scene.rail.map(box => ({ ...box, top: box.top + 350 })) };
  assert.ok(!placedBoxes(m, tall).place.hud?.compact);
});

test('neighbours of the reconnect case: 360 and 390 portrait, landscape, a moved button, and a healthy connection', () => {
  const m = mappingContext();
  // 390x844 and 360x780 with the bar open and the keyboard down: the same
  // collision lower on the screen (08-390, 08-360 of integração 1005).
  const tall390 = { area: { left: 0, top: 0, width: 390, height: 569 }, hud: { left: 10, top: 10, width: 236, height: 34 }, note: { left: 12, top: 520, width: 366, height: 37 }, strip: { left: 208, top: 8, width: 174, height: 38 },
    rail: [{ left: 176, top: 508, width: 90, height: 46 }, { left: 274, top: 509, width: 44, height: 44 }, { left: 266, top: 441, width: 44, height: 44 }, { left: 326, top: 505, width: 52, height: 52 }] };
  const tall360 = { area: { left: 0, top: 0, width: 360, height: 505 }, hud: { left: 10, top: 10, width: 236, height: 34 }, note: { left: 12, top: 456, width: 336, height: 37 }, strip: { left: 178, top: 8, width: 174, height: 38 },
    rail: [{ left: 146, top: 444, width: 90, height: 46 }, { left: 244, top: 445, width: 44, height: 44 }, { left: 243, top: 392, width: 44, height: 44 }, { left: 296, top: 441, width: 52, height: 52 }] };
  for (const scene of [tall390, tall360]) {
    const { hud, note, blockers } = placedBoxes(m, scene);
    for (const control of blockers) assert.ok(!touches(hud, control) && !touches(note, control), JSON.stringify({ hud, note, control }));
  }
  // 844x390 landscape, bar open: the strip is far right and the note is not
  // shown (hidden on a low landscape screen), so nothing moves.
  const landscape = { area: { left: 0, top: 0, width: 844, height: 115 }, hud: { left: 10, top: 10, width: 238, height: 34 }, note: null, strip: { left: 662, top: 8, width: 174, height: 38 },
    rail: [{ left: 598, top: 59, width: 82, height: 42 }, { left: 688, top: 60, width: 40, height: 40 }, { left: 736, top: 58, width: 44, height: 44 }, { left: 788, top: 57, width: 46, height: 46 }] };
  assert.deepEqual(placedBoxes(m, landscape).place, { hud: null, note: null });
  // A button the owner moved onto the left of the note: no room beside it,
  // so the note is raised above it, still whole and still on the monitor.
  const moved = { ...tall390, rail: [...tall390.rail, { left: 20, top: 515, width: 44, height: 44 }] };
  const raised = placedBoxes(m, moved);
  assert.equal(raised.place.note.width, null);
  for (const control of raised.blockers) assert.ok(!touches(raised.note, control));
  assert.ok(raised.note.top >= 0);
  // A healthy live connection hides both labels: nothing to place, and a
  // clear layout (wide screen, controls elsewhere) is left exactly as it is.
  assert.deepEqual(placedBoxes(m, { ...tall390, hud: null, note: null }).place, { hud: null, note: null });
  const wide = { area: { left: 0, top: 0, width: 1100, height: 600 }, hud: { left: 10, top: 10, width: 236, height: 34 }, note: { left: 12, top: 550, width: 500, height: 37 }, strip: { left: 900, top: 8, width: 174, height: 38 }, rail: [{ left: 1000, top: 400, width: 52, height: 180 }] };
  assert.deepEqual(placedBoxes(m, wide).place, { hud: null, note: null });
});

test('1x frame: an ultrawide in portrait fits clear of the controls without shrinking', () => {
  const m = mappingContext();
  const plain = value => JSON.parse(JSON.stringify(value));
  const frame = plain(m.screenFrame(portraitPreview, { w: 3440, h: 1440 }, [portraitRow, workspaceStrip]));
  // The letterbox already has room: the image keeps the full width.
  assert.equal(Math.round(frame.w), 394);
  assert.deepEqual(frame.pan, { top: 58, right: 0, bottom: 75, left: 0 });
  const bounds = m.screenPanBounds(portraitPreview, frame.fit, frame.w, frame.h);
  const top = (bounds.y.min + bounds.y.max) / 2;
  assert.ok(top + frame.h <= portraitRow.top, 'image ends above the button row');
  assert.ok(top >= workspaceStrip.top + workspaceStrip.height, 'image starts below the workspace strip');
  // In landscape the rail collides, so the image shrinks to the free width.
  const wide = plain(m.screenFrame(landscapePreview, { w: 3440, h: 1440 }, [landscapeRail]));
  assert.ok(wide.w <= 853 - 66 + 0.5);
  const xb = m.screenPanBounds(landscapePreview, wide.fit, wide.w, wide.h).x;
  assert.ok((xb.min + xb.max) / 2 + wide.w <= landscapeRail.left, 'image ends left of the rail');
});

// The case on a phone lying down (844x390 viewport, a 1920x1080 monitor with
// workspaces 1 and 2): the button rail hugs the right edge and used to sit on
// top of workspace 2. Boxes are the ones measured in the lab.
test('landscape phone: the workspace strip stands beside the button rail and the image keeps its height', async () => {
  const m = mappingContext();
  const plain = value => JSON.parse(JSON.stringify(value));
  const preview = { left: 0, top: 56, width: 844, height: 334 };
  const rail = { left: 790, top: 44, width: 44, height: 338 };
  const stripColumn = { left: 728, top: 64, width: 52, height: 100 };
  const overlaps = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
  const workspaceTwo = { left: stripColumn.left + 4, top: stripColumn.top + 52, width: 44, height: 44 };
  assert.equal(overlaps(workspaceTwo, rail), false, 'workspace 2 is clear of the rail');
  assert.ok(stripColumn.left + stripColumn.width <= rail.left, 'the strip ends left of the rail');
  const frame = plain(m.screenFrame(preview, { w: 1920, h: 1080 }, [rail, stripColumn]));
  assert.deepEqual([Math.round(frame.w), Math.round(frame.h)], [594, 334], 'the image still fills the preview height');
  const bounds = m.screenPanBounds(preview, frame.fit, frame.w, frame.h);
  assert.ok((bounds.x.min + bounds.x.max) / 2 + frame.w <= stripColumn.left, 'the image ends left of the strip');
  // The same strip laid as a row beside the rail is a wide bar on the top
  // edge: the image gives up that band and comes out smaller (476x268 here).
  const stripRow = { left: 680, top: 64, width: 100, height: 52 };
  const shrunk = plain(m.screenFrame(preview, { w: 1920, h: 1080 }, [rail, stripRow]));
  assert.ok(shrunk.h < frame.h - 40, `a row strip costs image height (${Math.round(shrunk.w)}x${Math.round(shrunk.h)})`);
  // The stylesheet is what puts the strip there, only on a short landscape
  // screen and only while the typing bar is closed.
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const start = css.lastIndexOf('@media(orientation:landscape) and (max-height:600px){');
  const block = css.slice(start, css.indexOf('\n}\n', start));
  assert.match(block, /\.screen-fabs\{position:fixed;right:10px;/);
  assert.match(block, /\.screen-fab,\.screen-mic,\.screen-fabs \.shortcut-super\{width:44px;height:44px;/);
  assert.match(block, /body:not\(\[data-screen-composer=true\]\) \.screen-workspaces\{right:64px;flex-direction:column;/);
  assert.match(css, /\.screen-workspace\{min-width:44px;height:44px;/);
  // With the typing bar open the rail becomes a row; it must sit above the bar
  // and below the strip, so the bar goes down to the edge the hidden nav frees.
  assert.match(block, /body\[data-current-page=tela\]\[data-screen-composer=true\]:not\(\[data-keyboard-open=true\]\) \.screen-composer\{bottom:env\(safe-area-inset-bottom\)\}/);
  const stripTop = { left: 736, top: 64, width: 100, height: 52 };
  const railRow = { left: 596, top: 165, width: 238, height: 44 };
  assert.equal(overlaps(stripTop, railRow), false, 'with the typing bar open the row sits under the strip');
});

// The same phone inside the Android shell: the WebView leaves 331 CSS px of
// height on the POCO X8 (measured on the device) and 304 on a shorter one.
// Seven 44px targets, five 6px gaps and the 8px bottom margin need 346px, so
// "Scroll up" came out 30px tall. Below 360px the rail drops the monitor
// button, which repeats the Monitor selector of the top bar.
test('landscape phone with 331px or 304px of usable height: the button rail fits with 44px targets', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const start = css.lastIndexOf('@media(orientation:landscape) and (max-height:600px){');
  const block = css.slice(start, css.indexOf('\n}\n', start));
  const size = Number(/\.screen-fab,\.screen-mic,\.screen-fabs \.shortcut-super\{width:44px;height:(\d+)px;min-height:44px/.exec(block)[1]);
  const [bottom, gap] = /\.screen-fabs\{position:fixed;right:10px;bottom:(\d+)px;z-index:45;display:flex;flex-direction:column;align-items:center;gap:(\d+)px/.exec(block).slice(1).map(Number);
  // The rail as the page builds it: the scroll pair shares one pill, then the
  // monitor, rotate and keyboard buttons, the shortcuts host and the mic.
  const line = html.split('\n').find(text => text.includes('class="screen-fabs"'));
  const count = text => line.split(text).length - 1;
  assert.equal(count('class="screen-fab"'), 5, 'scroll up, scroll down, monitor, rotate, keyboard');
  assert.equal(count('id="screen-scroll"') + count('id="shortcut-host"') + count('id="screen-dictate"') + count('id="screen-switch-monitor"'), 4);
  const targets = count('class="screen-fab"') + 2, groups = targets - 1;
  const rail = dropped => (targets - dropped) * size + (groups - dropped - 1) * gap + bottom;
  assert.equal(size, 44);
  assert.equal(rail(0), 346, 'the full rail, as measured on the phone');
  assert.ok(rail(0) > 331, 'the full rail does not fit the 331px the Android shell leaves');
  assert.ok(rail(0) <= 360, 'from 360px up the full rail fits');
  assert.equal(rail(1), 296);
  assert.ok(rail(1) <= 304, 'without the monitor button it fits 304px, and so 331px');
  // The stylesheet drops only that button, only under 360px, after showing it.
  const shown = block.indexOf('#screen-switch-monitor{display:grid}');
  const short = block.indexOf('@media(max-height:359px){');
  const shortBlock = block.slice(short, block.indexOf('\n  }', short));
  assert.ok(shown > 0 && short > shown, 'the short-height rule comes after the rule that shows the button');
  assert.match(shortBlock, /#screen-switch-monitor\{display:none\}/);
  assert.equal(block.split('@media(max-height:359px)').length - 1, 1);
  assert.doesNotMatch(shortBlock.slice(shortBlock.indexOf('{') + 1), /(^|[;{])(min-|max-)?(width|height):\d/, 'no target shrinks under 360px');
  // Switching monitors stays possible: the selector of the top bar is kept.
  assert.match(block, /\.screen-monitor-field\{display:flex;order:-1\}/);
  assert.equal(html.split('id="screen-monitor-select"').length - 1, 1);
  // Typing bar open, keyboard closed: the bar is 173px tall, so 158px (331)
  // or 131px (304) stay above it. The button row (five 44px targets) sat at
  // y106 or y79, on top of a workspace strip that ends at y116. Boxes are the
  // ones measured in the lab at 806x331 and 806x304.
  const overlaps = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
  const rowWidth = 5 * size + 3 * gap, rowLeft = 806 - 10 - rowWidth;
  assert.equal(rowWidth, 238);
  for (const top of [106, 79]) {
    const row = { left: rowLeft, top, width: rowWidth, height: size };
    assert.equal(overlaps({ left: 698, top: 64, width: 100, height: 52 }, row), true, `at the right edge the strip is under the row (row at y${top})`);
  }
  const [, right, room] = /body\[data-screen-composer=true\] \.screen-workspaces\{right:(\d+)px;max-width:calc\(100% - (\d+)px\)\}/.exec(shortBlock).map(Number);
  assert.ok(806 - right <= rowLeft - 8, 'the strip ends at least 8px left of the button row');
  assert.equal(room, right + 8, 'a long strip stops 8px from the left edge instead of running off it');
});

// Lying down with the phone keyboard open the WebView keeps about 88px (POCO
// X8). The stacked typing bar needs 126px, so its text field went off the top
// with 12px showing. Under 160px the field and the two buttons share one row.
test('landscape phone with the keyboard open: the typing bar fits the 88px left and keeps its field in view', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const start = css.lastIndexOf('@media(orientation:landscape) and (max-height:600px){');
  const block = css.slice(start, css.indexOf('\n}\n', start));
  const at = block.indexOf('@media(max-height:159px){');
  const tiny = block.slice(at, block.indexOf('\n  }', at));
  const open = 'body\\[data-screen-composer=true\\]\\[data-keyboard-open=true\\] ';
  assert.match(tiny, new RegExp(`${open}\\.screen-composer\\{display:grid;grid-template-columns:minmax\\(0,1fr\\) auto;`));
  assert.match(tiny, new RegExp(`${open}\\.screen-composer>\\.screen-composer-row\\{grid-column:1\\}`));
  assert.match(tiny, new RegExp(`${open}\\.screen-composer>\\.screen-composer-actions\\{grid-column:2;padding-top:0\\}`));
  assert.match(tiny, new RegExp(`${open}\\.screen-composer-row textarea\\{max-height:44px\\}`));
  // Heights from the base rules: 6px padding top and bottom, a 44px field and
  // 44px buttons, 6px above the buttons, a 16px hint with 4px above it.
  assert.match(css, /\.screen-composer\{position:fixed;left:0;right:0;bottom:0;z-index:60;[^}]*padding:6px 8px calc\(6px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(css, /\.screen-composer-row textarea\{[^}]*min-height:44px;max-height:96px/);
  assert.match(css, /\.screen-composer-action\{flex:1;min-height:44px;/);
  const stacked = 6 + 44 + 6 + 44 + 4 + 16 + 6, oneRow = 6 + 44 + 4 + 16 + 6;
  assert.equal(stacked, 126);
  assert.ok(stacked > 88, 'stacked, the bar is taller than what the keyboard leaves');
  assert.equal(oneRow, 76);
  assert.ok(oneRow <= 88, 'on one row it fits');
  assert.ok(stacked <= 160, 'from 160px up the stacked bar fits, so the rule stops there');
  // The key row is already gone at this height, so nothing else adds to it.
  assert.match(css, /@media\(max-height:300px\)\{\.screen-key-row\{display:none\}\}/);
});

// Lying down the rail shows icons only. On the phone the accessibility tree
// gave Rotate, Type text and Atalhos no name at all: their labels were removed
// with display:none. They are now clipped out of sight instead, which keeps
// the text in the tree, and every icon button also carries an aria-label.
test('landscape phone: the icon-only rail keeps an accessible name on every button', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const shortcuts = await readFile(new URL('../public/mobile-shortcuts.js', import.meta.url), 'utf8');
  const start = css.lastIndexOf('@media(orientation:landscape) and (max-height:600px){');
  const block = css.slice(start, css.indexOf('\n}\n', start));
  const rule = /\.screen-fabs \.screen-fab span,\.screen-fabs \.shortcut-super span:not\(\.shortcut-glyph\)\{([^}]*)\}/.exec(block);
  assert.ok(rule, 'the rail hides the labels of rotate, keyboard and shortcuts with one rule');
  assert.doesNotMatch(rule[1], /display:none|visibility:hidden/, 'the label is not removed from the accessibility tree');
  assert.match(rule[1], /position:absolute;width:1px;height:1px;/);
  assert.match(rule[1], /clip:rect\(0,0,0,0\)/);
  // No other rule of the short landscape block removes those labels again.
  const removed = [...block.matchAll(/([^{}]*)\{[^}]*display:none[^}]*\}/g)].map(match => match[1]).filter(selector => /screen-fab span|shortcut-super span/.test(selector));
  assert.deepEqual(removed, []);
  // The text the tree reads comes from the existing translation keys.
  const line = html.split('\n').find(text => text.includes('class="screen-fabs"'));
  for (const [id, label, text] of [['screen-rotate', 'Forçar paisagem', 'Girar'], ['screen-keyboard', 'Digitar no PC', 'Digitar']]) {
    const button = new RegExp(`<button id="${id}"[^>]*data-i18n-aria-label="${label}"[^>]*>.*?<span data-i18n="${text}">`).exec(line);
    assert.ok(button, `${id} has an aria-label and a translated label`);
  }
  assert.match(shortcuts, /data-shortcut-super aria-label="Atalhos" aria-expanded=/);
});

test('zoomed pan overscrolls by the control insets so no PC pixel is stuck under a button', () => {
  const m = mappingContext();
  const insets = { top: 58, right: 0, bottom: 75, left: 0 };
  // 8x of a 394-wide base, the case Lucas hit: the bottom-right corner.
  const sw = 394 * 8, sh = 165 * 8;
  const bounds = m.screenPanBounds(portraitPreview, insets, sw, sh);
  assert.equal(bounds.x.min, 394 - sw);
  assert.equal(bounds.x.max, 0);
  assert.equal(bounds.y.min, 769 - 75 - sh, 'bottom edge stops at the top of the button row');
  assert.equal(bounds.y.max, 58, 'top edge stops under the workspace strip');
  // Panned all the way, the last PC row sits right above the buttons.
  const panY = m.clampPan(-99999, bounds.y);
  assert.equal(panY + sh, portraitRow.top - 6);
  // Landscape rail: the right edge comes out from under it.
  const lx = m.screenPanBounds(landscapePreview, { top: 0, right: 66, bottom: 0, left: 0 }, 787 * 5, 330 * 5).x;
  assert.equal(m.clampPan(-99999, lx) + 787 * 5, 853 - 66);
  // Smaller than the free area: it may move inside it, never under a control.
  const small = m.screenPanBounds(portraitPreview, insets, 394, 165);
  assert.equal(small.y.min, 58);
  assert.equal(small.y.max, 769 - 75 - 165);
});

test('screen messages last as long as it takes to read them', () => {
  const m = mappingContext();
  vm.runInContext(source.slice(source.indexOf('function screenMessageMs'), source.indexOf('function toast(')) + ';globalThis.screenMessageMs = screenMessageMs;', m);
  assert.equal(m.screenMessageMs('Pronto'), 2500 + 55 * 6);
  assert.equal(m.screenMessageMs('x'.repeat(400)), 9000);
  assert.equal(m.screenMessageMs('Pronto', true), Math.round((2500 + 55 * 6) * 1.5));
  assert.equal(m.screenMessageMs('x'.repeat(400), true), 13500);
});

test('the "you said" bubble and toasts leave on their own and on the first touch', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela')");
  const bubble = h.el('#screen-dictate-status');
  // Progress stays until it changes.
  h.run("dictationStatus($('#screen-dictate-status'), 'Transcrevendo…')");
  assert.equal(bubble.hidden, false);
  assert.equal(h.run('dictationTimers.size'), 0);
  // What was heard leaves after the reading time.
  h.run("dictationStatus($('#screen-dictate-status'), 'Você disse: abre o terminal', false, true)");
  assert.equal(bubble.hidden, false);
  await h.runTimer(h.run("dictationTimers.get($('#screen-dictate-status'))"));
  assert.equal(bubble.hidden, true);
  // A touch on the stream dismisses what is only there to be read.
  h.run("dictationStatus($('#screen-dictate-status'), 'Você disse: oi', false, true); toast('Copiado')");
  assert.equal(bubble.hidden, false);
  assert.equal(h.el('#toast').hidden, false);
  h.run('dismissScreenMessages()');
  assert.equal(bubble.hidden, true);
  assert.equal(h.el('#toast').hidden, true);
  assert.equal(h.run('dictationTimers.size'), 0);
  // The toast timer itself hides it too.
  h.run("toast('Copiado')");
  await h.runTimer(h.run('toastTimer'));
  assert.equal(h.el('#toast').hidden, true);
  // A real finger on the stream does the dismissing.
  h.run("connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#monitor-select').value='HDMI-A-1'");
  h.run("dictationStatus($('#screen-dictate-status'), 'Você disse: oi', false, true); toast('Copiado')");
  const preview = h.el('#screen-preview');
  preview.dispatchEvent({ type: 'pointerdown', pointerId: 9, clientX: 100, clientY: 100, button: 0, target: preview, preventDefault(){}, closest: () => null });
  assert.equal(bubble.hidden, true);
  assert.equal(h.el('#toast').hidden, true);
  preview.dispatchEvent({ type: 'pointerup', pointerId: 9, clientX: 100, clientY: 100, button: 0, target: preview, preventDefault(){}, closest: () => null });
  await flushTicks();
});

test('Android permission dialog keeps the pending microphone request, while background closes it', () => {
  const handlerSource = mediaSource.slice(mediaSource.indexOf("window.addEventListener('ponte-native-pause', event =>"), mediaSource.indexOf("window.addEventListener('hashchange'"));
  let listener;
  const calls = [];
  const context = vm.createContext({
    window: {addEventListener: (_event, callback) => { listener = callback; }},
    nativePaused: false, terminalTimer: null, terminalGeneration: 0, clearTimeout() {},
    leaveScreen: () => calls.push('screen'), stopDrag: () => calls.push('drag'),
    cancelPendingRecording: () => calls.push('pending'), stopRecording: () => calls.push('recording'), closeMicrophone: () => calls.push('microphone'), abortDictation: () => calls.push('dictation'),
  });
  vm.runInContext(handlerSource, context);
  listener({detail: {awaitingMicrophonePermission: true}});
  assert.deepEqual(calls, ['screen', 'drag']);
  calls.length = 0;
  listener({});
  assert.deepEqual(calls, ['screen', 'drag', 'pending', 'recording', 'microphone', 'dictation']);
});

const powerFixture = {
  hostname: 'test-desktop',
  uptime: 3600,
  windows: [],
  activeWindow: null,
  workspaces: [{ id: 1, name: '1', windows: 0 }],
  monitors: [
    { name: 'HDMI-A-1', width: 1920, height: 1080, focused: true, dpmsStatus: true, description: 'Samsung 1080p' },
    { name: 'DP-1', width: 2560, height: 1440, focused: false, dpmsStatus: false, description: 'ASUS 1440p' },
  ],
  volume: { value: 0.5, muted: false },
  capabilities: { keyboard: true, mouse: true, screenshot: true, live: true, audio: true },
  warnings: [],
  wakeOnLan: {
    mac: 'd8:43:ae:8b:e8:a8',
    interface: 'enp12s0',
    instructions: 'Enable Wake-on-LAN in BIOS',
  },
};

function powerUiHarness({ stored = { 'ponte-pair-token': 'synthetic-token' }, state = powerFixture, actionResult = () => ({ ok: true }), textInput = {}, userAgent = 'Test browser' } = {}) {
  const document = makeDocument(htmlSource);
  const window = makeWindow();
  const saved = new Map(Object.entries(stored));
  const calls = [];
  let timer = 0;
  const timers = new Map();
  const context = vm.createContext({
    document,
    window,
    localStorage: {
      getItem: key => saved.get(key) || null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
    navigator: { language: 'en', languages: ['en'], userAgent },
    location: { hash: '#inicio', pathname: '/', search: '' },
    history: { replaceState() {} },
    CustomEvent: class {
      constructor(type, { detail } = {}) {
        this.type = type;
        this.detail = detail;
      }
    },
    Intl,
    Date,
    Error,
    TypeError,
    TextDecoder,
    Uint8Array,
    AbortController,
    URL,
    Blob,
    performance,
    setTimeout: (callback, delay = 0) => { const id = ++timer; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval: () => ++timer,
    clearInterval() {},
    fetch: async (path, options = {}) => {
      calls.push({ path, options, body: options.body ? JSON.parse(options.body) : undefined });
      if (path === '/api/state') return { ok: true, json: async () => state };
      if (path === '/api/action') return { ok: true, json: async () => actionResult(options.body ? JSON.parse(options.body) : {}) };
      if (path === '/api/textinput') return { ok: true, json: async () => typeof textInput === 'function' ? textInput() : textInput };
      return { ok: true, json: async () => ({}) };
    },
  });
  vm.runInContext(i18nSource, context);
  runAppWithModules(context, source);
  return {
    context,
    window,
    document,
    calls,
    i18n: window.PonteI18n,
    el: sel => document.querySelector(sel),
    all: sel => document.querySelectorAll(sel),
    run: src => vm.runInContext(src, context),
    runTimer: async id => {
      const entry = timers.get(id);
      assert.ok(entry, `timer ${id} is scheduled`);
      timers.delete(id);
      await entry.callback();
      await flushTicks();
      return entry.delay;
    },
  };
}

const flushTicks = async (n = 15) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

test('Power section renders monitor toggles with current DPMS state, names, and superbuttons', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('inicio')");
  assert.equal(h.el('#page-inicio').hidden, false);

  const rows = h.el('#power-monitors').querySelectorAll('.power-monitor-row');
  assert.equal(rows.length, 2);

  const first = rows[0];
  assert.equal(first.querySelector('.power-monitor-name').textContent, 'HDMI-A-1');
  assert.match(first.querySelector('.power-monitor-details').textContent, /1920×1080/);
  const toggle1 = first.querySelector('[data-monitor-toggle]');
  assert.equal(toggle1.getAttribute('data-monitor-toggle'), 'HDMI-A-1');
  assert.equal(toggle1.getAttribute('data-next-state'), 'off');
  assert.equal(toggle1.getAttribute('aria-pressed'), 'true');
  assert.equal(toggle1.classList.contains('on'), true);
  assert.equal(toggle1.classList.contains('off'), false);
  assert.match(toggle1.textContent, /On/);

  const second = rows[1];
  assert.equal(second.querySelector('.power-monitor-name').textContent, 'DP-1');
  assert.match(second.querySelector('.power-monitor-details').textContent, /2560×1440/);
  const toggle2 = second.querySelector('[data-monitor-toggle]');
  assert.equal(toggle2.getAttribute('data-monitor-toggle'), 'DP-1');
  assert.equal(toggle2.getAttribute('data-next-state'), 'on');
  assert.equal(toggle2.getAttribute('aria-pressed'), 'false');
  assert.equal(toggle2.classList.contains('off'), true);
  assert.equal(toggle2.classList.contains('on'), false);
  assert.match(toggle2.textContent, /Off/);

  assert.ok(h.el('#btn-smart-sleep'));
  assert.ok(h.el('#btn-wake'));
  assert.ok(h.el('#btn-poweroff'));
});

test('Monitor toggle button dispatches power.dpms action with expected monitor and state', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('inicio')");

  const toggle1 = h.el('[data-monitor-toggle="HDMI-A-1"]');
  h.calls.length = 0;
  toggle1.click();
  await flushTicks();

  const actionCall1 = h.calls.find(c => c.path === '/api/action');
  assert.ok(actionCall1, 'expected /api/action call');
  assert.deepEqual(actionCall1.body, { type: 'power.dpms', monitor: 'HDMI-A-1', state: 'off' });

  const toggle2 = h.el('[data-monitor-toggle="DP-1"]');
  h.calls.length = 0;
  toggle2.click();
  await flushTicks();

  const actionCall2 = h.calls.find(c => c.path === '/api/action');
  assert.ok(actionCall2, 'expected /api/action call');
  assert.deepEqual(actionCall2.body, { type: 'power.dpms', monitor: 'DP-1', state: 'on' });
});

test('Superbuttons trigger smart sleep and wake actions', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('inicio')");

  h.calls.length = 0;
  h.el('#btn-smart-sleep').click();
  await flushTicks();

  const sleepCall = h.calls.find(c => c.path === '/api/action');
  assert.ok(sleepCall, 'expected sleep call');
  assert.deepEqual(sleepCall.body, { type: 'power.sleep' });

  h.calls.length = 0;
  h.el('#btn-wake').click();
  await flushTicks();

  const wakeCall = h.calls.find(c => c.path === '/api/action');
  assert.ok(wakeCall, 'expected wake call');
  assert.deepEqual(wakeCall.body, { type: 'power.wake' });
});

test('Smart sleep names a keyboard it could not find and shows lights a partial sleep left on', async () => {
  const lightsState = { ...powerFixture, capabilities: { ...powerFixture.capabilities, lights: true }, lights: { preset: 'lava', sleeping: true, brightness: 100, incomplete: ['GPU'], presets: ['lava'] } };
  const h = powerUiHarness({ state: lightsState, actionResult: () => ({ ok: true, lights: { ok: true, devices: [{ device: 'RAM ENE', status: 'ok' }, { device: 'G515', status: 'absent' }, { device: 'MSI (fans)', status: 'ok' }] } }) });
  await flushTicks();
  h.run("navigate('inicio')");
  h.el('#btn-smart-sleep').click();
  await flushTicks(40);
  assert.equal(h.el('#toast').textContent, 'Smart sleep: monitors and lights turned off. Not found (turned off?): G515.');
  assert.equal(h.el('#toast').classList.contains('error'), false);
  h.run('renderLights && renderLights()');
  assert.match(h.el('#lights-status').textContent, /Lights are off except: GPU\./);
});

test('A pending sleep says the lights are still changing and later names the ones that did not respond', async () => {
  const lightsState = { ...powerFixture, capabilities: { ...powerFixture.capabilities, lights: true }, lights: { preset: 'lava', sleeping: false, brightness: 100, incomplete: [], presets: ['lava'], last: null } };
  const h = powerUiHarness({ state: lightsState, actionResult: () => ({ ok: true, lights: { pending: true, job: 7 } }) });
  await flushTicks();
  h.run("navigate('inicio')");
  h.el('#btn-smart-sleep').click();
  await flushTicks(40);
  assert.equal(h.el('#toast').textContent, 'The lights are still changing on the PC. The result will show here.');
  lightsState.lights = { ...lightsState.lights, sleeping: true, incomplete: ['GPU'], last: { job: 6, ok: true, devices: [] } };
  h.run('navigate("tela")');
  await h.run('pollState()'); await flushTicks(40);
  assert.equal(h.el('#toast').textContent, 'The lights are still changing on the PC. The result will show here.', 'another job does not settle this one');
  lightsState.lights = { ...lightsState.lights, last: { job: 7, action: 'power.sleep', ok: false, devices: [{ device: 'GPU', status: 'failed' }, { device: 'G515', status: 'absent' }] } };
  await h.run('pollState()'); await flushTicks(40);
  assert.equal(h.el('#toast').textContent, 'These lights did not respond: GPU.');
  assert.equal(h.el('#toast').classList.contains('error'), true);
});

test('Power off button requires double confirmation dialog before dispatching poweroff', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('inicio')");

  const dialog = h.el('#poweroff-dialog');
  assert.equal(Boolean(dialog.open), false);

  h.calls.length = 0;
  h.el('#btn-poweroff').click();
  assert.equal(dialog.open, true);
  assert.equal(h.calls.filter(c => c.path === '/api/action').length, 0);

  h.el('#poweroff-cancel').click();
  assert.equal(dialog.open, false);
  assert.equal(h.calls.filter(c => c.path === '/api/action').length, 0);

  h.el('#btn-poweroff').click();
  assert.equal(dialog.open, true);

  h.el('#poweroff-confirm').click();
  await flushTicks();
  assert.equal(dialog.open, false);

  const poweroffCall = h.calls.find(c => c.path === '/api/action');
  assert.ok(poweroffCall, 'expected poweroff action call');
  assert.deepEqual(poweroffCall.body, { type: 'power.poweroff' });
});

test('Portuguese translation updates power controls, monitor states, and dialog', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.i18n.setLanguage('pt');
  await flushTicks();
  h.run("navigate('inicio')");

  const toggle1 = h.el('[data-monitor-toggle="HDMI-A-1"]');
  assert.match(toggle1.textContent, /Ligado/);
  assert.equal(toggle1.getAttribute('aria-label'), 'Desligar monitor HDMI-A-1');

  const toggle2 = h.el('[data-monitor-toggle="DP-1"]');
  assert.match(toggle2.textContent, /Desligado/);
  assert.equal(toggle2.getAttribute('aria-label'), 'Ligar monitor DP-1');

  assert.match(h.el('#btn-smart-sleep').textContent, /Dormir inteligente/);
  assert.match(h.el('#btn-wake').textContent, /Acordar/);
  assert.match(h.el('#btn-poweroff').textContent, /Desligar computador/);
  assert.match(h.el('#poweroff-dialog').textContent, /Desligar o computador\?/);
});

test('direct touch: a tap clicks the mapped pixel, a held move starts a semantic drag, and a hold right-clicks', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  const actions = () => h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  // Tap at the image centre -> left click at the monitor centre; no move requests.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 1, 195, 109.5));
  preview.dispatchEvent(evt('pointerup', 1, 195, 109.5));
  await flushTicks();
  assert.deepEqual(actions(), [{ type: 'mouse.clickAt', monitor: 'HDMI-A-1', x: 960, y: 540, button: 'left', textBaseline: true }]);
  h.calls.length = 0;
  // A held move starts a captured drag and releases it, but never emits a click.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 2, 100, 100));
  h.run('hold.held=true');
  preview.dispatchEvent(evt('pointermove', 2, 180, 150));
  await flushTicks();
  preview.dispatchEvent(evt('pointerup', 2, 180, 150));
  await flushTicks();
  assert.deepEqual(actions().map(item => item.type), ['mouse.dragStartAt', 'mouse.drag']);
  assert.equal(actions()[1].pressed, false);
  h.calls.length = 0;
  // A held press (no move) then lift -> right click at the press point.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 3, 39, 22));
  h.run('hold.held=true');
  preview.dispatchEvent(evt('pointerup', 3, 39, 22));
  await flushTicks();
  assert.deepEqual(actions(), [{ type: 'mouse.clickAt', monitor: 'HDMI-A-1', x: 192, y: 108, button: 'right' }]);
});

test('video-only screen: touches work when no JPEG frame ever arrived', async () => {
  const h = powerUiHarness();
  await flushTicks();
  // The APK's video tunnel can open straight into the canvas, with no screenshot URL at all.
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL=null;screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;showVideoCanvas(true);$('#screen-video').width=1920;$('#screen-video').height=1080;applyScreenZoom();$('#monitor-select').value='HDMI-A-1'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  preview.dispatchEvent(evt('pointerdown', 1, 150, 110));
  preview.dispatchEvent(evt('pointerdown', 2, 240, 110));
  preview.dispatchEvent(evt('pointermove', 1, 100, 110));
  preview.dispatchEvent(evt('pointermove', 2, 290, 110));
  preview.dispatchEvent(evt('pointerup', 1, 100, 110));
  preview.dispatchEvent(evt('pointerup', 2, 290, 110));
  await flushTicks();
  assert.ok(h.run('screenScale') > 1.5, `pinch on the video canvas zooms (scale ${h.run('screenScale')})`);
});

test('direct touch tolerates finger jitter and a deliberate one-finger move drags like a mouse', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  const actions = () => h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));

  // A real fingertip rarely lifts at the exact down coordinate. This 15 px
  // wobble is still a tap and must click once, not disappear as a fake pan.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 31, 100, 100));
  preview.dispatchEvent(evt('pointermove', 31, 112, 109));
  preview.dispatchEvent(evt('pointerup', 31, 112, 109));
  await flushTicks();
  assert.deepEqual(actions(), [{ type: 'mouse.clickAt', monitor: 'HDMI-A-1', x: 492, y: 493, button: 'left', textBaseline: true }]);

  h.calls.length = 0;
  // At fitted 1×, a deliberate one-finger move should hold the left button so
  // desktop text, list rows and sliders can be selected without a long press.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 32, 100, 100));
  preview.dispatchEvent(evt('pointermove', 32, 145, 100));
  await flushTicks();
  preview.dispatchEvent(evt('pointermove', 32, 175, 100));
  await flushTicks();
  preview.dispatchEvent(evt('pointerup', 32, 175, 100));
  await flushTicks(30);
  assert.deepEqual(actions().map(item => item.type), ['mouse.dragStartAt', 'mouse.moveTo', 'mouse.drag']);
  assert.equal(actions().at(-1).pressed, false);
});

async function scrollScreenHarness() {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  const actions = () => h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  const send = async (type, id, x, y) => { if (type === 'pointerdown') h.run("screenMode='live'"); preview.dispatchEvent(evt(type, id, x, y)); await h.run('flushMovement()'); await flushTicks(); };
  // The first finger has been resting on the glass for a while.
  const rest = id => h.run(`screenPointers.get(${id}).started-=1000`);
  return { h, preview, actions, send, rest };
}

test('hold one finger and drag another: the PC scrolls under the held finger, and it never clicks or drags', async () => {
  const { h, actions, send, rest } = await scrollScreenHarness();
  await flushTicks();
  await send('pointerdown', 1, 100, 100);
  rest(1);
  await send('pointerdown', 2, 260, 180);
  await send('pointermove', 2, 262, 110);
  await send('pointermove', 1, 104, 97); // the resting finger wobbles: ignored
  await send('pointermove', 2, 262, 40);
  await send('pointerup', 2, 262, 40);
  await send('pointerdown', 3, 260, 60); // flick again with the finger still resting
  await send('pointermove', 3, 260, 130);
  await send('pointerup', 3, 260, 130);
  await send('pointerup', 1, 104, 97);
  await flushTicks(30);
  const sent = actions();
  assert.ok(sent.length >= 2, JSON.stringify(sent));
  assert.deepEqual([...new Set(sent.map(item => item.type))], ['mouse.scroll'], 'only wheel, no click or drag');
  assert.deepEqual(sent[0], { type: 'mouse.scroll', dy: -10, monitor: 'HDMI-A-1', x: 492, y: 493 }, 'the first scroll carries the held finger\'s pixel; finger up = wheel down (later text)');
  assert.ok(sent.slice(1).every(item => item.monitor === undefined), 'the pointer is placed once per gesture');
  const total = sent.reduce((sum, item) => sum + item.dy, 0);
  assert.equal(total, -20 + 10, '140 px up (later text) then 70 px down (earlier text) at 7 px per wheel step');
  assert.equal(h.run('screenScale'), 1, 'no zoom');
  assert.equal(h.el('#tap-marker').getAttribute('data-kind'), 'scroll');
});

test('hold-and-drag scrolls while zoomed instead of panning, and pinch and two-finger pan stay as before', async () => {
  const { h, actions, send, rest } = await scrollScreenHarness();
  await flushTicks();
  h.run('zoomScreenAround(3, 195, 110)');
  const pan = h.run('JSON.stringify([screenPanX, screenPanY])');
  await send('pointerdown', 1, 100, 100);
  rest(1);
  const pixel = h.run('JSON.stringify(monitorPixelAt(100, 100))');
  await send('pointerdown', 2, 260, 180);
  await send('pointermove', 2, 250, 110);
  await send('pointerup', 2, 250, 110);
  await send('pointerup', 1, 100, 100);
  await flushTicks(30);
  let sent = actions();
  assert.deepEqual(sent.map(item => item.type), ['mouse.scroll']);
  assert.deepEqual({ x: sent[0].x, y: sent[0].y }, JSON.parse(pixel), 'zoomed pixel under the held finger');
  assert.equal(sent[0].dy, -10, 'content follows the finger while zoomed too');
  assert.equal(h.run('screenScale'), 3, 'zoom untouched');
  assert.equal(h.run('JSON.stringify([screenPanX, screenPanY])'), pan, 'view did not pan');

  // Two fingers landing together while zoomed still pan the view, never scroll.
  h.calls.length = 0;
  await send('pointerdown', 4, 100, 100);
  await send('pointerdown', 5, 200, 100);
  await send('pointermove', 4, 100, 60);
  await send('pointermove', 5, 200, 60);
  await send('pointerup', 4, 100, 60);
  await send('pointerup', 5, 200, 60);
  await flushTicks(30);
  assert.deepEqual(actions(), [], 'zoomed two-finger drag is a local pan');
  assert.notEqual(h.run('JSON.stringify([screenPanX, screenPanY])'), pan);

  // A pinch lands both fingers together; even with one of them nearly still it zooms.
  h.calls.length = 0;
  h.run('screenScale=1;applyScreenZoom()');
  await send('pointerdown', 6, 150, 110);
  await send('pointerdown', 7, 200, 110);
  await send('pointermove', 7, 260, 110);
  await send('pointermove', 7, 300, 110);
  await send('pointerup', 7, 300, 110);
  await send('pointerup', 6, 150, 110);
  await flushTicks(30);
  assert.deepEqual(actions(), [], 'a pinch never scrolls or clicks');
  assert.ok(h.run('screenScale') > 2, 'the pinch zoomed');
});

test('two fingers together at 1x scroll at their midpoint, so the wheel reaches the window between them', async () => {
  const { h, actions, send } = await scrollScreenHarness();
  await flushTicks();
  await send('pointerdown', 1, 100, 100);
  await send('pointerdown', 2, 140, 100);
  // Real fingers report small interleaved steps; the spacing barely changes.
  for (let y = 95; y >= 50; y -= 5) { await send('pointermove', 1, 100, y); await send('pointermove', 2, 140, y); }
  await send('pointerup', 1, 100, 50);
  await send('pointerup', 2, 140, 50);
  await flushTicks(30);
  const sent = actions();
  assert.deepEqual([...new Set(sent.map(item => item.type))], ['mouse.scroll']);
  assert.equal(sent[0].monitor, 'HDMI-A-1');
  assert.deepEqual({ x: sent[0].x, y: sent[0].y }, JSON.parse(h.run('JSON.stringify(monitorPixelAt(120, 100))')));
  assert.equal(sent.reduce((sum, item) => sum + item.dy, 0), -7, 'two fingers 50 px up show later text (wheel down)');
  assert.equal(h.run('screenScale'), 1);
});

test('scroll buttons step the wheel at the last touch (or the view centre), repeat while held, and never click', async () => {
  const { h, actions, send } = await scrollScreenHarness();
  const up = h.all('[data-scroll-step]').find(button => button.dataset.scrollStep === '1');
  const down = h.all('[data-scroll-step]').find(button => button.dataset.scrollStep === '-1');
  assert.ok(up && down, 'both buttons are in the screen FABs');
  assert.equal(h.el('.screen-fabs').querySelector('#screen-scroll').querySelectorAll('[data-scroll-step]').length, 2, 'they live with the floating buttons, outside the monitor');
  const press = button => button.dispatchEvent({ type: 'pointerdown', pointerId: 9, button: 0, target: button, preventDefault(){} });
  const lift = button => button.dispatchEvent({ type: 'pointerup', pointerId: 9, button: 0, target: button, preventDefault(){} });
  // No touch yet: the centre of what the phone shows.
  const centre = JSON.parse(h.run("(() => { const r = screenPreview.getBoundingClientRect(); return JSON.stringify(monitorPixelAt(r.left + (r.width || screenPreview.clientWidth) / 2, r.top + (r.height || screenPreview.clientHeight) / 2)); })()"));
  press(up); await flushTicks(); lift(up); await flushTicks();
  assert.deepEqual(actions(), [{ type: 'mouse.scroll', dy: 3, monitor: 'HDMI-A-1', x: centre.x, y: centre.y }]);
  // After a tap, the wheel goes where the finger was. Holding repeats without re-placing.
  await send('pointerdown', 1, 100, 100); await send('pointerup', 1, 100, 100);
  h.calls.length = 0;
  press(down); await flushTicks();
  const repeat = h.run('scrollButtonTimer');
  await h.runTimer(repeat);
  await h.runTimer(h.run('scrollButtonTimer'));
  lift(down); await flushTicks();
  assert.equal(h.run('scrollButtonTimer'), 0, 'lifting stops the repeat');
  const sent = actions();
  assert.deepEqual(sent[0], { type: 'mouse.scroll', dy: -3, monitor: 'HDMI-A-1', x: 492, y: 493 });
  assert.deepEqual(sent.slice(1), [{ type: 'mouse.scroll', dy: -3 }, { type: 'mouse.scroll', dy: -3 }]);
  // Leaving the screen cancels a held button.
  press(up); await flushTicks();
  h.run("navigate('inicio')");
  assert.equal(h.run('scrollButtonTimer'), 0);
});

test('dragging a window onto the workspace shelf moves the captured window without switching view', async () => {
  const state = { ...powerFixture, activeWindow: { address: '0xabc', workspace: { id: 1 } }, workspaces: [{ id: 1, name: '1', windows: 1, monitor: 'HDMI-A-1' }, { id: 3, name: '3', windows: 0, monitor: 'HDMI-A-1' }] };
  const h = powerUiHarness({ state, actionResult: body => body.type === 'mouse.dragStartAt' ? { ok: true, window: { address: '0xabc', workspace: { id: 1 } } } : { ok: true } });
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 9, 100, 70));
  h.run('hold.held=true');
  preview.dispatchEvent(evt('pointermove', 9, 125, 80));
  await flushTicks();
  const target = h.all('[data-drop-workspace]').find(item => item.dataset.dropWorkspace === '3');
  assert.ok(target, 'workspace 3 is offered as a drop target');
  target._left = 200; target._top = 160; target.clientWidth = 46; target.clientHeight = 46;
  preview.dispatchEvent(evt('pointermove', 9, 220, 180));
  preview.dispatchEvent(evt('pointerup', 9, 220, 180));
  await flushTicks(30);
  const actions = h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  assert.deepEqual(actions.map(item => item.type), ['mouse.dragStartAt', 'mouse.drag', 'window.moveToWorkspace']);
  assert.deepEqual(actions.at(-1), { type: 'window.moveToWorkspace', address: '0xabc', id: 3 });
  assert.equal(h.el('#workspace-drop-shelf').hidden, true);

  h.calls.length = 0;
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 10, 100, 70));
  h.run('hold.held=true');
  preview.dispatchEvent(evt('pointermove', 10, 125, 80));
  await flushTicks();
  const cancelTarget = h.all('[data-drop-workspace]').find(item => item.dataset.dropWorkspace === '3');
  cancelTarget._left = 200; cancelTarget._top = 160; cancelTarget.clientWidth = 46; cancelTarget.clientHeight = 46;
  preview.dispatchEvent(evt('pointermove', 10, 220, 180));
  preview.dispatchEvent(evt('pointercancel', 10, 220, 180));
  await flushTicks(30);
  const cancelled = h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  assert.deepEqual(cancelled.map(item => item.type), ['mouse.dragStartAt', 'mouse.drag'], 'pointer cancellation only releases input');
});

test('a tap on a frame that is not live never clicks: it brings the stream back and says so', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1';stopLive();liveWanted=false;screenMode='paused'");
  const preview = h.el('#screen-preview');
  const evt = (type, id, x, y) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  const actions = () => h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  h.calls.length = 0;
  preview.dispatchEvent(evt('pointerdown', 1, 195, 109.5));
  preview.dispatchEvent(evt('pointerup', 1, 195, 109.5));
  await flushTicks();
  assert.deepEqual(actions(), [], 'a still frame is not a click target');
  assert.equal(h.run('liveWanted'), true);
  assert.ok(h.run('!!liveSession'), 'the tap restarted the stream');
  assert.match(h.el('#toast')?.textContent || h.document.body.textContent, /still|parada/i);
  // Once frames flow again the same tap clicks and leaves a marker under the finger.
  h.run("screenMode='live'");
  preview.dispatchEvent(evt('pointerdown', 2, 195, 109.5));
  preview.dispatchEvent(evt('pointerup', 2, 195, 109.5));
  await flushTicks();
  assert.deepEqual(actions(), [{ type: 'mouse.clickAt', monitor: 'HDMI-A-1', x: 960, y: 540, button: 'left', textBaseline: true }]);
  const marker = h.el('#tap-marker');
  assert.equal(marker.hidden, false);
  assert.equal(marker.getAttribute('data-kind'), 'left');
  assert.equal(marker.style.left, '195px');
});

test('sharp streams native pixels (no CPU downscale in grim) at a bandwidth-capped JPEG quality', async () => {
  const h = powerUiHarness();
  await flushTicks();
  const sharp = JSON.parse(h.run('JSON.stringify(LIVE_PROFILES.sharp)'));
  assert.equal(sharp.scale, 1);
  assert.ok(sharp.quality <= 40 && sharp.quality >= 30, `quality ${sharp.quality}`);
  h.run("var probe={monitor:'DP-3',region:null};applyLiveProfile(probe,'sharp')");
  assert.equal(h.run('liveStreamPath(probe)'), '/stream?monitor=DP-3&fps=15&scale=1&q=40');
});

test('a pinch survives the auto quality profile changing the frame resolution, and resets for another shape', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=672;$('#screen-image').naturalHeight=378;screenSourceSize='';$('#screen-image').dispatchEvent({type:'load'});");
  assert.equal(h.run('screenScale'), 1);
  assert.ok(h.run('screenMaxScale') >= 4, 'a light frame still allows 4x for precise taps');
  h.run('zoomScreenAround(3, 100, 100)');
  assert.equal(h.run('screenScale'), 3);
  const pan = h.run('[screenPanX, screenPanY]');
  // Auto quality climbs to native pixels: same monitor, sharper frame.
  h.run("$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;$('#screen-image').dispatchEvent({type:'load'});");
  assert.equal(h.run('screenScale'), 3, 'zoom kept across the resolution change');
  assert.deepEqual(h.run('[screenPanX, screenPanY]'), pan, 'pan kept too');
  // A different shape is another monitor: back to fitted 1x.
  h.run("$('#screen-image').naturalWidth=2560;$('#screen-image').naturalHeight=1440;$('#screen-image').dispatchEvent({type:'load'});");
  assert.equal(h.run('screenScale'), 3, 'same 16:9 shape from another size keeps zoom');
  h.run("$('#screen-image').naturalWidth=3440;$('#screen-image').naturalHeight=1440;$('#screen-image').dispatchEvent({type:'load'});");
  assert.equal(h.run('screenScale'), 1, 'ultrawide is a different monitor: zoom resets');
});

test('monitor changes retain an identified still frame and removal stops instead of silently choosing another output', async () => {
  const h = powerUiHarness({ state: structuredClone(powerFixture) });
  await flushTicks();
  h.run("navigate('tela');connected=true;stopLive();liveWanted=false;screenImageMonitor='HDMI-A-1';screenshotURL='blob:old';screenMode='paused';$('#viewer-monitor-name').textContent='HDMI-A-1'");
  h.el('#screen-monitor-select').value = 'DP-1';
  h.el('#screen-monitor-select').dispatchEvent({ type: 'change' });
  assert.equal(h.run('screenshotURL'), 'blob:old');
  assert.equal(h.el('#viewer-monitor-name').textContent, 'HDMI-A-1');
  assert.match(h.el('#live-note').textContent, /Último quadro de HDMI-A-1/);
  h.run("state.monitors=state.monitors.filter(m=>m.name!=='DP-1');monitorSignature='';renderState()");
  assert.equal(h.el('#monitor-select').value, '');
  assert.equal(h.run('liveWanted'), false);
  assert.equal(h.run('liveSession'), null);
  assert.equal(h.all('[data-screen-workspace]').length, 0);
  assert.equal(h.run('screenshotURL'), 'blob:old');
  h.run("state.monitors=[];monitorSignature='';renderState()");
  assert.equal(h.el('#screen-monitor-select').disabled, true);
  assert.equal(h.el('#window-count').textContent, '0 WINDOWS');
});

test('the screen only shows workspaces belonging to the explicitly selected monitor', async () => {
  const fixture = { ...powerFixture,
    workspaces: [{ id: 1, name: '1', windows: 2, monitor: 'HDMI-A-1' }, { id: 3, name: '3', windows: 1, monitor: 'DP-1' }, { id: 7, name: '7', windows: 0, monitor: 'HDMI-A-1' }],
    monitors: powerFixture.monitors.map((m, i) => ({ ...m, activeWorkspace: i === 0 ? 1 : 3 })) };
  const h = powerUiHarness({ state: fixture });
  await flushTicks();
  h.run("navigate('tela');connected=true;$('#monitor-select').value='HDMI-A-1';screenWorkspaceSignature='';renderScreenWorkspaces()");
  const strip = h.el('#screen-workspaces');
  const chips = [...h.all('[data-screen-workspace]')];
  assert.deepEqual(chips.map(c => c.getAttribute('data-screen-workspace')), ['1', '7'], 'only workspaces mapped to this monitor');
  assert.equal(chips[0].classList.contains('active'), true, 'workspace 1 is what HDMI-A-1 shows');
  assert.equal(chips.filter(c => c.classList.contains('active')).length, 1);
  assert.ok(chips[0].querySelector('i'), 'a dot marks workspaces with windows');
  assert.ok(!chips[1].querySelector('i'));
  h.calls.length = 0;
  strip.dispatchEvent({ type: 'click', target: chips[1] });
  await flushTicks();
  const actions = () => h.calls.filter(call => call.path === '/api/action').map(call => JSON.parse(call.options.body));
  assert.deepEqual(actions(), [{ type: 'workspace.focus', id: 7, monitor: 'HDMI-A-1' }]);
  h.calls.length = 0;
  h.el('#screen-monitor-select').value = 'DP-1';
  h.el('#screen-monitor-select').dispatchEvent({ type: 'change' });
  assert.deepEqual(h.all('[data-screen-workspace]').map(c => c.dataset.screenWorkspace), ['3']);
  strip.dispatchEvent({ type: 'click', target: h.all('[data-screen-workspace]')[0] });
  await flushTicks();
  assert.equal(h.el('#monitor-select').value, 'DP-1');
  assert.deepEqual(actions().filter(a => a.type === 'workspace.focus'), [{ type: 'workspace.focus', id: 3, monitor: 'DP-1' }]);
});

// Synthetic fcitx input contexts. The canvas app keeps its IC focused whatever
// is clicked (measured on Maestri: same id and cap before and after every
// click on its canvas); a page field shows up as a new IC or a new cap.
const CANVAS_IC = { id: 'ic-canvas', program: 'canvas-app', cap: '90072', typeable: true };
const FIELD_IC = { id: 'ic-page', program: 'browser', cap: '90072', typeable: true };
const URL_IC = { id: 'ic-page', program: 'browser', cap: '1072', typeable: true };
const TERMINAL_IC = { id: 'ic-term', program: 'terminal', cap: '100000072', typeable: true };
const focusedOn = context => ({ available: true, focused: Boolean(context), context: context || null });
const NATIVE_UA = 'Android PonteAndroid/0.1.0-alpha.17';

function nativeTapHarness({ textInput, tapResult }) {
  const h = powerUiHarness({ textInput, userAgent: NATIVE_UA, actionResult: body => body.type === 'mouse.clickAt' ? (typeof tapResult === 'function' ? tapResult(body) : tapResult) : { ok: true } });
  h.bridge = 0;
  h.window.PonteNative = { showKeyboard: () => { h.bridge++; }, hideKeyboard() {} };
  return h;
}
async function openStream(h) {
  await flushTicks();
  h.run("navigate('tela');connected=true;state.capabilities={mouse:true,keyboard:true,screenshot:true,live:true,audio:true};screenshotURL='blob:screen';screenMode='live';$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom();$('#screen-image').clientWidth=390;$('#screen-image').clientHeight=219;$('#monitor-select').value='HDMI-A-1'");
}
async function tapStream(h, { x = 195, y = 109.5, id = 27 } = {}) {
  // The fake stream ends at once and drops the screen out of live; a tap on a
  // still frame never clicks, so each tap starts from a live screen.
  h.run("screenMode='live'");
  const preview = h.el('#screen-preview');
  const event = type => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, target: preview, preventDefault(){}, closest: () => null });
  preview.dispatchEvent(event('pointerdown'));
  preview.dispatchEvent(event('pointerup'));
  await flushTicks();
}
// Runs the tap's probe and every retry it schedules.
async function settleKeyboard(h) {
  for (let i = 0; i < 8 && h.run('keyboardCheckTimer'); i++) await h.runTimer(h.run('keyboardCheckTimer'));
}

test('native Android opens the phone keyboard when the tap focused a PC text field (none -> field)', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(FIELD_IC), tapResult: { ok: true, textBefore: null, windowChanged: false } });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, false);
  assert.equal(h.document.activeElement, h.el('#screen-input'));
  assert.equal(h.bridge, 1);
  assert.equal(h.run('screenComposerAutomatic'), true);
});

test('a tap on a canvas whose input context was already focused never opens the keyboard (Maestri)', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(CANVAS_IC), tapResult: { ok: true, textBefore: CANVAS_IC, windowChanged: false } });
  await openStream(h);
  for (let i = 0; i < 3; i++) { await tapStream(h, { id: 30 + i }); await settleKeyboard(h); }
  assert.equal(h.el('#screen-composer').hidden, true);
  assert.equal(h.bridge, 0);
  assert.equal(h.el('#screen-keyboard').getAttribute('data-text-focused'), 'true', 'the keyboard button still shows the PC has a focused IC');
  assert.equal(h.calls.filter(call => call.path === '/api/textinput').length, 3, 'one probe per tap, no retries for a focus that already existed');
});

test('a terminal already focused plus a tap elsewhere in it does not open the keyboard', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(TERMINAL_IC), tapResult: { ok: true, textBefore: TERMINAL_IC, windowChanged: false } });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, true);
  assert.equal(h.bridge, 0);
});

test('a tap that also activates another window is no proof of a text field: the keyboard stays closed', async () => {
  // Maestri focuses its hidden textarea on the click that activates it: fcitx
  // shows none -> IC exactly like a real field, so the safe answer is no.
  const h = nativeTapHarness({ textInput: focusedOn(CANVAS_IC), tapResult: { ok: true, textBefore: null, windowChanged: true } });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, true);
  assert.equal(h.bridge, 0);
  h.el('#screen-keyboard').dispatchEvent({ type: 'click' });
  assert.equal(h.el('#screen-composer').hidden, false, 'the manual keyboard button always works');
});

test('the same window going from its address bar to a page field (new cap) counts as the tap focusing a field', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(FIELD_IC), tapResult: { ok: true, textBefore: URL_IC, windowChanged: false } });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, false);
});

test('an older server without a baseline never opens the keyboard by itself', async () => {
  const h = nativeTapHarness({ textInput: { available: true, focused: true }, tapResult: { ok: true } });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, true);
  assert.equal(h.el('#screen-keyboard').getAttribute('data-text-focused'), 'true');
});

test('native tap retries a transient unfocused probe and uses the Android keyboard bridge', async () => {
  const probes = [focusedOn(null), focusedOn(FIELD_IC)];
  const h = nativeTapHarness({ textInput: () => probes.shift() ?? probes.at(-1), tapResult: { ok: true, textBefore: null, windowChanged: false } });
  await openStream(h);
  await tapStream(h);
  await h.runTimer(h.run('keyboardCheckTimer'));
  assert.equal(h.el('#screen-composer').hidden, true, 'first transient false does not open the composer');
  await h.runTimer(h.run('keyboardCheckTimer'));
  assert.equal(h.el('#screen-composer').hidden, false);
  assert.equal(h.document.activeElement, h.el('#screen-input'));
  assert.equal(h.bridge, 1);
  assert.equal(h.calls.filter(call => call.path === '/api/textinput').length, 2);
});

test('an automatic bar closes when a later tap leaves its field; a bar opened by hand stays', async () => {
  let current = FIELD_IC;
  let before = null;
  const h = nativeTapHarness({ textInput: () => focusedOn(current), tapResult: () => ({ ok: true, textBefore: before, windowChanged: false }) });
  await openStream(h);
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, false);
  // Tap on the canvas app: its IC is focused now, not the field the bar was for.
  before = FIELD_IC; current = CANVAS_IC;
  await tapStream(h, { id: 41 });
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, true, 'the automatic bar followed the focus out');
  // Opened by hand: taps that do not focus a field leave it alone.
  h.el('#screen-keyboard').dispatchEvent({ type: 'click' });
  assert.equal(h.run('screenComposerAutomatic'), false);
  before = CANVAS_IC;
  await tapStream(h, { id: 42 });
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, false);
});

test('the auto keyboard can be turned off and stays off; the button still opens the bar', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(FIELD_IC), tapResult: { ok: true, textBefore: null, windowChanged: false } });
  await openStream(h);
  h.el('#screen-auto-keyboard').dispatchEvent({ type: 'click' });
  assert.equal(h.el('#screen-auto-keyboard').getAttribute('aria-pressed'), 'false');
  assert.equal(h.run("localStorage.getItem('ponte-auto-keyboard')"), 'off');
  await tapStream(h);
  await settleKeyboard(h);
  assert.equal(h.el('#screen-composer').hidden, true);
  h.el('#screen-keyboard').dispatchEvent({ type: 'click' });
  assert.equal(h.el('#screen-composer').hidden, false);
});

test('a drag on the stream never probes for a text field', async () => {
  const h = nativeTapHarness({ textInput: focusedOn(FIELD_IC), tapResult: { ok: true, textBefore: null, windowChanged: false } });
  await openStream(h);
  const preview = h.el('#screen-preview');
  const event = (type, x) => ({ type, pointerId: 50, clientX: x, clientY: 100, button: 0, target: preview, preventDefault(){}, closest: () => null });
  preview.dispatchEvent(event('pointerdown', 100));
  preview.dispatchEvent(event('pointermove', 160));
  preview.dispatchEvent(event('pointerup', 160));
  await flushTicks();
  await settleKeyboard(h);
  assert.equal(h.calls.filter(call => call.path === '/api/textinput').length, 0);
  assert.equal(h.el('#screen-composer').hidden, true);
});

test('monitor button opens the explicit selector without changing destination or desktop focus', async () => {
  const h = powerUiHarness();
  await flushTicks();
  h.run("navigate('tela');connected=true");
  h.el('#monitor-select').value = 'HDMI-A-1';
  h.calls.length = 0;
  h.el('#screen-switch-monitor').click();
  await flushTicks();
  assert.equal(h.el('#monitor-select').value, 'HDMI-A-1');
  assert.equal(h.document.activeElement, h.el('#screen-monitor-select'));
  assert.equal(h.calls.some(call => call.path === '/api/action'), false);
  h.el('#screen-monitor-select').value = 'DP-1';
  h.el('#screen-monitor-select').dispatchEvent({ type: 'change' });
  await flushTicks();
  assert.equal(h.el('#monitor-select').value, 'DP-1');
  assert.ok(h.calls.some(call => call.path.startsWith('/api/stream?monitor=DP-1')));
  // One chip per monitor mirrors the select and switches through its change event.
  const chips = h.el('#screen-monitors').querySelectorAll('[data-screen-monitor]');
  assert.deepEqual(chips.map(chip => chip.dataset.screenMonitor), JSON.parse(h.run('JSON.stringify(window.PonteScreenContext.monitors(state).map(monitor => monitor.name))')), 'chips follow the physical order of the monitors');
  assert.equal(chips.length, 2);
  assert.deepEqual(chips.filter(chip => chip.getAttribute('aria-pressed') === 'true').map(chip => chip.dataset.screenMonitor), ['DP-1']);
  h.calls.length = 0;
  chips.find(chip => chip.dataset.screenMonitor === 'HDMI-A-1').click();
  await flushTicks();
  assert.equal(h.el('#screen-monitor-select').value, 'HDMI-A-1');
  assert.equal(h.el('#monitor-select').value, 'HDMI-A-1');
  assert.ok(h.calls.some(call => call.path.startsWith('/api/stream?monitor=HDMI-A-1')));
  assert.equal(h.calls.some(call => call.path === '/api/action'), false, 'a chip never moves the desktop focus');
  assert.deepEqual(h.el('#screen-monitors').querySelectorAll('[data-screen-monitor]').filter(chip => chip.getAttribute('aria-pressed') === 'true').map(chip => chip.dataset.screenMonitor), ['HDMI-A-1']);
  const rotate = h.el('#screen-rotate');
  assert.equal(rotate.getAttribute('aria-pressed'), 'false');
  rotate.click();
  assert.equal(rotate.getAttribute('aria-pressed'), 'true');
  assert.equal(h.run('landscapeForced'), true);
  h.run("navigate('inicio')");
  assert.equal(h.run('landscapeForced'), false, 'leaving the screen releases the orientation');
  assert.equal(rotate.getAttribute('aria-pressed'), 'false');
});

// The adapter is pure: evaluate it with a fake clock, no DOM or stream.
function adapterHarness(options = {}) {
  const adapterSource = parserSource.slice(parserSource.indexOf('const LIVE_LADDER ='), parserSource.indexOf('\nfunction applyLiveProfile('));
  const clock = { at: 0 };
  const context = vm.createContext({ Math });
  vm.runInContext(`${adapterSource}\nglobalThis.create = createLiveAdapter;`, context);
  const adapter = context.create({ ...options, now: () => clock.at });
  // Deliver frames at `fps` for one window, then evaluate once.
  const window = (fps, requested) => { for (let i = 0; i < fps * 3; i++) adapter.frame(); clock.at += 3000; return adapter.evaluate(requested); };
  return { adapter, clock, window };
}

test('auto quality starts light, climbs only after consecutive healthy windows and stops at sharp', () => {
  const { adapter, window } = adapterHarness();
  assert.equal(adapter.profile, 'light');
  assert.equal(window(8, 8), null, 'one healthy window is not enough');
  assert.equal(window(8, 8), 'balanced', 'two healthy windows climb one rung');
  assert.equal(window(10, 10), null);
  assert.equal(window(10, 10), 'sharp');
  assert.equal(window(15, 15), null);
  assert.equal(window(15, 15), null, 'sharp is the top rung');
  assert.equal(adapter.profile, 'sharp');
});

test('auto quality steps down as soon as frames lag and holds before climbing again, longer after each fall', () => {
  const { adapter, clock, window } = adapterHarness({ start: 'sharp' });
  assert.equal(window(6, 15), 'balanced', 'under 60% of the requested rate drops a rung');
  for (let i = 0; i < 6; i++) assert.equal(window(10, 10), null, 'healthy again, but inside the 20 s hold');
  assert.equal(window(10, 10), 'sharp', 'climbs back once the hold has passed');
  assert.equal(window(5, 15), 'balanced', 'lags again');
  for (let i = 0; i < 13; i++) assert.equal(window(10, 10), null, 'the second hold is twice as long');
  assert.equal(window(10, 10), 'sharp');
  assert.equal(window(7, 10), null, 'between 60% and 90% neither drops nor counts as healthy');
  clock.at += 60000;
  assert.equal(window(2, 15), null, 'a window stretched by a pause is discarded, not judged');
  assert.equal(adapter.stall(), 'balanced', 'a broken stream drops a rung');
  assert.equal(adapter.stall(), 'light');
  assert.equal(adapter.stall(), null, 'light is the floor');
});

test('auto quality judges the link against what the PC can capture, not the requested rate', () => {
  const { adapter, clock } = adapterHarness();
  // Balanced on a 3440×1440 monitor: grim scales for ~140 ms, so 10 fps is ~7 on any link.
  const window = (fps, requested, captureMs) => { for (let i = 0; i < fps * 3; i++) adapter.frame(captureMs); clock.at += 3000; return adapter.evaluate(requested); };
  assert.equal(window(7, 8, 134), null);
  assert.equal(window(7, 8, 134), 'balanced');
  assert.equal(window(7, 10, 141), null, 'capture-bound, not lagging');
  assert.equal(window(7, 10, 141), 'sharp', 'reaches Sharp, the cheapest capture');
  assert.equal(window(6, 15, 18), 'balanced', 'a fast capture that still arrives late is the link');
  const old = adapterHarness({ start: 'balanced' });
  assert.equal(old.window(7, 10), null, 'without the header the requested rate is still the yardstick');
});

test('auto quality opens where the last session settled, or at sharp without recent history', () => {
  const adapterSource = parserSource.slice(parserSource.indexOf('const LIVE_LADDER ='), parserSource.indexOf('\nfunction applyLiveProfile('));
  const context = vm.createContext({ Math, Number, String });
  vm.runInContext(`${adapterSource}\nglobalThis.start = liveStartRung;`, context);
  const at = 1_800_000_000_000;
  assert.equal(context.start('', at), 'sharp', 'no history opens readable');
  assert.equal(context.start(`balanced|${at - 60000}`, at), 'balanced', 'a slow link from a minute ago is remembered');
  assert.equal(context.start(`light|${at - 29 * 60000}`, at), 'light');
  assert.equal(context.start(`light|${at - 31 * 60000}`, at), 'sharp', 'an old answer is forgotten');
  assert.equal(context.start(`light|${at + 60000}`, at), 'sharp', 'a clock that went back is not trusted');
  assert.equal(context.start('huge|1', at), 'sharp');
  assert.equal(context.start('light', at), 'sharp', 'no time, no memory');
});

function chooserHarness() {
  const adapterSource = parserSource.slice(parserSource.indexOf('const LIVE_LADDER ='), parserSource.indexOf('\nfunction applyLiveProfile('));
  const clock = { at: 0 };
  const context = vm.createContext({ Math, Number, String });
  vm.runInContext(`${adapterSource}\nglobalThis.create = createAutoChooser; globalThis.linkKbps = jpegLinkKbps;`, context);
  const chooser = context.create({ now: () => clock.at });
  // Video frames for `ms` at 30 fps; answers the first decision.
  const video = (native, ms) => { for (let t = 0; t < ms; t += 33) { clock.at += 33; const d = chooser.video(native); if (d) return d; } return null; };
  const jpeg = kbps => { clock.at += 3000; return chooser.jpeg(kbps); };
  return { chooser, clock, video, jpeg, linkKbps: context.linkKbps };
}

test('auto reads the JPEG window as link room without the time grim spent capturing', () => {
  const { linkKbps } = chooserHarness();
  // Three 450 KB frames in 3 s on a fast link, but each took 800 ms to capture.
  assert.ok(linkKbps(3 * 450000, 3000, 2400) >= 8000, 'a slow capture is not a slow link');
  // The same bytes with no capture header read as the plain rate.
  assert.equal(Math.round(linkKbps(3 * 450000, 3000, null)), 3600);
  // A 2.5 Mbit/s link stays under the return mark even with a stale capture header.
  assert.ok(linkKbps(2500 * 3000 / 8, 3000, 3000) < 8000, 'capture is capped at two thirds of the window');
});

test('auto picks the video only at the native width: a soft video hands over to JPEG Sharp after the opening grace', () => {
  const { chooser, video } = chooserHarness();
  assert.equal(chooser.mode, 'video');
  assert.equal(video(true, 60000), null, 'native video stays');
  chooser.start();
  assert.equal(video(false, 7000), null, 'W3 while the WAN opening may still climb');
  assert.equal(video(true, 1000), null, 'it climbed: native');
  assert.equal(video(false, 7500), null, 'a new soft stretch counts from its own start');
  assert.equal(video(false, 1000), 'jpeg', 'over 8 s under the native width');
  assert.equal(chooser.mode, 'jpeg');
});

test('auto goes back to the video only after two roomy JPEG windows and the wait, which doubles on each hand-over', () => {
  const { chooser, clock, video, jpeg } = chooserHarness();
  chooser.start(); video(false, 9000);
  assert.equal(chooser.mode, 'jpeg');
  const handedAt = clock.at;
  assert.equal(jpeg(2400), null, 'a 2.5 Mbps link');
  assert.equal(jpeg(9000), null, 'one roomy window is not enough');
  assert.equal(jpeg(2000), null);
  while (clock.at + 3000 - handedAt < 20000) assert.equal(jpeg(20000), null, 'not before 20 s');
  assert.equal(jpeg(20000), 'video');
  assert.equal(chooser.mode, 'video');
  // Back on the video it stays soft again: the next wait is 40 s.
  chooser.start(); assert.equal(video(false, 9000), 'jpeg');
  const again = clock.at;
  while (clock.at + 3000 - again < 40000) assert.equal(jpeg(20000), null, 'not before 40 s');
  assert.equal(jpeg(20000), 'video');
  // A native picture that holds a minute resets the wait to 20 s.
  chooser.start(); assert.equal(video(true, 61000), null);
  assert.equal(video(false, 9000), 'jpeg');
  const third = clock.at;
  while (clock.at - third < 20000) jpeg(20000);
  assert.equal(chooser.mode, 'video', 'back after 20 s, not 80');
  assert.equal(chooser.jpeg(50000), null, 'JPEG windows mean nothing while on the video');
});

test('auto quality ignores partial windows', () => {
  const { adapter, clock } = adapterHarness();
  for (let i = 0; i < 20; i++) adapter.frame();
  clock.at += 1000;
  assert.equal(adapter.evaluate(8), null);
});
