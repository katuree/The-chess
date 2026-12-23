// Fix 2 test: teammates (per TEAMS: yellow+red vs green+blue) must not be
// able to capture each other, and teammate attacks must not count as check.
//
// Bugs in the current code:
// - enemy(a,b) returns true for ANY different player, so yellow can capture
//   red pieces (and vice versa).
// - inCheck() counts attacks by any piece with p.player !== player, so a red
//   piece "checking" the yellow king is treated as a real check.
const assert = require('assert');
const { gameWith } = require('./rules-harness.js');

// --- Capture test: yellow queen sits next to a red queen (teammate). ---
const g = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '0,6': { player: 'red', type: 'king', moved: false },
  '6,6': { player: 'yellow', type: 'queen', moved: false },
  '6,7': { player: 'red', type: 'queen', moved: false },
}, { turn: 0 }); // yellow's turn

// rawMoves must NOT offer the teammate square as a capture.
const qMoves = g.rawMoves(6, 6);
assert.ok(!qMoves.some(([r, c]) => r === 6 && c === 7),
  'yellow queen must not be able to capture its red teammate at (6,7); got ' + JSON.stringify(qMoves));

// The legal-move filter must also exclude the teammate capture.
const legal = g.moves(6, 6);
assert.ok(!legal.some(([r, c]) => r === 6 && c === 7),
  'legalMoves must not include capturing a teammate');

// enemy() itself must report teammates as non-enemies.
assert.ok(!g.enemy('yellow', 'red'), 'yellow and red are teammates — enemy() must be false');
assert.ok(g.enemy('yellow', 'blue'), 'yellow vs blue — enemy() must be true');
assert.ok(!g.enemy('yellow', 'yellow'), 'same player — enemy() must be false');

// --- Check test: a red rook lines up on the yellow king (teammate). ---
// NOTE: row 13 is only playable in cols 3-10, so the rook goes at (13,3).
const g2 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '13,3': { player: 'red', type: 'rook', moved: false },
  '0,6': { player: 'blue', type: 'king', moved: false },
}, { turn: 0 });
// Geometrically the red rook slides toward the yellow king, but with the
// teammate rule it no longer "attacks" the king's square (capturing a
// teammate is illegal), so it must not count as check.
assert.ok(!g2.isSquareAttacked(13, 7, 'red'),
  'teammate red rook should not attack the yellow king square');
assert.ok(!g2.inCheck('yellow'),
  'yellow king must not be in check from its own teammate red');

// --- Control: a real enemy still gives check and can capture. ---
const g4 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '6,6': { player: 'blue', type: 'queen', moved: false },
  '6,7': { player: 'yellow', type: 'queen', moved: false },
  '0,1': { player: 'red', type: 'king', moved: false },
}, { turn: 0 });
assert.ok(g4.rawMoves(6, 6).some(([r, c]) => r === 6 && c === 7),
  'yellow queen SHOULD still be able to capture a non-teammate (blue) at (6,7)');
// Blue rook on the same column as the yellow king = real check.
const g5 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '6,7': { player: 'blue', type: 'rook', moved: false },
  '0,1': { player: 'red', type: 'king', moved: false },
}, { turn: 0 });
assert.ok(g5.inCheck('yellow'),
  'yellow king MUST be in check from a real enemy (blue rook on the same column)');

console.log('PASS: teammates cannot capture or check each other; real enemies still can');