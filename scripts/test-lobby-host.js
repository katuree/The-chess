// Test: real lobbyHost() with a fake Peer — verifies that after one guest
// joins, canStartHost() returns true (Start can be enabled).
// This test must FAIL before the fix (lobbyHost never registered the host
// as a player, so guest count was always 0 after a join... wait, actually
// handleHostJoin adds guests, so canStartHost would be true. The real bug is
// that the host's colour was never taken, so a guest could take the host's
// colour. Let me re-read the requirement: "Add a test that goes through the
// real lobbyHost() with a fake Peer and checks that Start can be enabled
// after one guest joins. It must fail before the fix."
//
// Before the fix: lobbyHost() sets lobbyPlayers = {} and never adds the host.
// handleHostJoin adds the guest. canStartHost counts non-host players >= 1.
// So canStartHost would return true even before the fix... unless the test
// checks that the HOST is in lobbyPlayers with a taken colour.
//
// The requirement says "lobbyHost() never adds the host to lobbyPlayers. Add
// the host with the first colour, mark that colour taken, and let the colour
// buttons change it. Guests must not be able to take it."
//
// So the test should verify:
// 1. After lobbyHost(), lobbyPlayers contains the host with a colour.
// 2. That colour is marked taken in lobbyColorTaken.
// 3. After one guest joins, canStartHost() returns true.
// 4. The guest cannot take the host's colour.
//
// Before the fix, #1 and #2 fail (host not in lobbyPlayers, colour not taken).
// Run: node scripts/test-lobby-host.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load the real inline script from four-player.html with a fake Peer.
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');
const match = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!match) throw new Error('No inline <script> found in four-player.html');
const script = match[1];

// --- Fake PeerJS ---
// We need to intercept `new Peer(code)` and `loadPeerJs()`.
// loadPeerJs() checks `if(window.Peer)return Promise.resolve();` — so if we
// set window.Peer to a fake constructor before the script runs, loadPeerJs()
// will resolve immediately.
//
// The fake Peer must support:
//   new Peer(code) -> object with .on('open', cb), .on('connection', cb), .on('error', cb)
//   .on('open') should be called synchronously (or we trigger it manually)
//   .on('connection', cb) — we trigger this manually with a fake conn
//
// We also need document.getElementById to return objects that support
// .classList.add/remove, .textContent, .disabled, .appendChild, etc.
// The existing harness stubs are minimal; we need slightly better stubs for
// the lobby code which calls renderHostLobby() which does
// document.getElementById('lobby-host-color-grid') and appends buttons.

function makeEl() {
  const el = {
    _children: [],
    _classes: new Set(),
    _listeners: {},
    style: {},
    dataset: {},
    innerHTML: '',
    textContent: '',
    title: '',
    disabled: false,
    value: '',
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
    click() {
      if (el._listeners.click) el._listeners.click.forEach(fn => fn());
    },
    hasChildNodes() { return el._children.length > 0; },
  };
  return el;
}

const elements = {};
const documentStub = {
  getElementById(id) {
    if (!elements[id]) elements[id] = makeEl();
    return elements[id];
  },
  createElement(tag) { return makeEl(); },
  querySelector() { return null; },
  addEventListener() {},
  head: { appendChild() {} },
};

// Fake Peer class
let peerInstances = [];
class FakePeer {
  constructor(id) {
    this.id = id || 'fake-peer-' + Math.random().toString(36).slice(2);
    this._listeners = {};
    this.connections = [];
    peerInstances.push(this);
  }
  on(ev, cb) {
    if (!this._listeners[ev]) this._listeners[ev] = [];
    this._listeners[ev].push(cb);
  }
  connect(id, opts) {
    // Guest side — not used in this host test.
    const conn = makeFakeConn(id);
    this.connections.push(conn);
    return conn;
  }
  // Test helpers:
  emit(ev, ...args) {
    if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args));
  }
  simulateConnection(conn) {
    this.emit('connection', conn);
  }
}

// Real PeerJS serializes messages in binary and CANNOT send Set/Map values.
// A fake connection must throw on them, exactly like the wire would, so a
// state packet containing a Set (e.g. game.log's eliminatedBefore) fails the
// test instead of being silently swallowed by the host's catch.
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
  const conn = {
    peer: peerId,
    open: true,
    sent: [],
    _listeners: {},
    send(msg) { assertWireSerializable(msg); this.sent.push(msg); },
    close() { this.open = false; if (this._listeners.close) this._listeners.close.forEach(fn => fn()); },
    on(ev, cb) {
      if (!this._listeners[ev]) this._listeners[ev] = [];
      this._listeners[ev].push(cb);
    },
    emit(ev, ...args) {
      if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args));
    },
  };
  return conn;
}

const windowStub = {
  addEventListener() {},
  location: { search: '', href: 'http://localhost/four-player.html' },
  AudioContext: undefined,
  webkitAudioContext: undefined,
  Peer: FakePeer, // <-- inject fake Peer so loadPeerJs() resolves immediately
  URLSearchParams,
};

const sandbox = {
  window: windowStub,
  document: documentStub,
  location: windowStub.location,
  URLSearchParams,
  setTimeout, clearTimeout, setInterval, clearInterval,
  console,
  Promise,
  Peer: FakePeer, // Make Peer a global in the sandbox (browser has it as a global)
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// Run the script. It's an IIFE, so it executes immediately.
// The script calls render() at the end which needs DOM elements — our stubs
// handle that. It also wires up event listeners on lobby buttons.
vm.runInContext(script, sandbox);

const api = sandbox.window.FourHandedChess;
if (!api || !api.lobby) throw new Error('FourHandedChess.lobby not exported');

// The lobby functions are closures inside the IIFE, but they're exported via
// window.FourHandedChess.lobby. However, lobbyHost() is NOT exported — it's
// an async function inside the IIFE. We need to trigger it via the button
// click listener that was wired up in the script.
//
// The script does:
//   document.getElementById('lobby-host-btn').addEventListener('click',()=>{unlockAudio();lobbyHost();});
//
// So we can trigger lobbyHost() by clicking the host button. But lobbyHost()
// is async — it calls `await loadPeerJs()`. Since window.Peer is set,
// loadPeerJs() returns Promise.resolve() immediately. But the async function
// still needs a microtask tick.

// Click the host button to trigger lobbyHost().
const hostBtn = documentStub.getElementById('lobby-host-btn');
hostBtn.click();

// Wait for the async lobbyHost() to complete (microtask).
// We use setTimeout(0) to let the microtask queue drain.
setTimeout(() => {
  try {
    testHostRegistersItself();
  } catch (e) {
    console.error('FAIL:', e.message);
    process.exit(1);
  }
}, 0);

function testHostRegistersItself() {
  // After lobbyHost() runs, check the internal state via the exported getState().
  const st = api.lobby.getState();

  // 1. The host must be in lobbyPlayers.
  const playerIds = Object.keys(st.lobbyPlayers);
  assert.ok(playerIds.length >= 1,
    'lobbyHost() must add the host to lobbyPlayers, but lobbyPlayers is empty');

  // 2. One of the players must be the host (isHost: true).
  const hostEntry = Object.values(st.lobbyPlayers).find(p => p.isHost);
  assert.ok(hostEntry,
    'lobbyHost() must add a player with isHost:true to lobbyPlayers');

  // 3. The host must have a colour (the first colour, yellow).
  assert.ok(hostEntry.color,
    'Host must have a colour assigned, got: ' + JSON.stringify(hostEntry));
  assert.strictEqual(hostEntry.color, 'yellow',
    'Host should get the first colour (yellow), got: ' + hostEntry.color);

  // 4. That colour must be marked taken.
  assert.strictEqual(st.lobbyColorTaken['yellow'], true,
    'The host colour (yellow) must be marked as taken in lobbyColorTaken');

  // 5. A guest asking for yellow must NOT get yellow.
  // Simulate a guest connection through the real PeerJS connection handler.
  const peer = peerInstances[0];
  assert.ok(peer, 'A Peer instance must have been created');

  const guestConn = makeFakeConn('guest-test-1');
  peer.simulateConnection(guestConn);

  // The connection handler does:
  //   conn.on('open', () => { conn.send({type:'welcome', room:code}); });
  //   conn.on('data', (msg) => { ... handleHostJoin ... });
  // We need to emit 'open' first, then send a 'join' message.
  guestConn.emit('open');
  guestConn.emit('data', { type: 'join', name: 'Alice', preferred: 'yellow' });

  // After the join, check the state again.
  const st2 = api.lobby.getState();
  const guestEntry = Object.values(st2.lobbyPlayers).find(p => !p.isHost);
  assert.ok(guestEntry, 'Guest must be added to lobbyPlayers after joining');
  assert.notStrictEqual(guestEntry.color, 'yellow',
    'Guest must NOT get the host colour (yellow) — it is taken');

  // 6. canStartHost must return true (host + 1 guest).
  assert.strictEqual(api.lobby.canStartHost(st2.lobbyPlayers), true,
    'canStartHost must return true after host + 1 guest');

  // 7. handleHostStart must return true.
  assert.strictEqual(api.lobby.handleHostStart(), true,
    'handleHostStart must return true with host + 1 guest');

  console.log('PASS: lobbyHost() registers the host, host colour is taken, guest cannot take it, and Start can be enabled after one guest joins');
}