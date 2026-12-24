// Fix 1 test: castleInfo must check whether the king's path/destination is
// attacked by any ENEMY, non-eliminated player — not by the king's own
// player. (Free-for-all: every other colour is an enemy; there are no
// teammates, so the old "non-teammate" wording simply means "any other player".)
//
// The bug: isSquareAttacked(kr, kc, king.player) scans only the castling
// player's own pieces. The castling ROOK itself slides along the king's
// path, so the buggy code always sees the path as "attacked" and refuses
// every castle — even with no enemies anywhere near.
//
// Scenario: lone yellow king (13,7) + yellow rook (13,10), no other pieces.
// Correct rules: castling is legal (path empty, nothing attacks the path).
// Buggy code: refuses because the rook attacks its own path squares.
const assert = require('assert');
const { gameWith } = require('./rules-harness.js');

// Case 1: no enemies at all — castling must be allowed.
const g = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '13,10': { player: 'yellow', type: 'rook', moved: false },
}, { turn: 0 }); // PLAYERS[0] === 'yellow'

const castle = g.castleInfo(13, 7, 13, 10);
assert.ok(castle,
  'castleInfo must allow castling with only friendly pieces on the board, got ' + JSON.stringify(castle));
assert.deepStrictEqual([...castle.kingTo], [13, 9], 'king should land two squares toward the rook');

// Case 2: an ELIMINATED enemy queen sits on the king's path column —
// eliminated players attack nothing, so castling must still be allowed.
const g2 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '13,10': { player: 'yellow', type: 'rook', moved: false },
  '6,9': { player: 'blue', type: 'queen', moved: false },
}, { turn: 0, eliminated: ['blue'] });
assert.ok(g2.castleInfo(13, 7, 13, 10),
  'castleInfo must allow castling when the only attacker is eliminated');

// Case 3 (regression guard): a LIVE blue queen attacking the king's landing
// square must still block castling after the fix.
const g3 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '13,10': { player: 'yellow', type: 'rook', moved: false },
  '6,9': { player: 'blue', type: 'queen', moved: false },
}, { turn: 0 });
assert.strictEqual(g3.castleInfo(13, 7, 13, 10), null,
  'castleInfo must refuse castling when a live enemy attacks the path/destination');

console.log('PASS: castleInfo checks enemy (non-teammate) attacks, not the king\'s own pieces');