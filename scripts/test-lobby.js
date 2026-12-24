// Test the host-authoritative online lobby.
// Tests the pure helper functions and the host message handlers using fake
// PeerJS connections. The handlers mutate module-internal state, so we verify
// observable behaviour: return values and the messages sent to fake conns.
// Run: node scripts/test-lobby.js
'use strict';

const assert = require('assert');
const { api } = require('./rules-harness.js');
const { lobby } = api;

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

// Fake PeerJS connection for testing.
function fakeConn(peerId) {
  return {
    peer: peerId,
    open: true,
    sent: [],
    send(msg) { assertWireSerializable(msg); this.sent.push(msg); },
    close() { this.open = false; }
  };
}

// Test 1: assignColor — preferred colour when free.
{
  const taken = { yellow: false, red: false, green: false, blue: false };
  const result = lobby.assignColor('red', taken, {});
  assert.strictEqual(result.color, 'red', 'assignColor should return the preferred colour if free');
  assert.strictEqual(result.taken['red'], true, 'assignColor should mark the colour as taken');
  console.log('PASS: Test 1 — assignColor returns preferred colour when free');
}

// Test 2: assignColor — falls back to a free colour when preferred is taken.
{
  const taken = { yellow: true, red: true, green: false, blue: false };
  const result = lobby.assignColor('red', taken, {});
  assert.ok(['green', 'blue'].includes(result.color), `assignColor should fall back to green or blue, got ${result.color}`);
  assert.strictEqual(result.taken[result.color], true);
  console.log('PASS: Test 2 — assignColor falls back when preferred is taken');
}

// Test 3: assignColor — returns null when the room is full.
{
  const taken = { yellow: true, red: true, green: true, blue: true };
  const result = lobby.assignColor('red', taken, {});
  assert.strictEqual(result, null, 'assignColor should return null when all colours are taken');
  console.log('PASS: Test 3 — assignColor returns null when room is full');
}

// Test 4: canStartHost requires at least 1 guest.
{
  assert.strictEqual(lobby.canStartHost({}), false, 'canStartHost should be false with no players');
  const hostOnly = { 'host-1': { name: 'Host', color: 'yellow', isHost: true } };
  assert.strictEqual(lobby.canStartHost(hostOnly), false, 'canStartHost should be false with only host');
  const withGuest = {
    'host-1': { name: 'Host', color: 'yellow', isHost: true },
    'guest-1': { name: 'Alice', color: 'red', isHost: false }
  };
  assert.strictEqual(lobby.canStartHost(withGuest), true, 'canStartHost should be true with host + 1 guest');
  console.log('PASS: Test 4 — canStartHost requires at least 1 guest');
}

// Test 5: playerListSnapshot creates a clean copy.
{
  const players = {
    'host-1': { name: 'Host', color: 'yellow', isHost: true },
    'guest-1': { name: 'Alice', color: 'red', isHost: false }
  };
  const snapshot = lobby.playerListSnapshot(players);
  // Verify the snapshot has the same keys and values
  assert.deepStrictEqual(Object.keys(snapshot), Object.keys(players), 'playerListSnapshot should have the same keys');
  for (const k of Object.keys(players)) {
    assert.strictEqual(snapshot[k].name, players[k].name, `playerListSnapshot should copy name for ${k}`);
    assert.strictEqual(snapshot[k].color, players[k].color, `playerListSnapshot should copy color for ${k}`);
    assert.strictEqual(snapshot[k].isHost, players[k].isHost, `playerListSnapshot should copy isHost for ${k}`);
  }
  // Mutating the snapshot should not affect the original
  snapshot['guest-1'].name = 'Bob';
  assert.strictEqual(players['guest-1'].name, 'Alice', 'Mutating snapshot should not affect original');
  console.log('PASS: Test 5 — playerListSnapshot creates a clean copy');
}

// Test 6: handleHostJoin — joining with a name and preferred colour.
// The handler mutates internal state and broadcasts; verify via return value
// and the welcome/color-assigned messages sent to the fake conn.
{
  lobby.resetLobbyState();
  const conn = fakeConn('guest-1');
  // Directly exercise the join path used by the host's connection handler.
  // First join: no host colour registered yet, so yellow is free.
  const r1 = lobby.handleHostJoin(conn, 'Alice', 'yellow');
  assert.strictEqual(r1.color, 'yellow', 'First guest asking yellow gets yellow');
  // Second guest asks yellow too (taken now) — must get a free colour.
  const conn2 = fakeConn('guest-2');
  const r2 = lobby.handleHostJoin(conn2, 'Bob', 'yellow');
  assert.notStrictEqual(r2.color, 'yellow', 'Duplicate colour request must not get the taken colour');
  assert.ok(['red', 'green', 'blue'].includes(r2.color), 'Bob should get another free colour');
  console.log('PASS: Test 6 — handleHostJoin assigns colours and refuses duplicates');
}

// Test 7: Full room — host + 3 guests fills the room; 4th guest is rejected.
{
  lobby.resetLobbyState();
  const c1 = fakeConn('g1'); const c2 = fakeConn('g2');
  const c3 = fakeConn('g3'); const c4 = fakeConn('g4');
  lobby.handleHostJoin(c1, 'A', 'yellow');
  lobby.handleHostJoin(c2, 'B', 'red');
  lobby.handleHostJoin(c3, 'C', 'green');
  const r4 = lobby.handleHostJoin(c4, 'D', 'blue');
  assert.ok(r4.error, 'Fourth guest must be rejected: ' + JSON.stringify(r4));
  assert.strictEqual(r4.error, 'Room is full');
  console.log('PASS: Test 7 — full room rejects the 4th guest');
}

// Test 8: Guest leaves — their colour is freed and can be reassigned.
{
  lobby.resetLobbyState();
  const c1 = fakeConn('g1');
  lobby.handleHostJoin(c1, 'A', 'red');
  lobby.handleHostLeave(c1); // A leaves, red freed
  const c2 = fakeConn('g2');
  const r2 = lobby.handleHostJoin(c2, 'B', 'red');
  assert.strictEqual(r2.color, 'red', 'A freed colour should be reassignable to B');
  console.log('PASS: Test 8 — guest leaving frees their colour');
}

console.log('\nAll lobby tests passed!');