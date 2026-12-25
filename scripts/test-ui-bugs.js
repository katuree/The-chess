// scripts/test-ui-bugs.js
// Two-page-flow UI tests using REAL square clicks: host moves are blocked
// until a guest connects, guest pawn moves never crash (regression:
// "tr is not defined"), and the guest sees its connected status in
// #game-status (the old join-status element is gone).

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'normal-chess.html'), 'utf8');
const scriptStart = html.indexOf('<script>') + 8;
const scriptEnd = html.indexOf('</script>', scriptStart);
const script = html.slice(scriptStart, scriptEnd);

// ---------------------------------------------------------------------------
// DOM stubs (per page)
// ---------------------------------------------------------------------------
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
// Fake PeerJS.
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

function makeSandbox(doc, PeerClass, search = '') {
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
  vm.runInContext(script, sb);
  return sb;
}

const tick = () => new Promise(r => setImmediate(r));

// ---------------------------------------------------------------------------
// Harness: host page + guest page, relayed through two fake connections.
// ---------------------------------------------------------------------------
async function setupRoom() {
  allPeers.length = 0;
  const hostPage = makePage();
  const guestPage = makePage();

  const hostConn = makeFakeConn('nc-test-room');
  const guestConn = makeFakeConn('nc-test-room');
  hostConn.send = function (msg) { this.sent.push(msg); guestConn.emit('data', JSON.parse(JSON.stringify(msg))); };
  guestConn.send = function (msg) { this.sent.push(msg); hostConn.emit('data', JSON.parse(JSON.stringify(msg))); };

  class GuestPeer extends LocalPeer {
    connect(id, opts) {
      this._connections.push(guestConn);
      return guestConn;
    }
  }

  // Both pages boot from URL params (two-page flow: lobby -> waiting room ->
  // Start). The guest waits in the waiting room; the host presses Start
  // (normalHostStart), which sends the initial state packet.
  const hostSb = makeSandbox(hostPage.doc, LocalPeer, '?room=nc-test-room&role=host');
  const guestSb = makeSandbox(guestPage.doc, GuestPeer, '?room=nc-test-room&role=guest');
  const hostApi = hostSb.window.NormalChess;
  const guestApi = guestSb.window.NormalChess;

  await tick(); // let both pages finish async boot (PeerJS load + Peer creation)
  const hostPeer = allPeers.find(p => p.id === 'nc-test-room');
  assert.ok(hostPeer, 'Host must create a Peer for the room code');
  const guestPeer = allPeers.find(p => p.id !== 'nc-test-room');
  assert.ok(guestPeer, 'Guest must create a Peer');

  hostPeer.emit('open');
  guestPeer.emit('open');
  await tick();
  guestConn.open = true;
  guestConn.emit('open');
  await tick();

  // --- Deliver the host side of the relay ---
  hostConn.open = true;
  hostPeer.emit('connection', hostConn);
  hostConn.emit('open'); // waiting room: guest listed, Start enabled
  await tick();

  // The host presses Start: the guest leaves the waiting room and receives
  // the initial state in the same packet.
  assert.strictEqual(hostApi.normalHostStart(), true, 'Host Start must succeed with a connected guest');
  await tick();

  return { hostPage, guestPage, hostApi, guestApi, hostSb, guestSb, hostConn, guestConn, hostPeer, guestPeer };
}

// normal-chess renders 64 squares row-major into #normal-board; every render
// appends a fresh 64, so the LAST 64 children are the current board.
function squareAt(page, r, c) {
  const kids = page.doc.getElementById('normal-board')._children;
  return kids[kids.length - 64 + r * 8 + c];
}

// Host-only boot: no guest connected yet (moves must stay blocked).
async function bootHostOnly() {
  allPeers.length = 0;
  const hostPage = makePage();
  const hostSb = makeSandbox(hostPage.doc, LocalPeer, '?room=nc-test-room&role=host');
  await tick();
  return { hostPage, hostSb, hostApi: hostSb.window.NormalChess };
}

// ---------------------------------------------------------------------------
// Test 1: Waiting room — host moves are blocked until a guest connects AND
// the host presses Start (real clicks).
// ---------------------------------------------------------------------------
(async () => {
  {
    const { hostPage, hostApi } = await bootHostOnly();
    // The board is hidden in the waiting room; Start is disabled with no guest.
    assert.ok(hostPage.doc.getElementById('normal-game-screen').classList.contains('hidden'),
      'Board must stay hidden in the waiting room');
    assert.strictEqual(hostPage.doc.getElementById('normal-lobby-start-btn').disabled, true,
      'Start must be disabled while no guest is connected');
    assert.ok(hostPage.doc.getElementById('normal-lobby-start-hint').textContent.includes('Waiting for a guest'),
      'Host hint must say it is waiting for a guest');
    // Real clicks on the (hidden) board do nothing; the blocked message lands
    // in the waiting-room host status.
    squareAt(hostPage, 6, 4).click();
    assert.strictEqual(hostApi.game.selected, null, 'Host click blocked before guest connects');
    assert.strictEqual(hostApi.game.turn, 0, 'No move applied before guest connects');
    assert.ok(hostPage.doc.getElementById('normal-lobby-host-status').textContent.includes('blocked'),
      'Waiting-room host status must show moves blocked, got: ' + hostPage.doc.getElementById('normal-lobby-host-status').textContent);

    // A guest connection arrives exactly as real PeerJS delivers it.
    const conn = makeFakeConn('nc-test-room');
    const hostPeer = allPeers.find(p => p.id === 'nc-test-room');
    conn.open = true;
    hostPeer.emit('connection', conn);
    conn.emit('open');
    await tick();

    // Guest connected: Start is now enabled...
    assert.strictEqual(hostPage.doc.getElementById('normal-lobby-start-btn').disabled, false,
      'Start must be enabled once a guest is connected');
    // ...but moves are still blocked until the host presses Start.
    squareAt(hostPage, 6, 4).click();
    assert.strictEqual(hostApi.game.selected, null, 'Host click blocked before pressing Start');
    assert.strictEqual(hostApi.normalHostStart(), true, 'Host presses Start');
    await tick();

    // Now real clicks select and move.
    squareAt(hostPage, 6, 4).click();
    assert.ok(hostApi.game.selected, 'Host can select after pressing Start');
    squareAt(hostPage, 5, 4).click();
    assert.strictEqual(hostApi.game.turn, 1, 'Host white move applied after Start');
    console.log('PASS: Test 1 — waiting room blocks moves until guest connects + Start, then real clicks work');
  }

  // -------------------------------------------------------------------------
  // Test 2: Guest pawn move (regression: "tr is not defined" crash). The guest
  // moves through REAL square clicks; the host validates and broadcasts.
  // -------------------------------------------------------------------------
  {
    const { hostPage, guestPage, hostApi, guestApi } = await setupRoom();
    // It is white's turn: the host moves first through real clicks.
    squareAt(hostPage, 6, 4).click();
    squareAt(hostPage, 5, 4).click();
    await tick();
    assert.strictEqual(hostApi.game.turn, 1, 'Host white move applied');

    // Guest (black) clicks a pawn move. This must not crash.
    try {
      squareAt(guestPage, 1, 4).click();
      squareAt(guestPage, 3, 4).click();
      await tick();
    } catch (err) {
      assert.fail('Guest pawn move crashed: ' + err.message);
    }
    assert.strictEqual(hostApi.game.turn, 2, 'Host applied the guest move');
    assert.strictEqual(guestApi.game.piece(3, 4).type, 'pawn', 'Guest board synced from host state');
    console.log('PASS: Test 2 — Guest pawn move via real clicks does not crash and syncs');
  }

  // -------------------------------------------------------------------------
  // Test 3: Guest sees its connected status in #game-status (the old
  // join-status element is gone in the two-page flow).
  // -------------------------------------------------------------------------
  {
    const { guestPage } = await setupRoom();
    const status = guestPage.doc.getElementById('game-status').textContent;
    assert.ok(status.includes('Opponent connected') || status.includes('Connected'),
      'Guest game-status should show connected, got: ' + status);
    console.log('PASS: Test 3 — Guest game-status shows connected');
  }

  console.log('\nAll UI bug tests passed ✓');
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});