// scripts/test-own-color.js
// Online colour-restriction tests using REAL square clicks on the rendered
// board (the same click wiring a player uses in the browser).
//
// Requirement: online, a player may select and move ONLY their own colour.
//   - normal-chess.html: host = white, guest = black.
//   - four-player.html: each client only its assigned colour; the host must
//     not select or move computer seats (colours no human controls).
// Local and single-player modes stay unrestricted.
//
// Tests:
//   1. normal-chess (host page + guest page through a fake-PeerJS relay):
//      host tries a BLACK piece on black's turn via real clicks -> refused;
//      the host's own white clicks still work, and the guest's black clicks
//      still work (positive controls).
//   2. normal-chess: guest tries a WHITE piece on white's turn via real
//      clicks -> refused (guest is black).
//   3. four-player: host tries a COMPUTER seat's piece on that seat's turn
//      via real clicks -> refused; sync.attemptMove refuses the same move;
//      a guest's attemptMove refuses the wrong colour; the host's own yellow
//      clicks still work (positive control).
//
// Run: node scripts/test-own-color.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// DOM stubs (real-DOM-like: assigning innerHTML replaces all child nodes, so
// board._children always mirrors the latest render()).
// ---------------------------------------------------------------------------
function makeEl() {
  const el = {
    _children: [], _classes: new Set(), _listeners: {},
    style: {}, dataset: {}, _innerHTML: '', textContent: '', title: '',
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
    removeChild(child) {
      const i = el._children.indexOf(child);
      if (i >= 0) el._children.splice(i, 1);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    click() { if (el._listeners.click) el._listeners.click.forEach(fn => fn()); },
    hasChildNodes() { return el._children.length > 0; },
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._innerHTML; },
    set(v) { el._innerHTML = v; el._children.length = 0; },
  });
  return el;
}

function makePage() {
  const els = {};
  const doc = {
    getElementById(id) { if (!els[id]) els[id] = makeEl(); return els[id]; },
    createElement() { return makeEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    head: { appendChild() {} },
  };
  return { els, doc };
}

// ---------------------------------------------------------------------------
// Fake PeerJS (same wire-safety rules as scripts/test-normal-online.js).
// ---------------------------------------------------------------------------
const allPeers = [];
class LocalPeer {
  constructor(id) {
    this.id = id || 'peer-' + Math.random().toString(36).slice(2);
    this._listeners = {};
    this._connections = [];
    allPeers.push(this);
  }
  on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); }
  emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); }
}

function assertWireSerializable(msg) {
  const seen = new Set();
  (function walk(v) {
    if (v === null || typeof v !== 'object') return;
    const tag = Object.prototype.toString.call(v);
    if (tag === '[object Set]' || tag === '[object Map]') {
      throw new Error('PeerJS cannot serialize a ' + (tag === '[object Set]' ? 'Set' : 'Map') + ' value');
    }
    if (seen.has(v)) return;
    seen.add(v);
    for (const key of Object.keys(v)) walk(v[key]);
  })(msg);
}

function makeFakeConn(peerId) {
  return {
    peer: peerId, open: false, sent: [], _listeners: {},
    send(msg) { assertWireSerializable(msg); this.sent.push(msg); },
    close() { this.open = false; this.emit('close'); },
    on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); },
    emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); },
  };
}

const tick = () => new Promise(r => setImmediate(r));

// ===========================================================================
// PART A — normal-chess.html: host = white, guest = black.
// Two sandboxes (host page + guest page) wired through a relay of two fake
// connections, exactly like scripts/test-normal-online.js.
// ===========================================================================
const normalHtml = fs.readFileSync(path.join(root, 'normal-chess.html'), 'utf8');
const normalMatch = normalHtml.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!normalMatch) throw new Error('No inline <script> found in normal-chess.html');
const normalScript = normalMatch[1];

function makeNormalSandbox(doc, PeerClass, search = '') {
  const loc = { search, href: 'http://localhost/normal-chess.html' };
  const sb = {
    window: { location: loc, addEventListener() {}, Peer: PeerClass },
    location: loc, document: doc, console,
    setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    URLSearchParams, Promise, Peer: PeerClass,
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(normalScript, sb);
  return sb;
}

async function setupNormalRoom() {
  allPeers.length = 0;
  const hostPage = makePage();
  const guestPage = makePage();

  const hostConn = makeFakeConn('nc-color-room');
  const guestConn = makeFakeConn('nc-color-room');
  hostConn.send = function (msg) { this.sent.push(msg); guestConn.emit('data', JSON.parse(JSON.stringify(msg))); };
  guestConn.send = function (msg) { this.sent.push(msg); hostConn.emit('data', JSON.parse(JSON.stringify(msg))); };

  class GuestPeer extends LocalPeer {
    connect(id, opts) { this._connections.push(guestConn); return guestConn; }
  }

  // The pages boot from URL parameters: the host page hosts the room code,
  // the guest page joins it. The guest waits in the waiting room; the host
  // presses Start (normalHostStart), which sends the initial state packet.
  const hostSb = makeNormalSandbox(hostPage.doc, LocalPeer, '?room=nc-color-room&role=host');
  const guestSb = makeNormalSandbox(guestPage.doc, GuestPeer, '?room=nc-color-room&role=guest');
  const hostApi = hostSb.window.NormalChess;
  const guestApi = guestSb.window.NormalChess;

  await tick(); // let both pages finish async boot (PeerJS load + Peer creation)
  const hostPeer = allPeers.find(p => p.id === 'nc-color-room');
  assert.ok(hostPeer, 'Host must create a Peer for the room code');
  const guestPeer = allPeers.find(p => p.id !== 'nc-color-room');
  assert.ok(guestPeer, 'Guest must create a Peer');

  hostPeer.emit('open');
  guestPeer.emit('open'); // guest connects to the room code
  await tick();
  guestConn.open = true;
  guestConn.emit('open');
  await tick();

  hostConn.open = true;
  hostPeer.emit('connection', hostConn);
  hostConn.emit('open'); // waiting room: guest listed, Start enabled
  await tick();

  // The host presses Start: the guest leaves the waiting room and receives
  // the initial state in the same packet.
  assert.strictEqual(hostApi.normalHostStart(), true, 'Host Start must succeed with a connected guest');
  await tick();

  return { hostPage, guestPage, hostApi, guestApi, hostConn, guestConn };
}

// normal-chess renders 64 squares row-major into #normal-board; after a
// render the child at index r*8+c is the square for (r,c).
function normalSquareAt(page, r, c) {
  const board = page.doc.getElementById('normal-board');
  assert.strictEqual(board._children.length, 64, 'Board must have 64 rendered squares');
  return board._children[r * 8 + c];
}

// ===========================================================================
// PART B — four-player.html: host + lobby players, real square clicks.
// ===========================================================================
const fourHtml = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');
const fourMatch = fourHtml.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!fourMatch) throw new Error('No inline <script> found in four-player.html');
const fourScript = fourMatch[1];

const elements = {};
const documentStub = {
  getElementById(id) { if (!elements[id]) elements[id] = makeEl(); return elements[id]; },
  createElement() { return makeEl(); },
  querySelector() { return null; },
  addEventListener() {},
  head: { appendChild() {} },
};

class FakePeer {
  constructor(id) {
    this.id = id || 'fake-peer-' + Math.random().toString(36).slice(2);
    this._listeners = {};
  }
  on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); }
  emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); }
}

// Controlled timers so no AI callback can fire behind the test's back.
const scheduled = [];
function fakeSetTimeout(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; }

const windowStub = {
  addEventListener() {},
  location: { search: '', href: 'http://localhost/four-player.html', replace(url) { this.replaced = url; } },
  AudioContext: undefined, webkitAudioContext: undefined,
  Peer: FakePeer, URLSearchParams,
};
const sandbox = {
  window: windowStub, document: documentStub, location: windowStub.location,
  URLSearchParams, setTimeout: fakeSetTimeout, clearTimeout: () => {},
  setInterval: () => 0, clearInterval: () => {},
  console, Promise, Peer: FakePeer,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fourScript, sandbox);

const api = sandbox.window.FourHandedChess;
const game = api.game;
const { lobby, sync } = api;

function fourSquareAt(r, c) {
  const board = documentStub.getElementById('board');
  return board._children.find(sq => Number(sq.dataset.r) === r && Number(sq.dataset.c) === c);
}

// ===========================================================================
(async () => {
  // -------------------------------------------------------------------------
  // Test 1 (normal-chess): HOST tries a BLACK piece on black's turn.
  // The host is white — it must not be able to select or move black pieces,
  // even though black is the colour to move.
  // -------------------------------------------------------------------------
  {
    const { hostPage, guestPage, hostApi, guestApi } = await setupNormalRoom();
    const hostGame = hostApi.game;
    const guestGame = guestApi.game;

    assert.strictEqual(hostGame.current, 'white', 'Game starts on white');
    assert.strictEqual(guestGame.current, 'white', 'Guest board synced at start');

    // Positive control: the host's OWN colour works through real clicks.
    normalSquareAt(hostPage, 6, 4).click(); // select white pawn
    assert.ok(hostGame.selected && hostGame.selected[0] === 6 && hostGame.selected[1] === 4,
      'Host must be able to select its own white pawn');
    normalSquareAt(hostPage, 5, 4).click(); // move it
    assert.strictEqual(hostGame.turn, 1, 'Host white move applied by clicking');
    assert.strictEqual(hostGame.piece(5, 4).player, 'white', 'White pawn landed on (5,4)');
    assert.strictEqual(hostGame.piece(6, 4), null, 'White pawn source square emptied');
    await tick();
    assert.strictEqual(guestGame.current, 'black', 'Guest sees black to move after host state sync');

    // THE TEST: it is black's turn. The host clicks a BLACK pawn.
    normalSquareAt(hostPage, 1, 4).click();
    assert.strictEqual(hostGame.selected, null,
      'Host must NOT select a black piece on black turn (host is white)');

    // The host clicks a legal black-pawn target anyway: nothing may move.
    normalSquareAt(hostPage, 3, 4).click();
    assert.strictEqual(hostGame.turn, 1, 'Turn must stay on black — host moved nothing');
    const bp = hostGame.piece(1, 4);
    assert.ok(bp && bp.player === 'black' && bp.type === 'pawn', 'Black pawn must still sit at (1,4)');
    assert.strictEqual(hostGame.piece(3, 4), null, 'No black piece may appear at (3,4)');

    // Positive control: the GUEST's own colour still works through real clicks.
    normalSquareAt(guestPage, 1, 4).click();
    assert.ok(guestGame.selected && guestGame.selected[0] === 1 && guestGame.selected[1] === 4,
      'Guest must be able to select its own black pawn');
    normalSquareAt(guestPage, 3, 4).click();
    await tick();
    assert.strictEqual(hostGame.turn, 2, 'Host applied the guest black move');
    assert.strictEqual(hostGame.piece(3, 4).player, 'black', 'Guest black pawn moved to (3,4) on host');
    assert.strictEqual(guestGame.turn, 2, 'Guest board synced after its move');

    console.log('PASS: Test 1 — normal-chess host cannot select/move a black piece on black turn (real clicks)');
  }

  // -------------------------------------------------------------------------
  // Test 2 (normal-chess): GUEST tries a WHITE piece on white's turn.
  // The guest is black — it must not be able to select white pieces even
  // when white is the colour to move.
  // -------------------------------------------------------------------------
  {
    const { hostPage, guestPage, hostApi, guestApi } = await setupNormalRoom();
    const hostGame = hostApi.game;
    const guestGame = guestApi.game;

    assert.strictEqual(hostGame.current, 'white', 'White to move');
    assert.strictEqual(guestGame.current, 'white', 'Guest board at white to move');

    // THE TEST: the guest clicks a WHITE pawn on white's turn.
    normalSquareAt(guestPage, 6, 4).click();
    assert.strictEqual(guestGame.selected, null,
      'Guest must NOT select a white piece (guest is black)');

    normalSquareAt(guestPage, 5, 4).click();
    assert.strictEqual(guestGame.turn, 0, 'Turn must stay on white — guest moved nothing');
    const wp = guestGame.piece(6, 4);
    assert.ok(wp && wp.player === 'white' && wp.type === 'pawn', 'White pawn must still sit at (6,4) on guest board');

    // Positive control: the host (white) can still move on white's turn.
    normalSquareAt(hostPage, 6, 4).click();
    normalSquareAt(hostPage, 5, 4).click();
    assert.strictEqual(hostGame.turn, 1, 'Host white move still works after the guest was refused');

    console.log('PASS: Test 2 — normal-chess guest cannot select/move a white piece on white turn (real clicks)');
  }

  // -------------------------------------------------------------------------
  // Test 3 (four-player): HOST tries a COMPUTER seat on that seat's turn.
  // Host is yellow, guest is red; green and blue are computer seats. After
  // yellow and red have moved it is green's turn and the host must not be
  // able to select or move a green piece.
  // -------------------------------------------------------------------------
  {
    lobby.resetLobbyState();
    game.newGame();
    sync.setNetworkRole('host');
    sync.setGameMode('room');
    const hostId = 'host-peer';
    sync.setLobbyMyPeerId(hostId);
    sync.setLobbyPlayers({
      [hostId]: { name: 'Host', color: 'yellow', isHost: true },
      'g-red': { name: 'Guest', color: 'red', isHost: false },
    });
    sync.setHostConnections([]);
    sync.setRoomConn(null);
    api.render(); // rebuild the board with the online lobby state

    // Positive control: the host's OWN colour works through real clicks.
    fourSquareAt(12, 3).click();
    assert.ok(game.selected && game.selected[0] === 12 && game.selected[1] === 3,
      'Host must be able to select its own yellow pawn');
    fourSquareAt(10, 3).click();
    assert.strictEqual(game.moveCount, 1, 'Host yellow move applied by clicking');
    assert.strictEqual(game.current, 'red', 'Turn is red after the host move');

    // Red is guest-controlled: apply the guest's red move (the host does this
    // after validating the relayed message), landing the turn on green — a
    // computer seat no human controls.
    assert.strictEqual(game.move(5, 12, 5, 10), true, 'Guest red double move is legal');
    assert.strictEqual(game.current, 'green', 'Turn is now the computer seat green');
    assert.strictEqual(sync.isColourControlled('green'), false, 'Green is an empty (computer) seat');
    api.render();

    // THE TEST: the host clicks a GREEN pawn on green's turn.
    fourSquareAt(1, 6).click();
    assert.strictEqual(game.selected, null,
      'Host must NOT select a computer-seat (green) piece on green turn');

    // Click a legal green target anyway: nothing may move.
    fourSquareAt(3, 6).click();
    assert.strictEqual(game.moveCount, 2, 'Move count must not advance — host moved nothing');
    assert.strictEqual(game.current, 'green', 'Turn must stay on green');
    const gp = game.piece(1, 6);
    assert.ok(gp && gp.player === 'green' && gp.type === 'pawn', 'Green pawn must still sit at (1,6)');
    assert.strictEqual(game.piece(3, 6), null, 'No green piece may appear at (3,6)');

    // attemptMove must refuse the same move (defence in depth).
    assert.strictEqual(sync.attemptMove(1, 6, 3, 6), false,
      'Host attemptMove must refuse a computer-seat (green) move');
    assert.ok(game.piece(1, 6) && game.piece(1, 6).player === 'green', 'Green pawn unmoved after attemptMove');

    // No AI timer may have been armed by the refused clicks.
    assert.strictEqual(scheduled.length, 0, 'Refused clicks must not schedule anything');

    // Guest side: a guest may only move its ASSIGNED colour.
    game.newGame(); // fresh board, yellow to move
    sync.setNetworkRole('guest');
    sync.setLobbyGuestPreferred('red');
    assert.strictEqual(sync.canControlColor('red'), true, 'Guest controls its assigned red');
    assert.strictEqual(sync.canControlColor('yellow'), false, 'Guest does not control yellow');
    // Yellow piece on yellow's turn: the turn check passes, so only the
    // colour check can refuse this.
    assert.strictEqual(sync.attemptMove(12, 3, 10, 3), false,
      'Guest attemptMove must refuse yellow (wrong colour) even on yellow turn');
    assert.ok(game.piece(12, 3), 'Yellow pawn unmoved — guest refused');

    console.log('PASS: Test 3 — four-player host cannot select/move a computer seat; guest limited to its colour (real clicks)');
  }

  console.log('\nAll own-colour online tests passed!');
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});