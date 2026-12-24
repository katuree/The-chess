// Free-for-all test (Task 1): teammates no longer exist — every colour is
// an enemy of the other three. This file REPLACES the old teammate-rules
// test, which asserted that yellow+red and green+blue could not capture or
// check each other. Under free-for-all those assertions are inverted:
// former teammates CAN capture and DO give check.
//
// Run: node scripts/test-teammate-rules.js
'use strict';

const assert = require('assert');
const { gameWith } = require('./rules-harness.js');

// --- Capture test: yellow queen sits next to a red queen (former teammate). ---
const g = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '0,6': { player: 'red', type: 'king', moved: false },
  '6,6': { player: 'yellow', type: 'queen', moved: false },
  '6,7': { player: 'red', type: 'queen', moved: false },
}, { turn: 0 }); // yellow's turn

// rawMoves MUST offer the former teammate's square as a capture now.
const qMoves = g.rawMoves(6, 6);
assert.ok(qMoves.some(([r, c]) => r === 6 && c === 7),
  'yellow queen must be able to capture the former teammate red at (6,7); got ' + JSON.stringify(qMoves));

// The legal-move filter must include the capture.
const legal = g.moves(6, 6);
assert.ok(legal.some(([r, c]) => r === 6 && c === 7),
  'legalMoves must include capturing a former teammate (free-for-all)');

// enemy() itself must report every different colour as an enemy.
assert.ok(g.enemy('yellow', 'red'), 'free-for-all: yellow vs red — enemy() must be true');
assert.ok(g.enemy('yellow', 'blue'), 'yellow vs blue — enemy() must be true');
assert.ok(!g.enemy('yellow', 'yellow'), 'same player — enemy() must be false');

// --- Check test: a red rook lines up on the yellow king (former teammate). ---
// NOTE: row 13 is only playable in cols 3-10, so the rook goes at (13,3).
const g2 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '13,3': { player: 'red', type: 'rook', moved: false },
  '0,6': { player: 'blue', type: 'king', moved: false },
}, { turn: 0 });
// Free-for-all: the red rook IS a real attacker of the yellow king's square.
assert.ok(g2.isSquareAttacked(13, 7, 'red'),
  'former-teammate red rook must attack the yellow king square');
assert.ok(g2.inCheck('yellow'),
  'yellow king must be in check from the former teammate red');

// --- Control: a real enemy still gives check and can capture. ---
const g4 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '6,6': { player: 'blue', type: 'queen', moved: false },
  '6,7': { player: 'yellow', type: 'queen', moved: false },
  '0,1': { player: 'red', type: 'king', moved: false },
}, { turn: 0 });
assert.ok(g4.rawMoves(6, 6).some(([r, c]) => r === 6 && c === 7),
  'yellow queen SHOULD still be able to capture blue at (6,7)');
// Blue rook on the same column as the yellow king = real check.
const g5 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '6,7': { player: 'blue', type: 'rook', moved: false },
  '0,1': { player: 'red', type: 'king', moved: false },
}, { turn: 0 });
assert.ok(g5.inCheck('yellow'),
  'yellow king MUST be in check from a real enemy (blue rook on the same column)');

console.log('PASS: free-for-all — former teammates can capture and check each other; real enemies still can');