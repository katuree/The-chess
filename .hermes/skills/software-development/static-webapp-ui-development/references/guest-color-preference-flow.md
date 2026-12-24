# Guest Color Preference Flow for 4-Player Chess

When a guest picks a color in the lobby, the game page must respect it:

## Flow

1. **Lobby (guest)**: Enter room code → pick color → click "Ready" → navigate to `four-player.html?role=guest&room=CODE&color=chosenColor`
2. **Game page (guest)**: Read `color` from URL params → connect via PeerJS → send `{type:'request-color', color: preferredColor}` to host
3. **Game page (host)**: On guest connection, check `conn._preferredColor` — if that color is still available, assign it; otherwise auto-assign the first available color

## Implementation Details

### Guest side (startOnlineGuest):
```js
const urlParams = new URLSearchParams(location.search);
const preferredColor = urlParams.get('color');
roomConn.on('open', () => {
  if (preferredColor) {
    roomConn.send({ type: 'request-color', color: preferredColor });
  }
  roomConn.send({ type: 'request-state' });
});
```

### Host side (roomPeer.on('connection')):
```js
conn.on('data', (msg) => {
  if (msg?.type === 'request-color') {
    conn._preferredColor = msg.color;
    return;
  }
  // ... other handlers
});

conn.on('open', () => {
  const available = PLAYERS.filter(c => !roomColorAssignments[c]);
  let chosenColor = null;
  if (available.includes(conn._preferredColor)) {
    chosenColor = conn._preferredColor;
  } else {
    chosenColor = available[0];
  }
  roomPlayers[conn.peer] = chosenColor;
  roomColorAssignments[chosenColor] = true;
  conn.send({ type: 'state', state: serializeGame() });
  conn.send({ type: 'color-assignments', ... });
});
```

## Pitfalls

- **Don't auto-assign before checking preference**: The host must check `conn._preferredColor` before falling back to `available[0]`. If the preferred color is already taken, fall back to the first available.
- **The `color` param is on the URL, not sent via PeerJS initially**: The guest sends the color preference as a PeerJS message on first connect, not as part of the connection handshake. The URL `color` param is just for the guest's own reference.
- **Guest's `request-color` must come before `request-state`**: Order matters — the host sets `conn._preferredColor` on the first `request-color` message, then uses it when assigning color in `conn.on('open')`.
