// Fix 3 test: en passant must move the capturing pawn DIAGONALLY to the
// skipped square and remove the enemy pawn at the landing square. Undo must
// restore both pawns. The capture must be refused if it leaves the king in
// check, and the right expires after the capturing side's next turn.
const assert = require('assert');
const { gameWith } = require('./rules-harness.js');

// PLAYERS = ['yellow','red','green','blue'] -> turn indices 0,1,2,3.
// TEAMS: yellow+red vs green+blue (enemies across teams).
// Board is 14x14; playable area varies by row/col (see isPlayable in four-player.html).

// Helper: all four kings on playable squares so inCheck() doesn't trivially return true.
const KINGS = {
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '0,4':  { player: 'red',    type: 'king', moved: false },
  '0,6':  { player: 'green',  type: 'king', moved: false },
  '6,0':  { player: 'blue',   type: 'king', moved: false },
};

// --- 1. Vertical double move (yellow), captured by a blue pawn. ---
// Yellow pawn double-moves (12,5) -> (10,5), skipping (11,5).
// Blue pawn at (10,4) sits beside the landing square and captures en passant
// by moving diagonally to the skipped square (11,5), removing yellow at (10,5).
function epVertical() {
  return gameWith({
    ...KINGS,
    '10,5': { player: 'yellow', type: 'pawn', moved: true, travel: 1 },
    '10,4': { player: 'blue',   type: 'pawn', moved: false, travel: 0 },
  }, { turn: 3, lastPawnMove: { type: 'pawn', from: [12, 5], to: [10, 5] } });
}

const g1 = epVertical();
const vMoves = g1.rawMoves(10, 4);
assert.ok(vMoves.some(([r, c]) => r === 11 && c === 5),
  'blue pawn must be offered en passant onto the skipped square (11,5); got ' + JSON.stringify(vMoves));
assert.ok(!vMoves.some(([r, c]) => r === 10 && c === 5),
  'en passant target must NOT be the occupied landing square (10,5)');

// The old sideways capture (moving to the landing square) must be refused.
assert.strictEqual(g1.move(10, 4, 10, 5), false,
  'the old sideways capture onto the landing square (10,5) must be refused');

// Execute the correct diagonal capture.
const g2 = epVertical();
assert.ok(g2.move(10, 4, 11, 5), 'the en passant move must be accepted');
const landed = g2.piece(11, 5);
assert.ok(landed && landed.player === 'blue' && landed.type === 'pawn',
  'blue pawn must land on the skipped square (11,5)');
assert.strictEqual(g2.piece(10, 5), null,
  'the yellow pawn at the landing square (10,5) must be removed');
assert.ok(g2.captured.some(p => p.player === 'yellow' && p.type === 'pawn'),
  'the captured yellow pawn must be added to the captured list');

// Undo restores both pawns and clears the skipped square.
assert.ok(g2.undo(), 'undo must succeed');
assert.ok(g2.piece(10, 5) && g2.piece(10, 5).player === 'yellow',
  'undo must restore the yellow pawn at (10,5)');
assert.ok(g2.piece(10, 4) && g2.piece(10, 4).player === 'blue',
  'undo must restore the blue capturing pawn at (10,4)');
assert.strictEqual(g2.piece(11, 5), null, 'undo must clear the skipped square');
assert.ok(!g2.captured.some(p => p.player === 'yellow' && p.type === 'pawn'),
  'undo must remove the yellow pawn from the captured list');

// --- 2. Horizontal double move (red), captured by a green pawn. ---
// Red pawn double-moves (5,12) -> (5,10), skipping (5,11).
// Green pawn at (4,10) captures en passant to (5,11), removing red at (5,10).
function epHorizontal() {
  return gameWith({
    ...KINGS,
    '6,0': { player: 'blue', type: 'king', moved: false },
    '5,10': { player: 'red',   type: 'pawn', moved: true, travel: 1 },
    '4,10': { player: 'green', type: 'pawn', moved: false, travel: 0 },
  }, { turn: 2, lastPawnMove: { type: 'pawn', from: [5, 12], to: [5, 10] } });
}

const g3 = epHorizontal();
const hMoves = g3.rawMoves(4, 10);
assert.ok(hMoves.some(([r, c]) => r === 5 && c === 11),
  'green pawn must be offered en passant onto the skipped square (5,11); got ' + JSON.stringify(hMoves));
assert.ok(g3.move(4, 10, 5, 11), 'horizontal en passant move must be accepted');
assert.strictEqual(g3.piece(5, 10), null, 'the red pawn at the landing square must be removed');
assert.ok(g3.piece(5, 11) && g3.piece(5, 11).player === 'green',
  'green pawn must land on the skipped square (5,11)');

// Undo restores.
assert.ok(g3.undo(), 'undo must succeed');
assert.ok(g3.piece(5, 10) && g3.piece(5, 10).player === 'red', 'undo restores red pawn at (5,10)');
assert.ok(g3.piece(4, 10) && g3.piece(4, 10).player === 'green', 'undo restores green pawn at (4,10)');
assert.strictEqual(g3.piece(5, 11), null, 'undo clears the skipped square');

// --- 3. Teammates cannot be captured en passant. ---
// Blue pawn double-moves; another blue pawn beside the landing must NOT capture.
const g4 = gameWith({
  ...KINGS,
  '10,5': { player: 'blue', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue', type: 'pawn', moved: false, travel: 0 },
}, { turn: 3, lastPawnMove: { type: 'pawn', from: [12, 5], to: [10, 5] } });
assert.ok(!g4.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'a pawn must not capture its own teammate en passant');

// --- 4. Capture refused if it leaves the king in check. ---
// Blue king at (10,0); yellow rook at (10,6); blue pawn at (10,4) blocks the line.
// Yellow double-moves (12,5)->(10,5). If blue captures en passant to (11,5),
// the pawn leaves (10,4), exposing the blue king to the yellow rook. Must be refused.
const g5 = gameWith({
  '13,7': { player: 'yellow', type: 'king', moved: false },
  '0,4':  { player: 'red',    type: 'king', moved: false },
  '0,6':  { player: 'green',  type: 'king', moved: false },
  '10,0': { player: 'blue',   type: 'king', moved: false },
  '10,5': { player: 'yellow', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue',   type: 'pawn', moved: false, travel: 0 },
  '10,6': { player: 'yellow', type: 'rook', moved: false },
}, { turn: 3, lastPawnMove: { type: 'pawn', from: [12, 5], to: [10, 5] } });
assert.ok(!g5.inCheck('blue'), 'blue should not be in check before the EP attempt');
assert.ok(g5.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP should be offered as a candidate');
assert.ok(!g5.moves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP must not be a legal move when it exposes the king');
assert.strictEqual(g5.move(10, 4, 11, 5), false,
  'EP capture that exposes the king must be refused');

// --- 5. Right expires after the capturing side's next turn, even if other players move pawns. ---
// Yellow double-moves (12,5)->(10,5). Red then makes a pawn move. Now it's
// green's turn, then blue's. Blue's EP right should be gone because lastPawnMove
// is no longer a double move.
const g6 = gameWith({
  ...KINGS,
  '10,5': { player: 'yellow', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue',   type: 'pawn', moved: false, travel: 0 },
  '6,5':  { player: 'red',    type: 'pawn', moved: false, travel: 0 },
}, { turn: 1, lastPawnMove: { type: 'pawn', from: [12, 5], to: [10, 5] } });
// Blue could capture EP right now (if it were blue's turn), but it's red's turn.
assert.ok(g6.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP is offered while lastPawnMove is still the double move');
// Red moves a pawn (not a double move).
assert.ok(g6.move(6, 5, 6, 4), 'red pawn move must succeed');
// Now lastPawnMove is red's single move, not a double. Blue's EP right is gone.
assert.ok(!g6.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP right must expire after another player moves (lastPawnMove is no longer a double move)');

console.log('PASS: en passant — diagonal to skipped square, removes enemy pawn, sideways refused, teammates refused, vertical+horizontal, undo restores, check-refusal, expiry');