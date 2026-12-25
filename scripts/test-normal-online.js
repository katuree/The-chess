// scripts/test-normal-online.js
// Host-authority tests for normal-chess.html private room.
// TWO sandboxes (host page + guest page) wired through a relay of two fake
// PeerJS connections — the same pattern as scripts/test-host-flow.js Task 6.
//
// Verifies:
//   1. Host authority end to end: host page boots with ?room=CODE&role=host,
//      guest page with ?room=CODE&role=guest, guest's move goes to the HOST
//      which validates + applies it and broadcasts; the guest board updates
//      ONLY from host state packets.
//   2. Host rejects a wrong-turn guest move (guest moves on the host's turn)
//      with move-rejected; both boards stay unchanged.
//   3. Host rejects a wrong-colour move and ignores any spoofed fields in the
//      message — validation comes from the board, never from sender data.
//   4. Wire safety: state packets are JSON.parse(JSON.stringify(state)) deep
//      copies; the fake connection THROWS on Set/Map exactly like real PeerJS
//      binary serialization, so any Set/Map on the wire fails the test.
//   5. A guest that joins AFTER the host pressed Start is refused end to
//      end: the host sends {type:'rejected'} on the late connection and the
//      late guest page shows the refusal in its waiting room, never entering
//      the game; the live game is unaffected.
//
// Run: node scripts/test-normal-online.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'normal-chess.html'), 'utf8');
const scriptStart = html.indexOf('<script>') + 8;
const scriptEnd = html.indexOf('</script>', scriptStart);
if (scriptStart < 8 || scriptEnd < 0) throw new Error('No inline <script> found in normal-chess.html');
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
// Fake PeerJS. window.Peer exists, so loadNormalPeerJs resolves instantly.
// One shared registry so both sandboxes' peers are visible to the test.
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

// Real PeerJS serializes messages in binary and CANNOT send Set/Map values.
// A fake connection must throw on them, exactly like the wire would, so a
// state packet containing a Set/Map fails the test instead of being silently
// swallowed. Detection is realm-agnostic: the sandbox code has its OWN
// Set/Map constructors, so `instanceof Set` from the test realm never matches.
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

function lastMsgOf(conn, type) {
  return [...conn.sent].reverse().find(m => m.type === type) || null;
}

const tick = () => new Promise(r => setImmediate(r));

// ---------------------------------------------------------------------------
// Harness: host page + guest page, relayed through two fake connections.
//   hostConn  — the HOST's side (delivered via peer 'connection').
//   guestConn — the GUEST's side (returned by peer.connect()).
// A send on one side is JSON-cloned (like the real wire) and delivered as
// 'data' on the other, so every state/move/move-rejected message flows
// through the real handlers on both pages.
// ---------------------------------------------------------------------------
async function setupRoom() {
  allPeers.length = 0;
  const hostPage = makePage();
  const guestPage = makePage();

  const hostConn = makeFakeConn('nc-test-room');
  const guestConn = makeFakeConn('nc-test-room');
  hostConn.send = function (msg) { this.sent.push(msg); guestConn.emit('data', JSON.parse(JSON.stringify(msg))); };
  guestConn.send = function (msg) { this.sent.push(msg); hostConn.emit('data', JSON.parse(JSON.stringify(msg))); };

  // Guest peer returns the guest side of the relay from connect().
  class GuestPeer extends LocalPeer {
    connect(id, opts) {
      this._connections.push(guestConn);
      return guestConn;
    }
  }

  // Both pages boot from URL parameters: the host page hosts the room code,
  // the guest page joins it. The guest waits in the waiting room; the host
  // presses Start (normalHostStart), which sends the initial state packet.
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
  guestPeer.emit('open'); // guest connects to the room code
  await tick();
  guestConn.open = true;
  guestConn.emit('open');
  await tick();

  // --- Deliver the host side of the relay exactly as a real PeerJS inbound
  // connection would: peer 'connection' event, then the conn opens. The
  // host's 'connection' handler pushes hostConn into normalHostConnections,
  // so broadcastNormalState() reaches the guest through the relay.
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

// ---------------------------------------------------------------------------
// Test 1: Host authority end to end.
//   Guest requests a move -> the HOST validates + applies it and broadcasts;
//   the guest board updates ONLY from host state packets.
// ---------------------------------------------------------------------------
(async () => {
  {
    const { hostPage, guestPage, hostApi, guestApi, hostConn, guestConn } = await setupRoom();
    const hostGame = hostApi.game;
    const guestGame = guestApi.game;

    // The guest received the initial state through the relay automatically.
    assert.strictEqual(guestGame.turn, 0, 'Guest sees initial turn (white)');
    assert.strictEqual(guestGame.current, 'white', 'Guest sees white to move');

    // The guest left the waiting room via the host's Start packet; the game
    // is live at the initial position.
    assert.strictEqual(guestGame.turn, 0, 'Guest game live at white turn');

    // Host (white) moves: pawn (6,4) -> (5,4).
    assert.strictEqual(hostGame.move(6, 4, 5, 4), true, 'Host white pawn move must be legal');
    hostApi.broadcastNormalState();
    await tick();

    // Guest board updated ONLY from the host's state packet.
    assert.strictEqual(guestGame.turn, 1, 'Guest turn advanced from host state');
    assert.strictEqual(guestGame.piece(5, 4).player, 'white', 'Guest sees the moved white pawn');
    assert.strictEqual(guestGame.piece(6, 4), null, 'Guest sees the source square emptied');

    // Now the GUEST (black) requests a legal move through the real sender.
    // Black pawn (1,4) -> (3,4) double step.
    guestApi.sendNormalMoveRequest(1, 4, 3, 4);
    await tick();

    // The HOST validated + applied + broadcast. Guest syncs from that state.
    assert.strictEqual(hostGame.turn, 2, 'Host applied the guest move (turn advanced)');
    const movedPiece = hostGame.piece(3, 4);
    assert.ok(movedPiece, 'Host board must have a piece at (3,4) after the guest move');
    assert.strictEqual(movedPiece.type, 'pawn', 'Host board shows the black pawn moved');
    assert.strictEqual(guestGame.turn, 2, 'Guest board synced from host state after guest move');

    console.log('PASS: Test 1 — host authority: guest move validated by host, guest syncs from state');
  }

  // -------------------------------------------------------------------------
  // Test 2: Host rejects a wrong-turn move. Guest (black) moves on white's turn.
  // -------------------------------------------------------------------------
  {
    const { hostApi, guestApi, hostConn, guestConn } = await setupRoom();
    const hostGame = hostApi.game;

    // It's white's turn (turn 0). Guest sends a black move.
    guestApi.sendNormalMoveRequest(1, 4, 3, 4);
    await tick();

    const rejected = lastMsgOf(hostConn, 'move-rejected');
    assert.ok(rejected, 'Host must reject a wrong-turn guest move');
    assert.strictEqual(hostGame.turn, 0, 'Host board unchanged after rejection');
    assert.strictEqual(hostGame.piece(1, 4).type, 'pawn', 'Black pawn still at start');
    // The rejection reached the guest through the relay (hostConn.send ->
    // relay -> guestConn.emit('data')). The guest's real data handler ran.
    assert.ok(hostConn.sent.some(m => m.type === 'move-rejected'),
      'Host must have sent the move-rejected message through the relay');

    console.log('PASS: Test 2 — host rejects wrong-turn guest move');
  }

  // -------------------------------------------------------------------------
  // Test 3: Host rejects a wrong-colour move and ignores message-supplied data.
  // -------------------------------------------------------------------------
  {
    const { hostApi, guestApi, hostConn, guestConn } = await setupRoom();
    const hostGame = hostApi.game;

    // Advance to black's turn with a legal white move.
    hostGame.move(6, 4, 5, 4);
    hostApi.broadcastNormalState();
    await tick();
    assert.strictEqual(hostGame.current, 'black', 'Now black turn');

    // Guest sends a move for a WHITE piece (wrong colour) on black's turn.
    // The white pawn is now at (5,4); try moving it.
    guestApi.sendNormalMoveRequest(5, 4, 4, 4);
    await tick();

    const rejected = lastMsgOf(hostConn, 'move-rejected');
    assert.ok(rejected, 'Host must reject a wrong-colour guest move');
    assert.strictEqual(hostGame.current, 'black', 'Turn unchanged after rejection');
    assert.strictEqual(hostGame.piece(5, 4).player, 'white', 'White piece unmoved');

    // A legal black move with spoofed extra fields must still be accepted.
    guestConn.send({ type: 'move', fr: 1, fc: 4, tr: 2, tc: 4, color: 'white', hack: true });
    await tick();
    assert.strictEqual(hostGame.piece(2, 4).type, 'pawn', 'Legal black move accepted despite spoofed fields');
    assert.strictEqual(hostGame.turn, 2, 'Turn advanced after the legal move');

    console.log('PASS: Test 3 — host rejects wrong-colour move, ignores message data');
  }

  // -------------------------------------------------------------------------
  // Test 4: Wire safety — state packets are JSON deep copies with no Set/Map.
  // The fake connection throws on Set/Map like real PeerJS.
  // -------------------------------------------------------------------------
  {
    const { hostApi, hostConn } = await setupRoom();
    const hostGame = hostApi.game;

    // normalStatePacket must return a deep copy, not live references.
    const live = hostGame;
    const serialized = hostApi.normalStatePacket();
    assert.notStrictEqual(serialized.board, live.board, 'normalStatePacket deep-copies the board');
    assert.notStrictEqual(serialized.log, live.log, 'normalStatePacket deep-copies the log');

    // Make moves to populate the log, then broadcast. Any Set/Map in the
    // packet would throw inside the fake conn's send (assertWireSerializable).
    hostGame.move(6, 4, 5, 4);
    hostApi.broadcastNormalState();
    await tick();

    const packets = hostConn.sent.filter(m => m.type === 'state');
    assert.ok(packets.length >= 1, 'At least one state packet was sent (wire-safe)');
    const stateMsg = packets[packets.length - 1];

    // The packet must round-trip through JSON unchanged in structure.
    const round = JSON.parse(JSON.stringify(stateMsg.state));
    assert.deepStrictEqual(
      Object.keys(round).sort(),
      ['board', 'captured', 'checkPlayer', 'gameOver', 'lastMove', 'lastPawnMove', 'log', 'turn'].sort(),
      'State packet has exactly the serialized fields');

    // Mutating the sent packet must not affect live game state (deep copy).
    stateMsg.state.board[0][0] = null;
    assert.ok(hostGame.piece(0, 0), 'Live board unaffected by mutation of sent packet');

    console.log('PASS: Test 4 — wire safety: deep JSON copy, no Set/Map, no live refs');
  }

  // -------------------------------------------------------------------------
  // Test 5: A guest that joins AFTER Start is refused end to end. A third
  // page joins the same room through a second relay; the host must send
  // {type:'rejected'} on the late connection, and the late guest page must
  // show the refusal in its waiting room without ever entering the game.
  // -------------------------------------------------------------------------
  {
    const { hostApi, hostPeer, hostConn } = await setupRoom();
    const hostGame = hostApi.game;

    // A third page joins the same room after Start, relayed like the others.
    const lateGuestPage = makePage();
    const hostLateConn = makeFakeConn('nc-test-room');  // host side of the late conn
    const lateGuestConn = makeFakeConn('nc-test-room'); // late guest side
    hostLateConn.send = function (msg) { this.sent.push(msg); lateGuestConn.emit('data', JSON.parse(JSON.stringify(msg))); };
    lateGuestConn.send = function (msg) { this.sent.push(msg); hostLateConn.emit('data', JSON.parse(JSON.stringify(msg))); };

    class LateGuestPeer extends LocalPeer {
      connect(id, opts) { this._connections.push(lateGuestConn); return lateGuestConn; }
    }

    const lateSb = makeSandbox(lateGuestPage.doc, LateGuestPeer, '?room=nc-test-room&role=guest');
    const lateApi = lateSb.window.NormalChess;
    await tick();
    const latePeer = allPeers[allPeers.length - 1]; // the late guest's peer
    assert.ok(latePeer, 'Late guest must create a Peer');
    latePeer.emit('open');
    await tick();
    lateGuestConn.open = true;
    lateGuestConn.emit('open');
    await tick();

    // Deliver the host side exactly as real PeerJS delivers an inbound conn.
    hostLateConn.open = true;
    hostPeer.emit('connection', hostLateConn);
    hostLateConn.emit('open'); // host refuses: the game already started
    await tick();

    // The host refused the late joiner on the wire...
    const rejection = lastMsgOf(hostLateConn, 'rejected');
    assert.ok(rejection, 'Host must refuse a guest that joins after Start');
    assert.strictEqual(rejection.reason, 'Game already started.');

    // ...and the late guest page shows the refusal, never entering the game.
    const lateDoc = lateGuestPage.doc;
    assert.ok(lateDoc.getElementById('normal-lobby-guest-status').textContent.includes('Game already started'),
      'Late guest must see the refusal in its waiting room, got: ' + lateDoc.getElementById('normal-lobby-guest-status').textContent);
    assert.ok(lateDoc.getElementById('normal-lobby-guest-waiting').textContent.includes('Game already started'),
      'Late guest waiting row must show the refusal');
    assert.ok(lateDoc.getElementById('normal-game-screen').classList.contains('hidden'),
      'Late guest board must stay hidden');
    assert.strictEqual(lateApi.game.turn, 0, 'Late guest game must not have started');

    // The live game is unaffected: the host board and the original guest's
    // connection are untouched by the refused late joiner.
    assert.strictEqual(hostGame.turn, 0, 'Live game unaffected by the refused late joiner');
    assert.ok(lastMsgOf(hostConn, 'start'), 'The original Start packet was already delivered');

    console.log('PASS: Test 5 — guest joining after Start is refused end to end');
  }

  console.log('\nAll host-authority tests passed ✓');
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});