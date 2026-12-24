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
// Controlled timers: the AI scheduler uses setTimeout(hostAiTurn, AI_DELAY).
// Tests swap the SANDBOX's setTimeout for one that records the callback so
// they can run it deterministically instead of waiting (or hanging) on a
// real 950ms timer. The test file itself keeps the real setTimeout for
// draining the async lobbyHost() microtask.
let scheduled = [];
function fakeSetTimeout(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; }
function flushAiTurns() {
  let guard = 0;
  while (scheduled.length && guard++ < 100) {
    const job = scheduled.shift();
    job.fn();
  }
}
const sandbox = {
  window: windowStub, document: documentStub, location: windowStub.location,
  URLSearchParams, setTimeout: fakeSetTimeout, clearTimeout: () => {},
  setInterval: () => 0, clearInterval: () => {},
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
function testTask1(next) {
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
      next();
    } catch (e) {
      console.error('FAIL: ' + e.message);
      process.exit(1);
    }
  }, 0);
}

// ---------------------------------------------------------------------------
// TASK 2: Computer never moves in online games.
// Cause: the lobby-start-btn handler never sets gameMode = 'room', so
// isHostAiTurn() is always false on the host and the computer never moves
// the seats no human controls.
// Fix: set gameMode = 'room' before restartForMode() in that handler.
// Test: host is yellow, one guest is red; after the host (yellow) and the
// guest (red) each make one move, the computer must play green and blue.
// Timers are controlled (fakeSetTimeout) so the test never hangs.
// ---------------------------------------------------------------------------
function testTask2(next) {
  // Fresh page load: re-run the script in a new sandbox so lobby state and
  // the game are pristine.
  scheduled = [];
  peerInstances = [];
  for (const k of Object.keys(elements)) delete elements[k];
  vm.runInContext(script, sandbox);
  const api2 = sandbox.window.FourHandedChess;
  const game2 = api2.game;

  startHostFlow();

  setTimeout(() => {
    try {
      const peer = peerInstances[peerInstances.length - 1];
      assert.ok(peer, 'A Peer instance must have been created by lobbyHost()');

      // Host is yellow (registered by lobbyHost). One guest joins as red.
      const guestConn = makeFakeConn('guest-task2');
      peer.emit('connection', guestConn);
      guestConn.emit('open');
      guestConn.emit('data', { type: 'join', name: 'Alice', preferred: 'red' });
      const assigned = lastMsgOf(guestConn, 'color-assigned');
      assert.ok(assigned, 'Guest must receive a colour-assigned message');
      assert.strictEqual(assigned.color, 'red', 'Guest is red');

      // Start the game through the REAL button (never setGameMode directly).
      const startBtn = documentStub.getElementById('lobby-start-btn');
      assert.strictEqual(startBtn.disabled, false, 'Start must be enabled with 1 guest');
      startBtn.click();

      // Yellow (host) moves first: pawn (12,3) -> (10,3).
      assert.strictEqual(game2.current, 'yellow', 'Turn starts at yellow');
      assert.strictEqual(game2.move(12, 3, 10, 3), true, 'Yellow pawn move must be legal');
      api2.broadcastState();

      // Red (guest) moves: pawn (5,12) -> (5,10) double move.
      assert.strictEqual(game2.current, 'red', 'Turn is red after yellow moves');
      assert.strictEqual(game2.move(5, 12, 5, 10), true, 'Red pawn double move must be legal');
      api2.broadcastState();

      // Now it is green's turn. Green and blue have no human players, so the
      // computer must move them on the host.
      assert.strictEqual(game2.current, 'green', 'Turn is green after red moves');
      assert.strictEqual(api2.sync.isHostAiTurn(), true,
        'Host must treat the uncontrolled green seat as a computer turn');

      const mcBefore = game2.moveCount;
      api2.sync.scheduleHostAiTurn();
      flushAiTurns(); // run the recorded AI timer callback(s) deterministically

      assert.ok(game2.moveCount > mcBefore,
        'The computer must move green (moveCount advanced past ' + mcBefore + ')');
      assert.notStrictEqual(game2.current, 'green', 'Turn must advance past green');
      // The chain must continue while blue is also uncontrolled.
      assert.ok(game2.moveCount >= mcBefore + 2,
        'The computer must chain into blue as well (moveCount >= ' + (mcBefore + 2) + ')');

      console.log('PASS: Test 2 — computer moves green and blue in an online game after Start');
      next();
    } catch (e) {
      console.error('FAIL: ' + e.message);
      process.exit(1);
    }
  }, 0);
}

// ---------------------------------------------------------------------------
// TASK 3: Game can freeze when a guest leaves.
// Fix: after handleHostLeave(conn), call scheduleHostAiTurn() so the computer
// takes over the departed guest's seat when its turn comes round.
// Test: guest leaves on their own turn, and the computer moves that colour.
// ---------------------------------------------------------------------------
function testTask3(next) {
  // Fresh page load.
  scheduled = [];
  peerInstances = [];
  for (const k of Object.keys(elements)) delete elements[k];
  vm.runInContext(script, sandbox);
  const api3 = sandbox.window.FourHandedChess;
  const game3 = api3.game;

  startHostFlow();

  setTimeout(() => {
    try {
      const peer = peerInstances[peerInstances.length - 1];
      assert.ok(peer, 'A Peer instance must have been created by lobbyHost()');

      // Host is yellow; guest joins as red.
      const guestConn = makeFakeConn('guest-task3');
      peer.emit('connection', guestConn);
      guestConn.emit('open');
      guestConn.emit('data', { type: 'join', name: 'Alice', preferred: 'red' });
      assert.strictEqual(lastMsgOf(guestConn, 'color-assigned').color, 'red', 'Guest is red');

      // Start the game through the real button.
      const startBtn = documentStub.getElementById('lobby-start-btn');
      assert.strictEqual(startBtn.disabled, false, 'Start must be enabled with 1 guest');
      startBtn.click();

      // Yellow (host) moves first so it becomes red's turn.
      assert.strictEqual(game3.current, 'yellow', 'Turn starts at yellow');
      assert.strictEqual(game3.move(12, 3, 10, 3), true, 'Yellow pawn move must be legal');
      api3.broadcastState();
      assert.strictEqual(game3.current, 'red', 'Turn is red after yellow moves');

      // THE BUG: the guest leaves on red's turn. The conn 'close' handler
      // must schedule the host AI turn so the computer moves red.
      guestConn.close();

      // After the leave, red is no longer controlled -> computer's turn.
      assert.strictEqual(api3.sync.isHostAiTurn(), true,
        'After the red guest leaves on red turn, the computer must take over red');

      const mcBefore = game3.moveCount;
      flushAiTurns(); // run any AI timer callback scheduled by the close handler

      assert.ok(game3.moveCount > mcBefore,
        'The computer must move red after the guest leaves (moveCount advanced past ' + mcBefore + ')');
      assert.notStrictEqual(game3.current, 'red', 'Turn must advance past red');

      console.log('PASS: Test 3 — computer moves the departed guest colour when a guest leaves on their turn');
      next();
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

testTask1(() => testTask2(() => testTask3(finish)));