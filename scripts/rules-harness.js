// Test harness: loads the real inline <script> from four-player.html and
// exposes the Game class + helpers for Node-based rule tests.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'four-player.html'), 'utf8');

// Extract the single inline <script> block from four-player.html.
const match = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
if (!match) throw new Error('No inline <script> found in four-player.html');
const script = match[1];

// Minimal browser stubs so the IIFE can run in Node.
const noopEl = () => ({
  addEventListener() {}, appendChild() {}, removeChild() {},
  classList: { add() {}, remove() {}, contains: () => false },
  style: {}, dataset: {}, innerHTML: '', textContent: '', title: '',
  children: [], querySelector: () => null,
});
const documentStub = {
  getElementById: () => noopEl(),
  createElement: () => noopEl(),
  querySelector: () => null,
  addEventListener() {},
  head: { appendChild() {} },
};
const windowStub = {
  addEventListener() {},
  location: { search: '', href: '', replace(url) { this.replaced = url; } },
  AudioContext: undefined,
  webkitAudioContext: undefined,
  Peer: undefined,
  URLSearchParams,
};

// Evaluate the real game script inside a VM with stubs, then reach the
// Game class through the window.FourHandedChess export the script sets.
const vm = require('vm');
const sandbox = {
  window: windowStub,
  document: documentStub,
  location: windowStub.location,
  URLSearchParams,
  setTimeout, clearTimeout, setInterval, clearInterval,
  console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);

const api = sandbox.window.FourHandedChess;
if (!api || !api.Game) throw new Error('four-player.html did not export FourHandedChess.Game');

// Helper: build a game and set an arbitrary board.
// squares: { 'r,c': {player, type, moved?, travel?} }
function gameWith(squares, opts = {}) {
  const g = new api.Game();
  for (let r = 0; r < 14; r++) for (let c = 0; c < 14; c++) g.board[r][c] = null;
  for (const key of Object.keys(squares)) {
    const [r, c] = key.split(',').map(Number);
    g.board[r][c] = squares[key];
  }
  if (opts.turn !== undefined) g.turn = opts.turn;
  if (opts.eliminated) g.eliminated = new Set(opts.eliminated);
  if (opts.epRights) g.epRights = JSON.parse(JSON.stringify(opts.epRights));
  return g;
}

module.exports = { api, gameWith };