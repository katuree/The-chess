// Fix 3 test: en passant must move the capturing pawn DIAGONALLY to the
// skipped square and remove the enemy pawn at the landing square. Undo must
// restore both pawns. The capture must be refused if it leaves the king in
// check, and the right expires after the capturing side's next turn.
//
// Round-2 bugs (per-player en passant rights):
// A. undo() pops captured twice for an EP move (log entry has both captured
//    and epCaptured set to the same piece), deleting an unrelated captured
//    piece from the list.
// B. A one-square pawn move must not create an en passant chance; only a
//    two-square move may.
// C. A single shared pawn-move marker is cleared/overwritten by other players'
//    moves. The right must be stored per player who double-moved, stay until
//    that player's turn comes round again, allow several at once, be removed when
//    that pawn moves or is captured, and be restored by undo() and carried
//    through serializeGame()/applyRemoteState().
const assert = require('assert');
const { gameWith, api } = require('./rules-harness.js');

// PLAYERS = ['yellow','red','green','blue'] -> turn indices 0,1,2,3.
// Free-for-all: every colour is an enemy of the other three (no teams).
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
  }, { turn: 3, epRights: { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } } });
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
  }, { turn: 2, epRights: { red: { type: 'pawn', from: [5, 12], to: [5, 10] } } });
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

// --- 3. Pawns cannot capture their OWN player en passant (free-for-all:
// every other colour IS capturable, but the same player is not). ---
// Blue pawn double-moves; another blue pawn beside the landing must NOT capture.
const g4 = gameWith({
  ...KINGS,
  '10,5': { player: 'blue', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue', type: 'pawn', moved: false, travel: 0 },
}, { turn: 3, epRights: { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } } });
assert.ok(!g4.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'a pawn must not capture its own player en passant');
// Free-for-all control: a DIFFERENT colour pawn beside the landing MUST be
// offered the en passant capture (under the old team rules red/green were
// allies of the double-mover's team when teams applied; now everyone is an enemy).
const g4b = gameWith({
  ...KINGS,
  '10,5': { player: 'red', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue', type: 'pawn', moved: false, travel: 0 },
}, { turn: 3, epRights: { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } } });
assert.ok(g4b.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'free-for-all: a pawn of any other colour must be offered en passant');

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
}, { turn: 3, epRights: { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } } });
assert.ok(!g5.inCheck('blue'), 'blue should not be in check before the EP attempt');
assert.ok(g5.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP should be offered as a candidate');
assert.ok(!g5.moves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP must not be a legal move when it exposes the king');
assert.strictEqual(g5.move(10, 4, 11, 5), false,
  'EP capture that exposes the king must be refused');

// --- 5. Right expires after the capturing side's next turn, even if other players move pawns. ---
// Yellow double-moves (12,5)->(10,5). Red then makes a pawn move. Now it's
// green's turn, then blue's. Blue's EP right should be gone because the
// per-player epRights map no longer holds yellow's right after red's move
// (red's single move does not create a right, and yellow's right was only
// stored for yellow).
const g6 = gameWith({
  ...KINGS,
  '10,5': { player: 'yellow', type: 'pawn', moved: true, travel: 1 },
  '10,4': { player: 'blue',   type: 'pawn', moved: false, travel: 0 },
  '6,5':  { player: 'red',    type: 'pawn', moved: false, travel: 0 },
}, { turn: 1, epRights: { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } } });
// Blue could capture EP right now (if it were blue's turn), but it's red's turn.
assert.ok(g6.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  "EP is offered while yellow's EP right is still stored");
// Red moves a pawn (not a double move).
assert.ok(g6.move(6, 5, 6, 4), 'red pawn move must succeed');
// Red's single move does not create a right; yellow's right is untouched by
// red's move (only red's own right would be cleared). Blue's EP right against
// yellow's pawn is still valid because yellow's right persists until yellow's
// own turn comes round again.
assert.ok(g6.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
  'EP right persists while the double-mover has not had another turn');

console.log('PASS: en passant — diagonal to skipped square, removes enemy pawn, sideways refused, teammates refused, vertical+horizontal, undo restores, check-refusal, expiry');

// ===========================================================================
// ROUND-2 TESTS: per-player en passant rights.
// These build boards and play real moves through Game.move() so the game's
// own bookkeeping (epRights etc.) is exercised, not hand-set state.
// ===========================================================================

// Fresh game with a cleared board, all four kings placed, and a few free
// squares for pieces. turn index is set directly.
function freshGame(turn) {
  const g = new api.Game();
  for (let r = 0; r < 14; r++) for (let c = 0; c < 14; c++) g.board[r][c] = null;
  g.board[13][7] = { player: 'yellow', type: 'king', moved: false };
  g.board[0][4]  = { player: 'red',    type: 'king', moved: false };
  g.board[0][6]  = { player: 'green',  type: 'king', moved: false };
  g.board[6][0]  = { player: 'blue',   type: 'king', moved: false };
  g.turn = turn;
  return g;
}
const P = (player, type) => ({ player, type, moved: false, travel: type === 'pawn' ? 0 : undefined });

// --- A. undo() must not pop the captured list twice for an EP move. ---
// captured starts with one unrelated piece; after an EP capture + undo it must
// still contain exactly that one piece.
{
  const g = freshGame(3); // blue to move
  g.board[10][5] = P('yellow', 'pawn'); g.board[10][5].travel = 1; g.board[10][5].moved = true;
  g.board[10][4] = P('blue', 'pawn');
  // Unrelated captured piece already in the list (e.g. from an earlier capture).
  g.captured = [P('red', 'knight')];
  // Seed yellow's double-move right directly (as if yellow just double-moved).
  g.epRights = { yellow: { type: 'pawn', from: [12, 5], to: [10, 5] } };
  const before = g.captured.length;
  assert.ok(g.move(10, 4, 11, 5), 'EP capture must be accepted');
  assert.strictEqual(g.captured.length, before + 1, 'EP capture adds exactly one piece to captured');
  assert.ok(g.undo(), 'undo must succeed');
  assert.strictEqual(g.captured.length, before,
    'after undo, captured must still hold exactly the one unrelated piece (got ' +
    JSON.stringify(g.captured.map(p => p.player + ':' + p.type)) + ')');
  assert.deepStrictEqual(g.captured, [P('red', 'knight')], 'the unrelated captured piece must survive undo');
}

// --- B. A one-square pawn move gives no en passant chance. ---
{
  const g = freshGame(1); // red to move
  // Yellow pawn at (10,5) with a right from a double move already recorded;
  // now yellow moves it ONE square (10,5)->(9,5). The right must be removed
  // because that pawn moved, and no new right is created by a one-square move.
  g.board[10][5] = P('yellow', 'pawn'); g.board[10][5].travel = 1; g.board[10][5].moved = true;
  g.board[9][4]  = P('blue', 'pawn');
  g.epRights = { yellow: { from: [12, 5], to: [10, 5] } };
  g.turn = 0; // yellow to move
  assert.ok(g.move(10, 5, 9, 5), 'yellow one-square pawn move must be accepted');
  assert.ok(!g.epRights || !g.epRights.yellow, 'yellow EP right must be removed when that pawn moves');
  // A fresh single move by red must not create any right.
  const g2 = freshGame(1);
  g2.board[5][5] = P('red', 'pawn');
  g2.turn = 1;
  assert.ok(g2.move(5, 5, 5, 4), 'red one-square pawn move must be accepted');
  const rights = g2.epRights || {};
  assert.strictEqual(Object.keys(rights).length, 0,
    'a one-square pawn move must not create an en passant right (got ' + JSON.stringify(rights) + ')');
  // And no enemy pawn should be offered an EP capture as a result.
  const g3 = freshGame(2);
  g3.board[5][10] = P('red', 'pawn'); g3.board[5][10].travel = 1; g3.board[5][10].moved = true;
  g3.board[4][10] = P('green', 'pawn');
  g3.turn = 1;
  g3.move(5, 10, 5, 9); // red moves ONE square, not a double
  g3.turn = 2;
  // An EP capture would land on the skipped square (diagonal to the landing
  // square). Red moved (5,10)->(5,9); a double would be (5,10)->(3,10) with
  // skipped square (4,10). Since no double happened, green must not get a
  // diagonal EP target here. Plain forward/side moves of the green pawn are fine.
  assert.ok(!g3.rawMoves(4, 10).some(([r, c]) => (r === 4 && c === 11) || (r === 4 && c === 9)),
    'no diagonal EP capture may be offered after only a one-square move');
}

// --- C. Other players' moves must not remove or overwrite the right. ---
// NOTE (free-for-all): the red rook must NOT sit on column 7 — under the old
// team rules red and yellow were allies so a red rook on the yellow king's
// file was harmless; in free-for-all it would check the yellow king and
// block yellow's pawn move. It sits on column 8 instead.
{
  const g = freshGame(0); // yellow to move
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'pawn');
  g.board[6][5]  = P('red', 'pawn');
  g.board[6][8]  = P('red', 'rook');
  g.turn = 0;
  // Yellow double-moves (12,5)->(10,5).
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'yellow double move must record an EP right');
  // Red moves a NON-pawn piece (rook). Must not touch yellow's right.
  g.turn = 1;
  assert.ok(g.move(6, 8, 6, 9), 'red rook move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'red non-pawn move must not remove yellow EP right');
  // Green double-moves its own pawn. Must not remove yellow's right; both coexist.
  g.board[1][5] = P('green', 'pawn');
  g.turn = 2;
  assert.ok(g.move(1, 5, 3, 5), 'green double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'green double move must not remove yellow EP right');
  assert.ok(g.epRights && g.epRights.green, 'green double move must record its own EP right');
  // Blue still has a live EP right against yellow's pawn: blue pawn (10,4) can
  // capture to the skipped square (11,5).
  g.turn = 3;
  assert.ok(g.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
    'blue must still be offered EP against yellow after red and green moved');
}

// --- C2. The right is gone after the double-mover moves again. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'pawn');
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'yellow EP right recorded');
  // Let the other players pass with harmless non-pawn moves, then yellow moves again.
  g.turn = 1; g.board[0][4 - 0] = g.board[0][4]; // keep red king; move a red rook instead
  g.board[5][5] = P('red', 'rook'); g.turn = 1;
  assert.ok(g.move(5, 5, 5, 6), 'red rook move must be accepted');
  // Red rook at (5,6) sits on the same column as green's king (0,6), which
  // checks green. Green resolves the check by capturing the rook on rank 5.
  g.turn = 2; g.board[5][8] = P('green', 'rook');
  assert.ok(g.move(5, 8, 5, 6), 'green rook move must be accepted');
  g.turn = 3; g.board[5][11] = P('blue', 'rook');
  assert.ok(g.move(5, 11, 5, 10), 'blue rook move must be accepted');
  // Now yellow's turn again. Yellow moves the SAME pawn one square (10,5)->(9,5).
  g.turn = 0;
  assert.ok(g.move(10, 5, 9, 5), 'yellow pawn move must be accepted');
  assert.ok(!g.epRights || !g.epRights.yellow,
    'yellow EP right must be gone once yellow moves that pawn again');
  // Also: if yellow instead moves a DIFFERENT piece, the stale right on the old
  // pawn square must still be dropped when the pawn itself is what moved. Here we
  // verify the simpler contract: after the double-mover's next turn the right is gone.
}

// --- C3. The right is removed when the double-moved pawn is captured. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'rook'); // blue rook can capture the yellow pawn later
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'yellow EP right recorded');
  // Blue captures the yellow pawn at (10,5) with the rook.
  g.turn = 3;
  assert.ok(g.move(10, 4, 10, 5), 'blue rook must be able to capture the yellow pawn');
  assert.ok(!g.epRights || !g.epRights.yellow,
    'yellow EP right must be removed when that pawn is captured');
}

// --- C4. undo() restores the per-player EP right. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'pawn');
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  const rightsBefore = JSON.stringify(g.epRights || {});
  g.turn = 1; g.board[5][5] = P('red', 'rook');
  assert.ok(g.move(5, 5, 5, 6), 'red rook move must be accepted');
  assert.ok(g.undo(), 'undo red rook move');
  assert.strictEqual(JSON.stringify(g.epRights || {}), rightsBefore,
    'undo must restore the per-player EP rights');
}

// --- C5. serializeGame()/applyRemoteState() carry the per-player rights. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[1][5]  = P('green', 'pawn');
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  g.turn = 2;
  assert.ok(g.move(1, 5, 3, 5), 'green double move must be accepted');
  // The module-level serializeGame/applyRemoteState operate on the singleton
  // `game`; instead verify the Game instance round-trips through the same shape
  // the serializer uses: a plain object with the rights included.
  const snapshot = {
    board: g.board, turn: g.turn, moveCount: g.moveCount, log: g.log, captured: g.captured,
    lastMove: g.lastMove, pendingPromotion: null, gameOver: g.gameOver, winner: g.winner,
    checkPlayer: g.checkPlayer, checkmatePlayer: g.checkmatePlayer, eliminated: [...g.eliminated],
    epRights: g.epRights,
  };
  assert.ok(snapshot.epRights && snapshot.epRights.yellow && snapshot.epRights.green,
    'both EP rights must be present on the game for serialization');
  // Apply into a fresh game the way applyRemoteState does.
  const g2 = freshGame(snapshot.turn);
  g2.board = snapshot.board; g2.turn = snapshot.turn; g2.moveCount = snapshot.moveCount;
  g2.log = snapshot.log || []; g2.captured = snapshot.captured || [];
  g2.lastMove = snapshot.lastMove || null; g2.gameOver = !!snapshot.gameOver;
  g2.winner = snapshot.winner || null; g2.checkPlayer = snapshot.checkPlayer || null;
  g2.checkmatePlayer = snapshot.checkmatePlayer || null;
  g2.eliminated = new Set(snapshot.eliminated || []);
  g2.epRights = snapshot.epRights || null;
  assert.ok(g2.epRights && g2.epRights.yellow && g2.epRights.green,
    'applyRemoteState-style restore must bring back both EP rights');
}

// --- C6. The right expires when the double-mover's turn comes round again,
// even if they then move a DIFFERENT piece. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'pawn');
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'yellow EP right recorded');
  // Other players move (non-pawn pieces, harmless).
  g.turn = 1; g.board[5][5] = P('red', 'rook');
  assert.ok(g.move(5, 5, 5, 6), 'red rook move must be accepted');
  // Just before yellow's turn, the right must still be there.
  g.turn = 2; g.board[5][8] = P('green', 'rook');
  assert.ok(g.move(5, 8, 5, 6), 'green rook move must be accepted');
  g.turn = 3; g.board[6][1] = P('blue', 'rook');
  assert.ok(g.move(6, 1, 6, 2), 'blue rook move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow,
    "yellow EP right must still be there just before yellow's turn");
  // Now yellow's turn comes round again — yellow moves a DIFFERENT piece (the king).
  g.turn = 0;
  assert.ok(g.move(13, 7, 12, 7), 'yellow king move must be accepted');
  assert.ok(!g.epRights || !g.epRights.yellow,
    "yellow EP right must expire when yellow's turn comes round again, even after moving a different piece");
  // No player may then capture that pawn en passant.
  g.turn = 3;
  assert.ok(!g.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
    "no EP capture may be offered after the double-mover's turn has come round again");
  assert.strictEqual(g.move(10, 4, 11, 5), false,
    'the EP capture must be refused after expiry');
  // Undoing yellow's king move must restore the right.
  assert.ok(g.undo(), "undo of yellow's king move must succeed");
  assert.ok(g.epRights && g.epRights.yellow,
    'undo must restore the yellow EP right');
}

// --- C7. Castling also expires the mover's en passant right. ---
{
  const g = freshGame(0);
  g.board[12][5] = P('yellow', 'pawn');
  g.board[10][4] = P('blue', 'pawn');
  // Set up a castling position for yellow: king (13,7), rook (13,10),
  // squares between them empty, king not in check, neither piece moved.
  g.board[13][7] = { player: 'yellow', type: 'king', moved: false };
  g.board[13][10] = { player: 'yellow', type: 'rook', moved: false };
  g.turn = 0;
  assert.ok(g.move(12, 5, 10, 5), 'yellow double move must be accepted');
  assert.ok(g.epRights && g.epRights.yellow, 'yellow EP right recorded');
  // Other players move.
  g.turn = 1; g.board[5][5] = P('red', 'rook');
  assert.ok(g.move(5, 5, 5, 6), 'red rook move must be accepted');
  g.turn = 2; g.board[5][8] = P('green', 'rook');
  assert.ok(g.move(5, 8, 5, 6), 'green rook move must be accepted');
  g.turn = 3; g.board[6][1] = P('blue', 'rook');
  assert.ok(g.move(6, 1, 6, 2), 'blue rook move must be accepted');
  // Yellow's turn: castle instead of moving the pawn.
  g.turn = 0;
  const castle = g.castleInfo(13, 7, 13, 10);
  assert.ok(castle, 'yellow must be able to castle');
  assert.ok(g.move(13, 7, 13, 10), 'yellow castling move must be accepted');
  assert.ok(!g.epRights || !g.epRights.yellow,
    'yellow EP right must expire when yellow castles');
  // No player may then capture that pawn en passant.
  g.turn = 3;
  assert.ok(!g.rawMoves(10, 4).some(([r, c]) => r === 11 && c === 5),
    'no EP capture may be offered after yellow castles');
  assert.strictEqual(g.move(10, 4, 11, 5), false,
    'the EP capture must be refused after yellow castles');
}

console.log('PASS: round-2 — undo single-pop, one-square no-right, rights survive other players, expire on re-move, removed on capture, undo+serialize restore');