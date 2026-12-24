// Test the real host lobby flow with fake PeerJS connections:
// click lobby-host-btn -> emit 'connection' on the fake peer -> emit 'data'
// (join) on the fake connection -> check the Start button state.
//
// TASK 1: after a guest joins, lobby-start-btn.disabled must be false.
//   Before the fix the 'join' branch calls handleHostJoin but never redraws
//   the host lobby, so the Start button stays disabled.
//
// Run: node scripts/test-host-flow.js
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
  // Real DOM: assigning innerHTML replaces all child nodes.
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._innerHTML; },
    set(v) { el._innerHTML = v; el._children.length = 0; },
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

let peerInstances = [];
class FakePeer {
  constructor(id) {
    this.id = id || 'fake-peer-' + Math.random().toString(36).slice(2);
    this._listeners = {};
    peerInstances.push(this);
  }
  on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); }
  emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); }
}

function makeFakeConn(peerId) {
  return {
    peer: peerId, open: true, sent: [], _listeners: {},
    send(msg) { this.sent.push(msg); },
    close() { this.open = false; if (this._listeners.close) this._listeners.close.forEach(fn => fn()); },
    on(ev, cb) { if (!this._listeners[ev]) this._listeners[ev] = []; this._listeners[ev].push(cb); },
    emit(ev, ...args) { if (this._listeners[ev]) this._listeners[ev].forEach(fn => fn(...args)); },
  };
}

const windowStub = {
  addEventListener() {},
  location: { search: '', href: 'http://localhost/four-player.html' },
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Drive the real host flow: click lobby-host-btn, wait one microtask tick for
// the async lobbyHost() to finish, then return the host peer + elements.
function startHostFlow() {
  documentStub.getElementById('lobby-host-btn').click();
}

function lastMsgOf(conn, type) {
  return [...conn.sent].reverse().find(m => m.type === type) || null;
}

// ---------------------------------------------------------------------------
// TASK 1: Start Game stays disabled after a guest joins.
// Cause: the 'join' branch calls handleHostJoin but never redraws the host
// lobby, so lobby-start-btn.disabled stays true.
// Fix: call renderHostLobby() after a successful join (also after a guest
// leaves and after a guest changes colour).
// ---------------------------------------------------------------------------
function testTask1() {
  startHostFlow();

  setTimeout(() => {
    try {
      const peer = peerInstances[peerInstances.length - 1];
      assert.ok(peer, 'A Peer instance must have been created by lobbyHost()');

      // Simulate a guest connecting through the real wiring.
      const guestConn = makeFakeConn('guest-task1');
      peer.emit('connection', guestConn);
      guestConn.emit('open');
      guestConn.emit('data', { type: 'join', name: 'Alice', preferred: 'red' });

      // The guest must have been assigned a colour.
      const assigned = lastMsgOf(guestConn, 'color-assigned');
      assert.ok(assigned, 'Guest must receive a colour-assigned message');
      assert.strictEqual(assigned.color, 'red', 'Guest gets its preferred colour (red)');

      // THE BUG: after a successful join the host lobby must be redrawn so
      // the Start button becomes enabled.
      const startBtn = documentStub.getElementById('lobby-start-btn');
      assert.strictEqual(startBtn.disabled, false,
        'After a guest joins, lobby-start-btn.disabled must be false (Start Game enabled)');

      // The player list must show both players.
      const playersEl = documentStub.getElementById('lobby-host-players');
      assert.strictEqual(playersEl._children.length, 2,
        'Host lobby player list must show host + 1 guest');

      // THE BUG (part 2): after a guest leaves, the lobby must be redrawn.
      // With 0 guests left, canStartHost is false -> Start must be disabled
      // again and the list must show only the host.
      guestConn.close();
      const startBtn2 = documentStub.getElementById('lobby-start-btn');
      assert.strictEqual(startBtn2.disabled, true,
        'After the only guest leaves, lobby-start-btn.disabled must be true again');
      assert.strictEqual(documentStub.getElementById('lobby-host-players')._children.length, 1,
        'Host lobby player list must show only the host after the guest leaves');

      // A second guest joins and then changes colour — the lobby must be
      // redrawn after the colour change too (host list still correct, Start
      // re-enabled).
      const guest2 = makeFakeConn('guest-task1b');
      peer.emit('connection', guest2);
      guest2.emit('open');
      guest2.emit('data', { type: 'join', name: 'Bob', preferred: 'green' });
      assert.strictEqual(documentStub.getElementById('lobby-start-btn').disabled, false,
        'Start enabled again after the second guest joins');

      guest2.emit('data', { type: 'request-color', color: 'blue' });
      const reassigned = lastMsgOf(guest2, 'color-assigned');
      assert.ok(reassigned, 'Guest must receive a colour-assigned confirmation');
      assert.strictEqual(reassigned.color, 'blue', 'Guest colour changed to blue');
      assert.strictEqual(documentStub.getElementById('lobby-start-btn').disabled, false,
        'Start stays enabled after a guest changes colour');

      console.log('PASS: Test 1 — Start Game enabled after a guest joins, redrawn after leave and colour change');
      finish();
    } catch (e) {
      console.error('FAIL: ' + e.message);
      process.exit(1);
    }
  }, 0);
}

let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  console.log('\nAll host-flow tests passed!');
  process.exit(0);
}

testTask1();