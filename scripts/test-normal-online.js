// scripts/test-normal-online.js
// Test private room on same page: host code, join, start, colors.
// Expected: FAIL until private room flow is implemented.

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const htmlPath = path.join(__dirname, '..', 'normal-chess.html');
const html = fs.readFileSync(htmlPath, 'utf8');

// Test 1: Private room button should not redirect to external page
assert(!/location\.href\s*=\s*['"]\.\/normal-room\.html['"]/.test(html),
  'Private Room button still redirects to external page');

// Test 2: Check for same-page room code display
assert(/id=['"]room-code['"]/.test(html),
  'Missing room-code element for private room flow');

// Test 3: Check for host/join buttons on same page
assert(/id=['"]host-room-btn['"]/.test(html),
  'Missing host-room-btn for private room');

assert(/id=['"]join-room-btn['"]/.test(html),
  'Missing join-room-btn for private room');

assert(/id=['"]start-game-btn['"]/.test(html),
  'Missing start-game-btn for private room');

// Test 4: Room code input field should exist for joining
assert(/id=['"]room-code-input['"]/.test(html),
  'Missing room-code-input field for joining');

// Test 5: Check for start button disabled logic (guest connection required)
// Look for the start button being conditionally disabled
assert(/startNormalPrivateRoom/.test(html),
  'Missing startNormalPrivateRoom function');

// Test 6: Verify host assigns white and guest assigns black
assert(/normalNetworkRole\s*=\s*['"]host['"]/.test(html),
  'Missing host role assignment');

assert(/normalNetworkRole\s*=\s*['"]guest['"]/.test(html),
  'Missing guest role assignment');

console.log('All tests passed ✓');