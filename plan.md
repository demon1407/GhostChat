# GhostChat — Implementation Plan
> Exported to: `C:\Users\dhruva\Documents\Mycode\sdp\latest\plan.md`

## Context
GhostChat is a privacy-focused, anonymous 2-hop onion-routed messaging app. The project is ~20% complete: Phase 1 (UI) and Phase 2 (Crypto) are written but not integrated. Phases 3-7 (WebSocket networking, relay servers, storage, testing, Live OS) are unstarted. The goal of this plan is to go from "written but broken" to a working end-to-end demo, then production.

---

## Phase 0 — Critical Blockers (Nothing Works Without These)

### 0.1 Install `libsodium-wrappers`
```
npm install libsodium-wrappers
```
The code imports `"libsodium.js"` everywhere — this package does not exist in `node_modules`. The correct npm package is `libsodium-wrappers`.

### 0.2 Create `src/Crypto/sodium.js` — Shared Singleton
All 5 Crypto modules must share one initialized sodium instance:
```js
import _sodium from 'libsodium-wrappers';
let sodium;
export const getSodium = async () => {
  if (!sodium) { await _sodium.ready; sodium = _sodium; }
  return sodium;
};
```
Each Crypto function calls `const sodium = await getSodium();` at the top.

### 0.3 Fix `reject` Bug in All 5 Crypto Files
All Promise constructors are `new Promise((resolve) => {...})` — calling `reject()` inside them throws `ReferenceError`. Must be `new Promise((resolve, reject) => {...})`.
- **Affected files:** `keyGeneration.js`, `encryption.js`, `signing.js`, `onionRouting.js`, `usbPersistence.js`

### 0.4 Fix `Buffer` in `onionRouting.js`
`Buffer` is Node.js only — not available in browsers. Replace:
```js
// BAD
JSON.parse(Buffer.from(decryptedPayload).toString())
// GOOD
JSON.parse(new TextDecoder().decode(decryptedPayload))
```

### 0.5 Fix `extractMessageFromOnion` API Mismatch
Currently passes `null` as `senderPublicKey` to `crypto_box_open`, which always fails. Fix: switch the recipient layer in `createOnionPacket` to use `crypto_box_seal(sessionKey, recipientPublicKey)` and in `extractMessageFromOnion` use `crypto_box_seal_open(encryptedKey, recipientPublicKey, recipientSecretKey)`. This removes the need for the sender's public key at decryption time.

**Verification:** Write `src/Crypto/tests/testPersonaPersistence.js` that does a full create → encrypt → decrypt round-trip. Nothing downstream is testable until this passes.

---

## Phase 1 — Routing and UI Wiring

### 1.1 State-Based Router in `App.jsx`
No `react-router-dom` needed — simple state machine:
```jsx
const [page, setPage] = useState(() =>
  localStorage.getItem('ghostchat-persona') ? 'unlock' : 'login'
);
const [persona, setPersona] = useState(null);

if (page === 'login')  return <Login onSuccess={(p) => { setPersona(p); setPage('chat'); }} />;
if (page === 'unlock') return <PasswordVerification onSuccess={(p) => { setPersona(p); setPage('chat'); }} />;
return <ChatUI persona={persona} />;
```

### 1.2 Wire `Login.jsx` (Persona Creation)
`handleLogin` must:
1. Call `generatePersonaKeys()` — Curve25519 + Ed25519 keypairs
2. Call `createEncryptedPersona({ username, keys: keysToHex(keys) }, passphrase)` — Argon2id encryption
3. Store result in `localStorage.setItem('ghostchat-persona', JSON.stringify(blob))`
4. Call `props.onSuccess({ username, keys })`

Add `isGenerating` state to show "Generating keys..." and disable submit during Argon2id (takes 1-3 seconds).

### 1.3 Wire `password.jsx` (Persona Unlock)
`handleLogin` must:
1. Load `JSON.parse(localStorage.getItem('ghostchat-persona'))`
2. Call `decryptPersona(blob, passphrase)`
3. Call `keysFromHex(personaData.keys)` to restore Uint8Array keys
4. Call `props.onSuccess({ username, keys })`
5. On failure: show "Wrong passphrase" — do not expose error details

**Verification:** Manual flow test — create persona, refresh, unlock, confirm ChatUI appears. Wrong passphrase shows error.

---

## Phase 2 — Contact Key Exchange

### 2.1 Contact Card Format
```json
{
  "username": "alice",
  "encryptionPublicKey": "hex...",
  "signingPublicKey": "hex...",
  "createdAt": 1234567890
}
```
No secret keys are ever included.

### 2.2 Contact Manager in `ChatUI.jsx`
Add two sidebar buttons:
- **"Export My Card"** → downloads a `.json` file with your own public keys
- **"Import Contact"** → opens `<input type="file">` to read and validate a contact card

Store contacts in `localStorage` under `ghostchat-contacts` (migrates to IndexedDB in Phase 5).

---

## Phase 3 — WebSocket Networking (`src/Network/`)

### 3.1 `relayClient.js`
Client connects to **Relay 1 only**. On connect, sends a REGISTER message with its public key. Relay 1 uses this to route incoming messages back to the right WebSocket.

```js
// On connect:
ws.send(JSON.stringify({ type: 'REGISTER', publicKey: myEncryptionPublicKeyHex }));
```

Functions:
- `createRelayConnection(relayURL, myPublicKeyHex)` → connection object
- `sendOnionPacket(connection, packet)`
- `onMessage(connection, callback)`
- `closeConnection(connection)`

Reconnection: exponential backoff starting at 1s, doubling to max 30s.

### 3.2 `handshakeManager.js`
- PING every 30s: `{ type: 'PING', timestamp: Date.now() }`
- Expect PONG within 10s — if no PONG, flag connection dead and trigger reconnect
- Use `setInterval` for pings, `setTimeout` for PONG timeout, clear both on clean close

### 3.3 `messageQueue.js`
- In-memory queue (not persisted — messages are ephemeral by design)
- Max 50 messages; drop oldest when full
- On `sendOnionPacket` failure → `queueMessage(packet)`
- On reconnect → `flushQueue()` drains in order

---

## Phase 4 — Relay Servers (`relay/`)

### Relay Infrastructure: Tor Hidden Services (.onion)

The relay servers will be hosted as **Tor Hidden Services**, not regular IPs. This means:
- Relay operators cannot see client IP addresses (additional anonymity layer)
- Client must run in **Tor Browser** (regular browsers cannot reach `.onion` URLs)
- WebSocket to `.onion` addresses works natively in Tor Browser
- Aligns with Phase 7 (Live OS ships Tor Browser pre-installed)

For development, run two local FastAPI servers + use `stem` (Python Tor controller) to expose them as ephemeral onion services, or just use `localhost` ports during testing.

**Production relay URLs:** `ws://<relay1hash>.onion` and `ws://<relay2hash>.onion`

```
pip install pynacl fastapi uvicorn websockets stem
```

### 4.1 `relay/crypto_utils.py`
Python port of `unwrapOnionLayer` using PyNaCl:
```python
import nacl.public
def unwrap_relay_layer(encrypted_hex, nonce_hex, relay_sk, sender_pk):
    # crypto_box_open equivalent
```

### 4.2 `relay/relay1.py` — Entry Relay
- Accept WebSocket connections, maintain `pubkey → ws` mapping
- Unwrap one onion layer → get `{ nextRelay, encryptedPayload }`
- Forward `encryptedPayload` to Relay 2 via WebSocket client
- **Privacy:** Do not log sender pubkey alongside next-hop destination

### 4.3 `relay/relay2.py` — Exit Relay
- Accept connections from clients AND from Relay 1
- Unwrap its layer → get recipient pubkey
- Look up recipient's WebSocket and deliver message
- **Privacy:** Relay 2 does not know original sender (only knows packet came from Relay 1)

### 4.4 Relay Key Distribution
- Development: relay keypairs generated on startup, public keys printed and hard-coded in `src/config.js`
- Production: relays expose `GET /pubkey` REST endpoint; clients fetch before constructing onion packet

### 4.5 Wire Protocol
```json
// Client → Relay 1
{ "type": "ONION_PACKET", "payload": { /* onion layers */ }, "timestamp": 1234567890 }

// Relay 2 → Recipient Client
{ "type": "MESSAGE", "payload": { /* inner layer */ }, "sessionKeyPacket": { /* encrypted session key */ } }
```

**Verification:** Python test script sends a pre-constructed onion packet through Relay 1, verifies delivery to a client WebSocket on Relay 2. Confirm neither relay can read message content.

---

## Phase 5 — Storage and Persistence

### 5.1 IndexedDB (`src/Storage/db.js`)
Replace localStorage with IndexedDB. Schema:
- `contacts`: `{ id, username, encryptionPublicKey, signingPublicKey, addedAt }`
- `messages`: `{ id, contactId, encryptedContent, nonce, direction, timestamp, delivered }`
- `persona`: `{ id: 'current', encryptedBlob }`

Functions: `openDatabase()`, `saveContact()`, `getContacts()`, `saveMessage()`, `getMessages(contactId)`.

### 5.2 File-Based Persona Export/Import (USB Redesign)
**Web USB API cannot auto-detect USB insertion — original plan is infeasible.**

Use File System Access API instead:
```js
// Export (save to any location, including USB drive)
const fh = await window.showSaveFilePicker({
  suggestedName: `ghostchat-${username}.ghost`,
  types: [{ description: 'GhostChat Persona', accept: { 'application/json': ['.ghost'] } }]
});

// Import (load from any location)
const [fh] = await window.showOpenFilePicker({ types: [...] });
```

User navigates to their USB drive in the OS file picker — same UX as KeePass/VeraCrypt. More secure than auto-detection (requires explicit user action).

**Browser fallback** for Firefox/Safari: `<input type="file">` + `URL.createObjectURL`.

Add to `usbPersistence.js`:
- `savePersonaToFile(encryptedBlob)` — wraps `showSaveFilePicker`
- `loadPersonaFromFile()` — wraps `showOpenFilePicker`

---

## Phase 6 — Testing and Security

### 6.1 Crypto Tests (`src/Crypto/tests/`)
- `testKeyGeneration.js` — generate → hex → back, confirm equality
- `testEncryption.js` — encrypt → decrypt round-trip; wrong key fails
- `testSigning.js` — sign → verify passes; tampered message fails
- `testOnionRouting.js` — full 2-hop onion packet lifecycle
- `testPersonaPersistence.js` — persona create → encrypt → decrypt round-trip

### 6.2 Argon2id Trade-Off
Keep `OPSLIMIT_MODERATE` / `MEMLIMIT_MODERATE` (≈3 ops, 256MB). Add to `src/config.js`:
```js
export const ARGON2_OPSLIMIT = 'MODERATE'; // Change to 'SENSITIVE' for Live OS deployment
export const ARGON2_MEMLIMIT = 'MODERATE'; // SENSITIVE = 8 ops / 1GB — slow on mobile
```

### 6.3 Security Audit Checklist
- [ ] Secret keys never reach `localStorage` unencrypted
- [ ] Secret keys never in React state that could be serialized
- [ ] No `console.log` includes key material
- [ ] All nonces generated fresh per operation (never reused)
- [ ] Relay servers do not log IP alongside routing decisions
- [ ] `.ghost` file cannot be decrypted without correct passphrase
- [ ] Evaluate ephemeral per-message sender keypairs for relay layers to prevent correlation attacks

---

## Page Navigation Flow

```
First-time user:     Login.jsx  ──(persona created)──► ChatUI.jsx
Returning user:  Password.jsx  ──(persona unlocked)──► ChatUI.jsx
```

`App.jsx` checks `localStorage.getItem('ghostchat-persona')` on load:
- If null → render `<Login />`
- If exists → render `<PasswordVerification />`
- After either succeeds → render `<ChatUI persona={persona} />`

---

## Task List (Execute in Order)

### BLOCK A — Fix Broken Code (Nothing Works Until These Are Done)

**Task A1 — Install libsodium-wrappers**
- Run `npm install libsodium-wrappers`

**Task A2 — Create `src/Crypto/sodium.js` singleton**
- Shared `getSodium()` async function used by all Crypto modules

**Task A3 — Fix `reject` bug in all 5 Crypto files**
- Files: `keyGeneration.js`, `encryption.js`, `signing.js`, `onionRouting.js`, `usbPersistence.js`
- Change `new Promise((resolve) =>` to `new Promise((resolve, reject) =>`

**Task A4 — Fix `Buffer` in `onionRouting.js`**
- Replace `Buffer.from(x).toString()` with `new TextDecoder().decode(x)`

**Task A5 — Fix `extractMessageFromOnion` in `onionRouting.js`**
- Switch recipient layer to `crypto_box_seal` / `crypto_box_seal_open` (removes need for sender pubkey at decrypt time)

**Task A6 — Crypto round-trip test**
- Create `src/Crypto/tests/testPersonaPersistence.js`
- Must pass: generatePersonaKeys → createEncryptedPersona → decryptPersona

---

### BLOCK B — UI Wiring

**Task B1 — Redesign `App.jsx` with state router**
- States: `'login'` | `'unlock'` | `'chat'`
- Check localStorage on mount to pick initial state
- Page flow: Login → ChatUI (first time), Password → ChatUI (returning)

**Task B2 — Wire `Login.jsx` to crypto**
- Call `generatePersonaKeys()` + `createEncryptedPersona()` on submit
- Store encrypted blob in localStorage
- Add `isGenerating` loading state (Argon2id takes 1-3s)

**Task B3 — Wire `password.jsx` to crypto**
- Load persona from localStorage, call `decryptPersona(blob, passphrase)`
- Show "Wrong passphrase" on failure (no error details exposed)

**Task B4 — Contact card export/import in `ChatUI.jsx`**
- "Export My Card" → downloads JSON with your public keys only
- "Import Contact" → file picker reads + validates contact card
- Store contacts in `localStorage` under `ghostchat-contacts`

---

### BLOCK C — WebSocket Networking

**Task C1 — Create `src/Network/relayClient.js`**
- Native browser WebSocket, REGISTER on connect, exponential backoff reconnect

**Task C2 — Create `src/Network/handshakeManager.js`**
- PING every 30s, PONG timeout 10s, trigger reconnect on dead connection

**Task C3 — Create `src/Network/messageQueue.js`**
- In-memory queue, max 50 messages, flush on reconnect

**Task C4 — Wire ChatUI send to onion routing + relay**
- `handleSendMessage` → `createOnionPacket()` → `sendOnionPacket()`
- Display incoming messages on receipt via `onMessage()` callback

---

### BLOCK D — Relay Servers (Python)

**Task D1 — Create `relay/crypto_utils.py`**
- Python port of `unwrapOnionLayer` using PyNaCl

**Task D2 — Create `relay/relay1.py`** (Entry Relay)
- Accept WS connections, REGISTER pubkey→ws map, unwrap one layer, forward to Relay 2

**Task D3 — Create `relay/relay2.py`** (Exit Relay)
- Accept from clients + Relay 1, unwrap layer, deliver to recipient by pubkey

**Task D4 — Tor Hidden Service setup**
- For dev: expose both relays via `stem` as ephemeral .onion addresses
- For prod: document how to configure `torrc` for persistent hidden services

---

### BLOCK E — Storage

**Task E1 — Create `src/Storage/db.js`** (IndexedDB)
- Stores: `contacts`, `messages`, `persona`
- Migrate contacts + persona from localStorage to IndexedDB

**Task E2 — Add file export/import to `usbPersistence.js`**
- `savePersonaToFile()` → `showSaveFilePicker` (saves `.ghost` file)
- `loadPersonaFromFile()` → `showOpenFilePicker` (loads `.ghost` file)
- Fallback: `<input type="file">` for Firefox/Safari

---

### BLOCK F — Testing & Security

**Task F1 — Crypto test suite** (`src/Crypto/tests/`)
- `testKeyGeneration.js`, `testEncryption.js`, `testSigning.js`, `testOnionRouting.js`

**Task F2 — Security audit**
- Verify no secret keys in localStorage unencrypted, no key material in console.log
- Confirm nonces never reused, relays don't log sender+destination together

---

## Feasibility Redesigns Summary

| Issue | Original Plan | Fix |
|-------|--------------|-----|
| USB auto-detection | Web USB API auto-detect | File System Access API — user picks file/directory manually |
| libsodium import | `import from "libsodium.js"` | `import from 'libsodium-wrappers'` + shared `getSodium()` singleton |
| Relay dev setup | "Independent servers" (unspecified) | Two uvicorn processes on `localhost:8001` and `localhost:8002` |
| Contact key exchange | Unspecified mechanism | JSON contact card file export/import, out-of-band |
| `Buffer` in browser | `Buffer.from(...)` | `new TextDecoder().decode(...)` |
| `extractMessageFromOnion` | `crypto_box_open` with null pubkey | Switch to `crypto_box_seal` / `crypto_box_seal_open` for recipient layer |
| Promise `reject` bug | `new Promise((resolve) => {...})` | `new Promise((resolve, reject) => {...})` in all 5 Crypto files |
