// scripts/test-capture-eliminated.js
// capture-eliminated branch regressions (fail-before / pass-after):
// 1. .square.eliminated-piece must NOT have pointer-events:none — eliminated
//    pieces stay greyed out but must be capturable (real square clicks), and
//    the capturing piece takes the square.
// 2. Capturing the king of an ALREADY eliminated player must not award 20
//    points again — the elimination bonus is once per player. A positive
//    control proves a live king capture still awards 20.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');
const match = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!match) throw new Error('No inline <script> found in four-player.html');
const script = match[1];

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
// Test 1 (CSS): the eliminated-piece style keeps the grey-out but loses
// pointer-events:none, so clicks reach the square.
// ---------------------------------------------------------------------------
test('eliminated-piece style has no pointer-events:none but stays greyed', () => {
  const m = html.match(/\.square\.eliminated-piece\s*\{([^}]*)\}/);
  assert.ok(m, 'four-player.html must keep the .square.eliminated-piece style');
  const body = m[1];
  assert.ok(!/pointer-events/.test(body),
    '.square.eliminated-piece must not set pointer-events (pieces must be capturable), got: {' + body.trim() + '}');
  assert.ok(/opacity/.test(body) && /grayscale/.test(body),
    'eliminated pieces must stay greyed out (opacity + grayscale)');
});

// ---------------------------------------------------------------------------
// Engine-level tests through the real inline script (rules-harness).
// Position: blue is eliminated, its king sits on (5,5); yellow queen (5,8)
// captures along row 5. Kings for red/green/yellow keep the check simulation
// honest (a missing king reads as "in check" and would cascade eliminations).
// ---------------------------------------------------------------------------
const { gameWith } = require('./rules-harness.js');

function position(eliminated) {
  return gameWith({
    '5,8': { player: 'yellow', type: 'queen', moved: false },
    '8,3': { player: 'yellow', type: 'king', moved: false },
    '3,0': { player: 'red', type: 'king', moved: false },
    '3,10': { player: 'green', type: 'king', moved: false },
    '5,5': { player: 'blue', type: 'king', moved: false },
  }, { turn: 0, eliminated });
}

// Replicates the render() score panel: piece values + log-entry awards.
function yellowScore(g) {
  let s = 0;
  for (const e of g.log) {
    if (e.captured && e.player === 'yellow') s += { pawn: 1, knight: 3, bishop: 5, rook: 5, queen: 9 }[e.captured.type] || 0;
    if (e.award && e.award.to === 'yellow') s += e.award.points;
  }
  return s;
}

test('capturing an ALREADY eliminated king adds no 20 and takes the square', () => {
  const g = position(['blue']);
  assert.ok(g.moves(5, 8).some(([r, c]) => r === 5 && c === 5),
    'the eliminated king must be offered as a capture target');
  assert.strictEqual(g.move(5, 8, 5, 5), true, 'capture of the eliminated king must execute');
  const landed = g.piece(5, 5);
  assert.ok(landed && landed.player === 'yellow' && landed.type === 'queen',
    'the capturing piece takes the square');
  assert.ok(g.captured.some(p => p.player === 'blue' && p.type === 'king'),
    'the eliminated king is removed to the captured list');
  const last = g.log[g.log.length - 1];
  assert.strictEqual(last.award, undefined,
    'no 20-point award on capturing an already-eliminated king (bonus is once per player)');
  assert.strictEqual(yellowScore(g), 0, 'yellow score must not gain 20 from the eliminated king');
});

test('positive control: capturing a LIVE king still awards 20', () => {
  const g = position([]);
  assert.strictEqual(g.move(5, 8, 5, 5), true, 'king capture must execute');
  const last = g.log[g.log.length - 1];
  assert.ok(last.award && last.award.to === 'yellow' && last.award.points === 20,
    'a live king capture must still award 20 to the capturer');
  assert.ok(g.eliminated.has('blue'), 'king capture eliminates the player');
});

test('non-king pieces of eliminated players are capturable', () => {
  const g = gameWith({
    '5,8': { player: 'yellow', type: 'queen', moved: false },
    '8,3': { player: 'yellow', type: 'king', moved: false },
    '3,0': { player: 'red', type: 'king', moved: false },
    '3,10': { player: 'green', type: 'king', moved: false },
    '5,5': { player: 'blue', type: 'queen', moved: false },
  }, { turn: 0, eliminated: ['blue'] });
  assert.ok(g.moves(5, 8).some(([r, c]) => r === 5 && c === 5),
    'an eliminated player’s queen must be offered as a capture target');
  assert.strictEqual(g.move(5, 8, 5, 5), true, 'capture must execute');
  const landed = g.piece(5, 5);
  assert.ok(landed && landed.player === 'yellow', 'the capturing piece takes the square');
  assert.ok(g.captured.some(p => p.player === 'blue' && p.type === 'queen'),
    'the eliminated queen is captured');
});

// ---------------------------------------------------------------------------
// Test 5 (real clicks): full page boot, seeded position, REAL square clicks
// through render()'s own click listeners — the path pointer-events:none used
// to block. Offline local mode: no AI, no network gating.
// ---------------------------------------------------------------------------
test('real clicks capture an eliminated king with no 20-point award', () => {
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
  const elements = {};
  const documentStub = {
    getElementById(id) { if (!elements[id]) elements[id] = makeEl(); return elements[id]; },
    createElement() { return makeEl(); },
    querySelector() { return null; },
    addEventListener() {},
    head: { appendChild() {} },
  };
  const windowStub = {
    addEventListener() {},
    location: { search: '', href: 'http://localhost/four-player.html', replace() {} },
    AudioContext: undefined, webkitAudioContext: undefined,
    Peer: undefined, URLSearchParams,
  };
  const sandbox = {
    window: windowStub, document: documentStub, location: windowStub.location,
    URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    console, Promise,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  const api = sandbox.window.FourHandedChess;
  const game = api.game;

  // Seed: blue eliminated with a king on (5,5) and a pawn on (0,4); yellow
  // queen (5,8); harmless kings for the others.
  game.newGame();
  for (let r = 0; r < 14; r++) for (let c = 0; c < 14; c++) game.board[r][c] = null;
  game.set(5, 8, { player: 'yellow', type: 'queen', moved: false });
  game.set(8, 3, { player: 'yellow', type: 'king', moved: false });
  game.set(3, 0, { player: 'red', type: 'king', moved: false });
  game.set(3, 10, { player: 'green', type: 'king', moved: false });
  game.set(5, 5, { player: 'blue', type: 'king', moved: false });
  game.set(0, 4, { player: 'blue', type: 'pawn', moved: false, travel: 0 });
  game.eliminated = new Set(['blue']);
  game.turn = 0;
  api.render();

  const squareAt = (r, c) => elements['board']._children.find(
    el => Number(el.dataset.r) === r && Number(el.dataset.c) === c);

  // REAL click 1: select the yellow queen on (5,8).
  squareAt(5, 8).click();
  const sel = game.selected;
  assert.ok(sel && sel[0] === 5 && sel[1] === 8, 'queen must select on a real click');
  assert.ok(game.targets.some(([tr, tc]) => tr === 5 && tc === 5),
    'the eliminated king must appear among the click targets');

  // REAL click 2: capture on (5,5). Re-query: render() rebuilt the board.
  squareAt(5, 5).click();
  const landed = game.piece(5, 5);
  assert.ok(landed && landed.player === 'yellow' && landed.type === 'queen',
    'real clicks must capture the eliminated king and take the square');
  const last = game.log[game.log.length - 1];
  assert.strictEqual(last.award, undefined,
    'real-click capture of an eliminated king must add no 20 points');
  assert.strictEqual(yellowScore(game), 0, 'yellow score must not gain 20');

  // Grey-out survives: the remaining eliminated piece stays marked.
  const greySq = squareAt(0, 4);
  assert.ok(greySq && greySq._classes.has('eliminated-piece'),
    'remaining eliminated pieces must stay greyed out');
});

const failed = results.filter(r => !r.ok);
if (failed.length) {
  console.error(`\n${failed.length}/${results.length} capture-eliminated tests FAILED`);
  process.exit(1);
}
console.log('\nAll capture-eliminated tests passed ✓');
process.exit(0);