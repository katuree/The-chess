const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const landingPath = path.join(root, 'index.html');
const fourPlayerPath = path.join(root, 'four-player.html');
const normalLobbyPath = path.join(root, 'normal-lobby.html');
const normalPath = path.join(root, 'normal-chess.html');
const landingHtml = fs.readFileSync(landingPath, 'utf8');
const html = fs.readFileSync(fourPlayerPath, 'utf8');
const normalLobbyHtml = fs.readFileSync(normalLobbyPath, 'utf8');
const normalHtml = fs.readFileSync(normalPath, 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(landingHtml.includes('id="four-player-link"') && landingHtml.includes('./four-player-lobby.html'), 'Landing page should link to the 4 Player Chess lobby page');
assert(landingHtml.includes('id="normal-chess-link"') && landingHtml.includes('./normal-lobby.html'), 'Landing page should link to the Normal Chess lobby page');
assert(landingHtml.includes('Choose which chess webpage'), 'Site root should open a game choice page');
assert(!landingHtml.includes('firebase-config.js') && !landingHtml.includes('auth-guard.js'), 'Landing page should not load the removed auth guard');
assert(!html.includes('firebase-config.js') && !html.includes('auth-guard.js'), '4-player page should not load the removed auth guard');
assert(!normalHtml.includes('firebase-config.js') && !normalHtml.includes('auth-guard.js'), 'Normal chess page should not load the removed auth guard');
assert(!normalLobbyHtml.includes('firebase-config.js') && !normalLobbyHtml.includes('auth-guard.js'), 'Normal lobby page should not load the removed auth guard');
assert(!fs.existsSync(path.join(root, 'auth.html')), 'auth.html should be removed');
assert(!fs.existsSync(path.join(root, 'scripts', 'firebase-config.js')), 'scripts/firebase-config.js should be removed');
assert(!fs.existsSync(path.join(root, 'scripts', 'auth.js')), 'scripts/auth.js should be removed');
assert(!fs.existsSync(path.join(root, 'scripts', 'auth-guard.js')), 'scripts/auth-guard.js should be removed');
assert(html.includes('href="./index.html"') && html.includes('href="./normal-chess.html"'), '4-player chess page should link back to chooser and normal chess page');
assert(html.includes('id="lobby-screen"'), '4-player page should contain the waiting-room screen');
// The mode menu lives in four-player-lobby.html; four-player.html boots from URL params.
assert(!html.includes('lobby-host-btn') && !html.includes('lobby-join-open-btn') && !html.includes('lobby-local-btn') && !html.includes('lobby-join-btn') && !html.includes('lobby-room-code-input'), '4-player page should not contain the old lobby menu buttons');
assert(!html.includes('Host a Game') && !html.includes('Join a Game') && !html.includes('Play Locally'), '4-player page should not contain the old lobby menu labels');
assert(html.includes('id="lobby-host-panel"') && html.includes('id="lobby-guest-panel"') && html.includes('id="lobby-start-btn"'), '4-player page should keep the host/guest waiting-room panels with a host Start button');
assert(html.includes('id="lobby-guest-room-code"'), 'Guest waiting room should display the room code');
assert(html.includes("params.get('mode')") && html.includes("params.get('role')") && html.includes("params.get('room')"), '4-player page should boot from ?mode / ?room+?role URL params');
assert(html.includes("location.replace('./four-player-lobby.html')"), '4-player page with no params should go back to the lobby menu page');
assert(html.includes('Game already started'), 'Joins after Start should be refused');
assert(html.includes('id="lobby-back-link"') && html.includes('href="./four-player-lobby.html"'), 'Back to Lobby should link to four-player-lobby.html');
assert(!html.includes('four-player-mode-menu') && !html.includes('four-player-vs-ai-btn') && !html.includes('four-local-4-player-btn') && !html.includes('four-quick-match-btn') && !html.includes('four-room-btn'), '4-player chess should not contain the old mode menu');
assert(html.includes('id="four-player-game-screen"') && html.includes('class="game-container hidden"'), '4-player chess game screen should be hidden until the lobby starts the game');
assert(html.includes('lobbyHost') && html.includes('lobbyJoin') && html.includes('renderHostLobby') && html.includes('renderGuestLobby'), '4-player chess should have lobby host/join functions');
assert(!html.includes('Start Single Player') && !html.includes('Start Multiple Player'), '4-player chess mode menu should stay minimal with buttons only');
assert(html.includes('id="board"'), 'Missing #board element');
assert(html.includes('class Game'), 'Missing Game class');
assert(html.includes('window.FourHandedChess'), '4-player page should export its game API for tests');
assert(!html.includes('.yellow-zone { background: linear-gradient'), 'Board zones should not use player-colored yellow backgrounds');
assert(!html.includes('.green-zone { background: linear-gradient'), 'Board zones should not use player-colored green backgrounds');
assert(!html.includes('.red-zone { background: linear-gradient'), 'Board zones should not use player-colored red backgrounds');
assert(!html.includes('.blue-zone { background: linear-gradient'), 'Board zones should not use player-colored blue backgrounds');
assert(!html.includes("return 'green-zone'"), 'Squares near green pieces should use the normal chess pattern');
assert(!html.includes("return 'yellow-zone'"), 'Squares near yellow pieces should use the normal chess pattern');
assert(!html.includes("return 'red-zone'"), 'Squares near red pieces should use the normal chess pattern');
assert(!html.includes("return 'blue-zone'"), 'Squares near blue pieces should use the normal chess pattern');
assert(html.includes('background: transparent;'), 'Pieces should not have round/token backgrounds');
assert(html.includes('color: var(--piece-color);'), 'Piece silhouettes should be colored directly per player');
assert(html.includes('const ICONS ='), 'Reference-style pieces should use custom SVG icon shapes, not only font glyphs');
assert(html.includes('M192-32c66.3'), 'Reference-style pieces should use Font Awesome pawn silhouette path');
assert(html.includes('<svg class="piece-icon" viewBox="0 -32 ${i.w} ${i.h}"'), 'Reference-style pieces should render inline SVG icons');
assert(html.includes('piece.innerHTML=iconFor(p.type)'), 'Board pieces should render the SVG icon for each type');
assert(html.includes('id="fullscreen-btn"'), 'Missing full screen button');
assert(html.includes('requestFullscreen()'), 'Full screen button should call requestFullscreen');
assert(html.includes('.board-container:fullscreen'), 'Full screen layout should target only the board container');
assert(!html.includes('.game-container:fullscreen'), 'Full screen should not include the full game/header/sidebar container');
assert(html.includes('document.querySelector(\'.board-container\')'), 'Full screen button should open only the board container');
assert(html.includes('const AI_DELAY = 950'), 'AI turns should have a visible delay between each chance');
assert(html.includes('id="sound-btn"'), 'Missing sound effects toggle button');
assert(html.includes('function playSound'), 'Missing sound effects helper');
assert(html.includes('AudioContext||window.webkitAudioContext'), 'Sound effects should use browser WebAudio');
assert(html.includes('playSound(this.gameOver||this.checkmatePlayer'), 'Moves should trigger sound effects after game state updates');
assert(html.includes('id="lobby-start-btn"'), 'Missing host Start button');
assert(html.includes('id="lobby-guest-room-code"'), 'Missing guest room-code display');
assert(html.includes('PEERJS_CDN'), 'Room hosting should load PeerJS for WebRTC rooms');
assert(html.includes('function serializeGame()'), 'Room hosting should serialize the authoritative game state');
assert(html.includes('function broadcastState()'), 'Room hosting should broadcast host state to guests');
assert(html.includes("type:'move'"), 'Guests should send move messages to the host');
assert((html.match(/<script(?![^>]*\bsrc=)\b/g) || []).length === 1, 'Expected exactly one inline game script to avoid redeclaration bugs');
assert((html.match(/const TURN_ORDER/g) || []).length === 0, 'TURN_ORDER const should not be duplicated/redeclared');

const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
assert(scripts.length === 1, 'Expected one executable inline game script block');
const normalScripts = [...normalHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
const normalLobbyScripts = [...normalLobbyHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
assert(normalHtml.includes('id="normal-board"'), 'Normal chess page should have its own board');
assert(normalHtml.includes('[Normal Chess] boot ok'), 'Normal chess page should have boot marker');
// Two-page split: mode selection lives in normal-lobby.html; the game page
// boots from URL params and carries no mode menu of its own.
assert(!normalHtml.includes('id="normal-mode-menu"'), 'Normal chess page should not contain the old mode menu');
assert(!normalHtml.includes('normal-player-vs-ai-btn') && !normalHtml.includes('normal-local-pvp-btn') && !normalHtml.includes('normal-quick-match-btn') && !normalHtml.includes('normal-room-btn'), 'Normal chess page should not contain old mode-menu buttons');
assert(normalHtml.includes('id="normal-lobby-screen"') && normalHtml.includes('id="normal-lobby-host-panel"') && normalHtml.includes('id="normal-lobby-guest-panel"'), 'Normal chess page should have a host/guest waiting room');
assert(normalHtml.includes('class="game-container hidden"'), 'Normal chess board should stay hidden until the host presses Start');
assert(normalHtml.includes('White = host, Black = guest'), 'Waiting room should state White = host, Black = guest');
assert(normalHtml.includes('id="normal-lobby-start-btn"') && normalHtml.includes('normalHostStart'), 'Waiting room should have a host-only Start button');
assert(normalHtml.includes('id="normal-lobby-room-code"') && normalHtml.includes('id="normal-lobby-guest-room-code"'), 'Waiting room should display the room code on both sides');
assert(normalHtml.includes('id="back-to-lobby-link"') && normalHtml.includes('href="./normal-lobby.html"'), 'Normal chess page should have a Back to Lobby link');
assert(normalHtml.includes('function initFromUrl') && normalHtml.includes("params.get('mode')") && normalHtml.includes("params.get('room')") && normalHtml.includes("params.get('role')"), 'Normal chess page should boot from ?mode / ?room+?role URL params');
assert(normalHtml.includes('Waiting for opponent') && normalHtml.includes('moves are blocked until a guest connects'), 'Host should show a waiting status with moves blocked');
assert(normalHtml.includes('Date.now()+30000') && normalHtml.includes('30 seconds'), 'Guest should retry for 30 seconds before showing an error');
assert(!normalHtml.includes('start-game-btn'), 'Normal chess page should not contain the old mode-menu start button');
assert(normalHtml.includes('Game has not started yet'), 'Host should refuse guest moves before Start');
assert(normalHtml.includes('Game already started') && normalHtml.includes("type:'rejected'"), 'Normal chess should refuse guests that join after Start');
assert(normalHtml.includes('normalMyColor') && normalHtml.includes('canControlNormalColor'), 'Normal chess should keep the colour ownership rules');
assert(normalHtml.includes('normalOnlineReady'), 'Normal chess should gate moves on the connection being ready');
assert(normalHtml.includes('startNormalGame') && normalHtml.includes('chooseNormalAiMove') && normalHtml.includes('NORMAL_AI_DELAY'), 'Normal chess single player should include an AI opponent');
assert(normalHtml.includes('NORMAL_PEERJS_CDN') && normalHtml.includes('sendNormalMoveRequest'), 'Normal chess gameplay should load PeerJS and send move requests to the host');
assert(normalHtml.includes('class NormalChessGame'), 'Normal chess page should have a separate normal chess game engine');
assert(normalHtml.includes('background:#f0d9b5') && normalHtml.includes('background:#b58863'), 'Normal chess board should use cleaner classic tile colors');
assert(normalHtml.includes('data-label'), 'Normal chess board should show coordinate labels on edge tiles');
assert(normalHtml.includes('paint-order:stroke fill'), 'Normal chess pieces should have readable outlined silhouettes');
assert(normalScripts.length === 1, 'Expected one normal chess inline game script block');

// normal-lobby.html: mode chooser only — no board, no PeerJS.
assert(normalLobbyHtml.includes('id="normal-single-btn"') && normalLobbyHtml.includes('Single'), 'Normal lobby should offer a Single button');
assert(normalLobbyHtml.includes('id="normal-local-btn"') && normalLobbyHtml.includes('Local'), 'Normal lobby should offer a Local button');
assert(normalLobbyHtml.includes('id="normal-host-btn"') && normalLobbyHtml.includes('Host'), 'Normal lobby should offer a Host button');
assert(normalLobbyHtml.includes('id="normal-join-code-input"') && normalLobbyHtml.includes('id="normal-join-btn"'), 'Normal lobby should offer a Join room-code box');
assert(normalLobbyHtml.includes('?mode=single') && normalLobbyHtml.includes('?mode=local'), 'Normal lobby should navigate to normal-chess.html with ?mode params');
assert(normalLobbyHtml.includes('&role=host') && normalLobbyHtml.includes('&role=guest'), 'Normal lobby should navigate with ?room+role params');
assert(normalLobbyHtml.includes('href="./index.html"'), 'Normal lobby should link back to the game chooser');
assert(!normalLobbyHtml.includes('id="normal-board"'), 'Normal lobby should not contain a board');
assert(!normalLobbyHtml.includes('peerjs') && !normalLobbyHtml.includes('new Peer') && !normalLobbyHtml.includes('Peer('), 'Normal lobby should not load or use PeerJS');
assert(normalLobbyScripts.length === 1, 'Expected one normal lobby inline script block');

new vm.Script(scripts[0], { filename: 'four-player-inline-script.js' });
new vm.Script(normalScripts[0], { filename: 'normal-chess-inline-script.js' });
new vm.Script(normalLobbyScripts[0], { filename: 'normal-lobby-inline-script.js' });

function createFakeDocument() {
  const allSquares = [];
  const elements = new Map();
  function makeElement(id = '') {
    return {
      id,
      innerHTML: '',
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      title: '',
      disabled: false,
      value: '',
      children: [],
      classList: {
        add() {},
        remove() {},
        contains() { return false; }
      },
      appendChild(child) { this.children.push(child); if (child.className && child.className.includes('square')) allSquares.push(child); },
      addEventListener() {}
    };
  }
  return {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement(id));
      return elements.get(id);
    },
    createElement(tag) { return makeElement(tag); },
    addEventListener() {},
    querySelectorAll(selector) { return selector === '.square' ? allSquares : []; }
  };
}

function loadGameForBehaviorTests() {
  const sandbox = {
    console: { log() {}, error() {}, warn() {} },
    setTimeout(fn) { fn(); return 0; },
    document: createFakeDocument(),
    window: {},
    location: { search: '', replace(url) { this.replaced = url; } },
    navigator: { clipboard: { writeText() {} } },
    URLSearchParams
  };
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(scripts[0], sandbox, { filename: 'index-inline-script.js' });
  return sandbox.window.FourHandedChess;
}

function assertCheckmatedPlayerIsEliminatedWithoutStoppingGame() {
  const { Game } = loadGameForBehaviorTests();
  const game = new Game();
  game.board = Array.from({ length: 14 }, () => Array(14).fill(null));
  game.turn = 1; // red to move/check-state target
  game.set(7, 7, { player: 'red', type: 'king', moved: false });
  game.set(7, 6, { player: 'yellow', type: 'queen', moved: false });
  game.set(8, 6, { player: 'yellow', type: 'queen', moved: false });
  game.set(8, 7, { player: 'yellow', type: 'queen', moved: false });
  game.set(8, 8, { player: 'yellow', type: 'queen', moved: false });
  game.set(7, 8, { player: 'yellow', type: 'queen', moved: false });
  game.set(6, 8, { player: 'yellow', type: 'queen', moved: false });
  game.set(6, 7, { player: 'yellow', type: 'queen', moved: false });
  game.set(6, 6, { player: 'yellow', type: 'queen', moved: false });

  assert(game.inCheck('red'), 'Regression setup must put red in check');
  assert(game.legalMovesFor('red').length === 0, 'Regression setup must be red checkmate');
  game.updateCheckState();

  assert(!game.gameOver, 'One checkmate should not stop the whole 4-player game');
  assert(game.eliminated && game.eliminated.has('red'), 'Checkmated player should be marked eliminated/disqualified');
  assert(game.current === 'green', 'Turn should skip the eliminated red player and continue with green');
}

assertCheckmatedPlayerIsEliminatedWithoutStoppingGame();

function assertHostAiMovesUncontrolledColours(){
  const app = loadGameForBehaviorTests();
  const sync = app.sync;
  // Host-authoritative room where only red has a human player: the host AI
  // must move every uncontrolled colour (yellow moves first, then the chain
  // stops at the human-controlled red seat).
  sync.setNetworkRole('host');
  sync.setGameMode('room');
  sync.setLobbyPlayers([{ color: 'red', peerId: 'p-red' }]);
  const beforeLog = app.game.log.length;
  sync.hostAiTurn();
  assert(app.game.log.length > beforeLog, 'Host AI should move an uncontrolled colour');
  assert(app.game.current === 'red', 'AI chain should stop at the human-controlled red seat, got: ' + app.game.current);
}

assertHostAiMovesUncontrolledColours();

function assertRoomStateSerializationRoundTrip(){
  const app = loadGameForBehaviorTests();
  const state = app.serializeGame();
  assert(state.board && state.board.length === 14, 'Room state should include the board');
  app.game.eliminated.add('red');
  app.applyRemoteState({...state, eliminated:['blue'], turn:3});
  assert(app.game.current === 'blue', 'Remote room state should update current turn');
  assert(app.game.eliminated.has('blue'), 'Remote room state should restore eliminated players');
}

assertRoomStateSerializationRoundTrip();

const requiredSnippets = [
  'const PLAYERS',
  'const SYMBOLS',
  'class Game',
  'setup(){',
  'function render',
  'document.getElementById(\'board\')',
  'className=`square',
  'castleInfo',
  'castle:true',
  "text:'O-O'",
  'kingTo',
  'rookTo',
  'travel<=2',
  'updateCheckState',
  'inCheck(player)',
  'legalMovesFor(player)',
  'checkmatePlayer',
  'eliminated=new Set()',
  'advanceTurn()',
  'eliminated-piece',
  'const ICONS =',
  'iconFor(type)',
  'piece.innerHTML=iconFor(p.type)',
  'captured-piece piece-${p.player}',
  'toggleFullscreen()',
  'fullscreenchange',
  'game-mode-select',
  'human-player-select',
  'chooseAiMove(player)',
  'performAiTurn()',
  'isSinglePlayer()',
  'AI_DELAY',
  'sound-btn',
  'playSound(kind',
  'toggleSound()',
  'unlockAudio()',
  'AudioContext',
  'lobby-start-btn',
  'lobby-guest-room-code',
  'lobby-copy-btn',
  'PEERJS_CDN',
  'serializeGame()',
  'applyRemoteState',
  'lobbyHost',
  'lobbyJoin',
  'broadcastState()',
  "type:'move'",
  'disqualified',
  'status-check',
  'status-mate',
  'pendingPromotion={fr,fc,tr,tc}',
  "promo?'=",
  'showPromotion()'
];
for (const snippet of requiredSnippets) {
  assert(scripts[0].includes(snippet), `Missing script snippet: ${snippet}`);
}

console.log('Static verification passed: index.html, four-player.html, normal-lobby.html and normal-chess.html each have one valid script, boot marker, board (where applicable), and no duplicate top-level TURN_ORDER const.');
