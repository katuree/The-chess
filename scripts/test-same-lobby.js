// scripts/test-same-lobby.js
// same-lobby branch regressions (fail-before / pass-after):
// 1. normal-chess.html ?mode=single and ?mode=local must SHOW the game
//    screen: initFromUrl() started the game without showNormalGame(), so the
//    board stayed stuck behind .hidden. Driven with REAL square clicks.
// 2. four-player.html waiting room must carry a "Back to Lobby" link to
//    four-player-lobby.html (only the game screen nav had one).
// 3. css/paper.css must paint room codes and the waiting-room labels
//    ("Players:", "Preferred colour:") dark ink, and the label class must
//    exist on the real markup.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'normal-chess.html'), 'utf8');
const scriptStart = html.indexOf('<script>') + 8;
const scriptEnd = html.indexOf('</script>', scriptStart);
const script = html.slice(scriptStart, scriptEnd);
const fourHtml = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');

// ---------------------------------------------------------------------------
// DOM stubs. Stubs MUST mirror the real DOM's initial classes, otherwise a
// "screen must become visible" assertion can never fail pre-fix.
// Real initial classes (normal-chess.html):
//   #normal-lobby-screen      class="hidden"
//   #normal-game-screen       class="game-container hidden"
//   lobby panels              class="lobby-panel hidden"
//   #normal-promotion-modal   class="modal hidden"
// ---------------------------------------------------------------------------
const INITIAL_CLASSES = {
  'normal-lobby-screen': ['hidden'],
  'normal-game-screen': ['game-container', 'hidden'],
  'normal-lobby-host-panel': ['lobby-panel', 'hidden'],
  'normal-lobby-guest-panel': ['lobby-panel', 'hidden'],
  'normal-promotion-modal': ['modal', 'hidden'],
};

function makeEl() {
  const el = {
    _children: [], _classes: new Set(), _listeners: {},
    style: {}, dataset: {}, textContent: '', title: '',
    disabled: false, value: '',
    classList: {
      add(...cls) { cls.forEach(c => el._classes.add(c)); },
      remove(...cls) { cls.forEach(c => el._classes.delete(c)); },
      contains(c) { return el._classes.has(c); },
    },
    addEventListener(ev, fn) {
      if (!el._listeners[ev]) el._listeners[ev] = [];
      el._listeners[ev].push(fn);
    },
    appendChild(child) { el._children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    click() { if (el._listeners.click) el._listeners.click.forEach(fn => fn()); },
    hasChildNodes() { return el._children.length > 0; },
  };
  // innerHTML='' must clear children, or render() rebuilds accumulate squares.
  let _innerHTML = '';
  Object.defineProperty(el, 'innerHTML', {
    get() { return _innerHTML; },
    set(v) { _innerHTML = v; el._children.length = 0; },
  });
  return el;
}

function makePage() {
  const els = {};
  const doc = {
    getElementById(id) {
      if (!els[id]) {
        els[id] = makeEl();
        (INITIAL_CLASSES[id] || []).forEach(c => els[id].classList.add(c));
      }
      return els[id];
    },
    createElement() { return makeEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    head: { appendChild() {} },
  };
  return { els, doc };
}

// Fake setTimeout records callbacks instead of running them: single-player AI
// turns stay deterministic and the test process never waits on the 700ms timer.
function makeSandbox(doc, search) {
  const loc = { search, href: 'http://localhost/normal-chess.html' };
  const scheduled = [];
  const sb = {
    window: { location: loc, addEventListener() {} },
    location: loc, document: doc, console,
    setTimeout(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
    clearTimeout() {},
    setInterval: () => 0, clearInterval: () => {},
    URLSearchParams, Promise,
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(script, sb);
  return { sb, scheduled };
}

// Locate a square by its data attributes (render() sets data-r/data-c).
function squareAt(page, r, c) {
  const board = page.doc.getElementById('normal-board');
  const sq = board._children.find(
    el => Number(el.dataset.r) === r && Number(el.dataset.c) === c);
  assert.ok(sq, `No square rendered at ${r},${c}`);
  return sq;
}

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log('PASS: ' + name);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error('FAIL: ' + name + ' — ' + err.message);
  }
}

// ---------------------------------------------------------------------------
// Test 1: ?mode=single shows the game screen and real clicks play the game.
// ---------------------------------------------------------------------------
test('normal-chess ?mode=single shows the board and real clicks move', () => {
  const page = makePage();
  const { sb, scheduled } = makeSandbox(page.doc, '?mode=single');
  const api = sb.window.NormalChess;
  const screen = page.doc.getElementById('normal-game-screen');
  assert.ok(!screen.classList.contains('hidden'),
    '?mode=single must show the game screen (no hidden class) — the board was stuck hidden');
  assert.ok(page.doc.getElementById('normal-lobby-screen').classList.contains('hidden'),
    '?mode=single must hide the lobby screen');
  // REAL clicks: white pawn e2-e4 → (6,4) then (5,4).
  squareAt(page, 6, 4).click();
  const sel = api.game.selected;
  assert.ok(sel && sel[0] === 6 && sel[1] === 4, 'white pawn must select on a real click');
  squareAt(page, 5, 4).click();
  assert.strictEqual(api.game.turn, 1, 'single: white pawn move applied via real clicks');
  assert.strictEqual(api.game.piece(5, 4).type, 'pawn', 'the moved piece is a pawn');
  assert.ok(scheduled.some(t => t.ms === 700), 'single: black AI turn must be scheduled after the move');
});

// ---------------------------------------------------------------------------
// Test 2: ?mode=local shows the board; both colours move via real clicks and
// no AI turn is ever scheduled.
// ---------------------------------------------------------------------------
test('normal-chess ?mode=local shows the board and both colours move', () => {
  const page = makePage();
  const { sb, scheduled } = makeSandbox(page.doc, '?mode=local');
  const api = sb.window.NormalChess;
  const screen = page.doc.getElementById('normal-game-screen');
  assert.ok(!screen.classList.contains('hidden'),
    '?mode=local must show the game screen (no hidden class) — the board was stuck hidden');
  // White e2-e4.
  squareAt(page, 6, 4).click();
  squareAt(page, 5, 4).click();
  assert.strictEqual(api.game.turn, 1, 'local: white moved');
  // Black e7-e5 — local PvP is unrestricted, no AI in between.
  squareAt(page, 1, 4).click();
  squareAt(page, 3, 4).click();
  assert.strictEqual(api.game.turn, 2, 'local: black moved too via real clicks');
  assert.strictEqual(scheduled.length, 0, 'local mode must never schedule AI turns');
});

// ---------------------------------------------------------------------------
// Test 3: four-player.html waiting room carries a Back to Lobby link.
// ---------------------------------------------------------------------------
test('four-player waiting room has a Back to Lobby link', () => {
  const start = fourHtml.indexOf('<div id="lobby-screen"');
  const end = fourHtml.indexOf('id="four-player-game-screen"');
  assert.ok(start >= 0 && end > start, 'four-player.html must contain the waiting room and the game screen');
  const waitingRoom = fourHtml.slice(start, end);
  const m = waitingRoom.match(/<a[^>]*href="\.\/four-player-lobby\.html"[^>]*>[^<]*Back to Lobby[^<]*<\/a>/);
  assert.ok(m, 'the waiting room must contain a "Back to Lobby" link to four-player-lobby.html');
});

// ---------------------------------------------------------------------------
// Test 4: paper.css paints room codes and waiting-room labels dark ink, and
// the label class exists on the real markup.
// ---------------------------------------------------------------------------
test('paper.css paints room codes and lobby labels dark ink', () => {
  const css = fs.readFileSync(path.join(root, 'css', 'paper.css'), 'utf8');
  const norm = css.replace(/\s+/g, ' ');
  assert.ok(
    /body :is\(#lobby-room-code,#lobby-guest-room-code,#normal-lobby-room-code,#normal-lobby-guest-room-code\)\{color:var\(--ink\)!important\}/.test(norm),
    'paper.css must paint all four room-code elements dark ink');
  assert.ok(
    /body \.lobby-label\{color:var\(--ink\)!important\}/.test(norm),
    'paper.css must paint waiting-room labels dark ink via .lobby-label');
  // The class must exist on the real label markup, or the rule is dead CSS.
  const fpLabels = (fourHtml.match(/class="lobby-label"/g) || []).length;
  assert.strictEqual(fpLabels, 4, 'four-player.html must tag Your colour: + Players: x2 + Preferred colour: as .lobby-label');
  assert.ok(/<div class="lobby-label"[^>]*>Your colour:<\/div>/.test(fourHtml),
    'the Your colour: label must carry the lobby-label class');
  assert.ok(/<div class="lobby-label"[^>]*>Preferred colour:<\/div>/.test(fourHtml),
    'the Preferred colour: label must carry the lobby-label class');
  const ncLabels = (html.match(/class="lobby-label"/g) || []).length;
  assert.strictEqual(ncLabels, 2, 'normal-chess.html must tag both Players: labels as .lobby-label');
});

const failed = results.filter(r => !r.ok);
if (failed.length) {
  console.error(`\n${failed.length}/${results.length} same-lobby tests FAILED`);
  process.exit(1);
}
console.log('\nAll same-lobby tests passed ✓');
process.exit(0);