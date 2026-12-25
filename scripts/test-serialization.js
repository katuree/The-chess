// Serialization tests for the online state sync.
//
// BUG 1: game.log entries contain a Set (eliminatedBefore). PeerJS's default
//   binary serialization cannot send a Set, and the empty catch in
//   broadcastState() hides the error — so online guests never receive moves.
//   Fix: serializeGame() must return a JSON-safe deep copy (Set/Map gone),
//   WITHOUT mutating game.log itself (the host's undo logic reads the Set).
//   broadcastState()'s catch must log the error instead of swallowing it.
//
// BUG 2: the move log shows "undefined13-undefined11" because notation()
//   used files='abcdefgh' on a 14-wide board (columns 8..13 -> undefined).
//   Fix: files='abcdefghijklmn'.
//
// Run: node scripts/test-serialization.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ---------------------------------------------------------------------------
// Load the real inline script with a fake Peer and DOM stubs (same setup as
// scripts/test-move-sync.js).
// ---------------------------------------------------------------------------
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');
const match = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!match) throw new Error('No inline <script> found in four-player.html');
const script = match[1];

function makeEl() {
  const el = {
    _children: [], _classes: new Set(), _listeners: {},
    style: {}, dataset: {}, innerHTML: '', textContent: '', title: '',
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

class FakePeer {
  constructor(id) {
    this.id = id || 'fake-peer-' + Math.random().toString(36).slice(2);
    this._listeners = {};
  }
  on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); }
  emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); }
}

// Real PeerJS serializes messages in binary and CANNOT send Set/Map values.
// The fake connection throws on them, exactly like the wire would.
// Detection is realm-agnostic: the sandbox code has its OWN Set/Map
// constructors, so `instanceof Set` from the test realm never matches.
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
    peer: peerId, open: true, sent: [], _listeners: {},
    send(msg) { assertWireSerializable(msg); this.sent.push(msg); },
    close() { this.open = false; if (this._listeners.close) this._listeners.close.forEach(fn => fn()); },
    on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); },
    emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); },
  };
}

const windowStub = {
  addEventListener() {},
  location: { search: '', href: 'http://localhost/four-player.html', replace(url) { this.replaced = url; } },
  AudioContext: undefined, webkitAudioContext: undefined,
  Peer: FakePeer, URLSearchParams,
};
const sandbox = {
  window: windowStub, document: documentStub, location: windowStub.location,
  URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
  console, Promise, Peer: FakePeer,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);

const api = sandbox.window.FourHandedChess;
const game = api.game;
const { lobby, sync } = api;

// Realm-agnostic Set/Map detection: the sandbox has its OWN Set/Map
// constructors, so `instanceof Set` from the test realm is always false.
// Detect via the internal class marker instead.
function isSetLike(v) {
  return v !== null && typeof v === 'object' &&
    Object.prototype.toString.call(v) === '[object Set]';
}
function isMapLike(v) {
  return v !== null && typeof v === 'object' &&
    Object.prototype.toString.call(v) === '[object Map]';
}

// Recursively assert that a value contains no Set or Map at any depth.
function assertNoSetOrMap(value, label) {
  const seen = new Set();
  (function walk(v, pathStr) {
    if (v === null || typeof v !== 'object') return;
    if (isSetLike(v)) throw new Error(label + ': found a Set at ' + pathStr);
    if (isMapLike(v)) throw new Error(label + ': found a Map at ' + pathStr);
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { v.forEach((item, i) => walk(item, pathStr + '[' + i + ']')); return; }
    for (const key of Object.keys(v)) walk(v[key], pathStr + '.' + key);
  })(value, label);
}

function freshHost() {
  lobby.resetLobbyState();
  game.newGame();
  sync.setNetworkRole('host');
  sync.setGameMode('room');
  const hostId = 'host-peer';
  sync.setLobbyMyPeerId(hostId);
  sync.setLobbyPlayers({ [hostId]: { name: 'Host', color: 'yellow', isHost: true } });
  sync.setHostConnections([]);
  sync.setRoomConn(null);
  return hostId;
}

function addGuest(guestId, color) {
  const conn = makeFakeConn(guestId);
  const st = lobby.getState();
  const playersCopy = JSON.parse(JSON.stringify(st.lobbyPlayers));
  playersCopy[guestId] = { name: 'Guest-' + guestId, color, isHost: false };
  sync.setLobbyPlayers(playersCopy);
  const conns = [...lobby.getState().hostConnections, conn];
  sync.setHostConnections(conns);
  return conn;
}

function lastMsgOf(conn, type) {
  return [...conn.sent].reverse().find(m => m.type === type) || null;
}

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log('PASS: ' + name);
  } catch (e) {
    failures++;
    console.error('FAIL: ' + name + ' — ' + e.message);
  }
}

// ---------------------------------------------------------------------------
// Test 1: serializeGame() after one move contains no Set or Map at any depth.
// The log entry of every move carries eliminatedBefore (a Set) — the
// serialized state must be JSON-safe.
// ---------------------------------------------------------------------------
check('Test 1 — serializeGame() after a move contains no Set/Map at any depth', () => {
  freshHost();
  assert.ok(game.move(12, 3, 10, 3), 'Host yellow pawn move must be legal');
  const state = api.serializeGame();
  assertNoSetOrMap(state, 'serializeGame() result');
  // The move log must actually be present and non-empty (otherwise the check
  // above would pass trivially on an empty log).
  assert.ok(Array.isArray(state.log) && state.log.length >= 1,
    'Serialized state must carry the move log');
  assert.ok(state.log[0].eliminatedBefore !== undefined,
    'Log entries must carry eliminatedBefore (the host keeps it as a Set)');
});

// ---------------------------------------------------------------------------
// Test 2: the live game.log is NOT changed by serializeGame() — the host's
// undo logic reads eliminatedBefore as a Set.
// ---------------------------------------------------------------------------
check('Test 2 — serializeGame() does not mutate game.log (Set preserved)', () => {
  freshHost();
  assert.ok(game.move(12, 3, 10, 3), 'Host yellow pawn move must be legal');
  const liveEntry = game.log[game.log.length - 1];
  assert.ok(isSetLike(liveEntry.eliminatedBefore),
    'The live log entry must keep eliminatedBefore as a Set');
  api.serializeGame();
  const afterEntry = game.log[game.log.length - 1];
  assert.ok(isSetLike(afterEntry.eliminatedBefore),
    'serializeGame() must NOT convert the live log entry Set into an array');
  assert.strictEqual(afterEntry.eliminatedBefore, liveEntry.eliminatedBefore,
    'serializeGame() must not replace the live log entry object');
  // Undo must still work after a serialize (it reads the Set).
  assert.ok(game.undo(), 'Undo must still work after serializeGame()');
});

// ---------------------------------------------------------------------------
// Test 3: broadcastState() delivers a wire-safe state packet to the guest.
// The fake conn throws on Set/Map like real PeerJS, so before the fix this
// test fails (the throw is swallowed by the empty catch and no state msg is
// recorded); after the fix the guest receives the move.
// ---------------------------------------------------------------------------
check('Test 3 — broadcastState() delivers the move to the guest (wire-safe)', () => {
  freshHost();
  const guestConn = addGuest('g-red', 'red');
  assert.ok(game.move(12, 3, 10, 3), 'Host yellow pawn move must be legal');
  api.broadcastState();
  const stateMsg = lastMsgOf(guestConn, 'state');
  assert.ok(stateMsg, 'Guest must receive a state broadcast after the move');
  assert.strictEqual(stateMsg.state.moveCount, 1, 'State must carry the move');
  assert.strictEqual(stateMsg.state.turn, 1, 'State must show red to move');
  assertNoSetOrMap(stateMsg.state, 'broadcast state packet');
});

// ---------------------------------------------------------------------------
// Test 4: broadcastState()'s catch logs the error instead of hiding it.
// A connection whose send() always throws must produce a console.error.
// ---------------------------------------------------------------------------
check('Test 4 — broadcastState() logs send errors (no silent swallow)', () => {
  freshHost();
  const brokenConn = makeFakeConn('g-broken');
  brokenConn.send = () => { throw new Error('wire exploded'); };
  const conns = [...lobby.getState().hostConnections, brokenConn];
  sync.setHostConnections(conns);

  const origError = console.error;
  let logged = [];
  console.error = (...args) => { logged.push(args); };
  try {
    assert.ok(game.move(12, 3, 10, 3), 'Host yellow pawn move must be legal');
    api.broadcastState();
  } finally {
    console.error = origError;
  }
  assert.ok(logged.length >= 1,
    'broadcastState() must console.error when a connection send throws');
});

// ---------------------------------------------------------------------------
// Test 5 (BUG 2): the move log notation uses the full 14-file alphabet.
// A move to column 12 or 13 must render the correct file letter, not
// "undefined".
// ---------------------------------------------------------------------------
check('Test 5 — notation covers all 14 files (no "undefined" in the move log)', () => {
  freshHost();
  // Red pawns start on column 12; a red pawn move exercises files[12].
  // First let yellow move so it is red's turn.
  assert.ok(game.move(12, 3, 10, 3), 'Yellow opening move must be legal');
  assert.ok(game.move(5, 12, 5, 11), 'Red pawn move from column 12 must be legal');
  const texts = game.log.map(m => m.text);
  assert.ok(texts.every(t => !t.includes('undefined')),
    'Move log texts must not contain "undefined"; got: ' + JSON.stringify(texts));
  // Column 12 must render as file 'm' (a='col0' ... m='col12', n='col13').
  assert.ok(texts.some(t => t.includes('m6')),
    'The red move from column 12 must render file letter m; got: ' + JSON.stringify(texts));
  // And the notation helper itself must know all 14 files.
  const g2 = new api.Game();
  const redPawn = { player: 'red', type: 'pawn', moved: true, travel: 0 };
  const text = g2.notation(redPawn, 5, 13, 5, 12, null, null);
  assert.ok(!text.includes('undefined'), 'notation() must not produce undefined for column 13; got: ' + text);
  assert.strictEqual(text, 'n6-m6', 'notation() must map column 13->n and 12->m; got: ' + text);
});

if (failures > 0) {
  console.error('\n' + failures + ' serialization test(s) FAILED');
  process.exit(1);
}
console.log('\nAll serialization tests passed!');