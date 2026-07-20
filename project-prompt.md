# GhostChat Project - Comprehensive Technical Prompt

## 📌 Project Overview

### What is GhostChat?

**GhostChat** is a privacy-focused, decentralized secure messaging system designed to achieve maximum user anonymity and metadata minimization. The system enables users to create temporary personas (not tied to phone numbers, emails, or identity verification) and communicate through encrypted relay networks where no single entity knows both the sender and receiver.

### Core Philosophy

- **No Registration:** Users generate local personas without server registration
- **No Metadata:** Relay servers see only encrypted packets, not sender/recipient pairs
- **No Centralization:** Multiple independent relay servers forward messages
- **End-to-End Encryption:** Only sender and recipient can read message content
- **Persona Anonymity:** Each persona is cryptographically independent; no linking to real identity

### Why This Matters

Traditional messaging apps (WhatsApp, Signal, Telegram) require phone numbers or usernames tied to identity. Even encrypted messages leak metadata: who talks to whom, when, how often, duration. GhostChat eliminates this by:

1. Generating random identities locally
2. Routing through 2-hop relays (sender → relay1 → relay2 → receiver)
3. Encrypting each layer so relays only know partial routing
4. Supporting temporary personas that can be discarded

---

## 🏗️ System Architecture

### High-Level Device Model

```
┌─────────────────────────────────────────────────────────────┐
│                    CLIENT DEVICE                             │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              Frontend Layer (React)                  │   │
│  │  ┌──────────────┬──────────┬──────────────────────┐  │   │
│  │  │ Login Page   │ Chat UI  │ Contact Manager      │  │   │
│  │  │              │          │                      │  │   │
│  │  └──────────────┴──────────┴──────────────────────┘  │   │
│  └──────────────────────────────────────────────────────┘   │
│                         ↓                                     │
│  ┌──────────────────────────────────────────────────────┐   │
│  │           Crypto Layer (libsodium.js)               │   │
│  │  ┌────────────┬────────────┬────────────┐            │   │
│  │  │ Key Mgmt   │ Encryption │ Signatures │            │   │
│  │  │ Argon2id   │ XChaCha20  │ Ed25519    │            │   │
│  │  └────────────┴────────────┴────────────┘            │   │
│  │  ┌─────────────────────────────────────┐            │   │
│  │  │ Onion Routing (2-hop layer wrap)   │            │   │
│  │  └─────────────────────────────────────┘            │   │
│  └──────────────────────────────────────────────────────┘   │
│                         ↓                                     │
│  ┌──────────────────────────────────────────────────────┐   │
│  │        Network Layer (WebSocket)                     │   │
│  │  ┌──────────────┬──────────────────────────────────┐ │   │
│  │  │ Relay Client │ Message Queue │ Handshake Mgr   │ │   │
│  │  └──────────────┴──────────────────────────────────┘ │   │
│  └──────────────────────────────────────────────────────┘   │
│                         ↓                                     │
│  ┌──────────────────────────────────────────────────────┐   │
│  │       Storage Layer (Local + USB)                    │   │
│  │  ┌──────────┬──────────┬────────────────────────────┐ │  │
│  │  │ IndexedDB│ USB Disk │ Encrypted Persona Storage │ │  │
│  │  └──────────┴──────────┴────────────────────────────┘ │  │
│  └──────────────────────────────────────────────────────┘   │
│                                                               │
└─────────────────────────────────────────────────────────────┘
                           ↓ WebSocket
         ┌─────────────────┬─────────────────┐
         ↓                 ↓                 ↓
    ┌─────────┐       ┌─────────┐       ┌──────────┐
    │ Relay 1 │       │ Relay 2 │       │  ...     │
    └─────────┘       └─────────┘       └──────────┘
         ↓                 ↓                 ↓
    ┌─────────────────────────────────────────────┐
    │         Relay Network (FastAPI)             │
    │  - Message forwarding                       │
    │  - Onion decryption (one layer per relay)  │
    │  - Minimal logging                          │
    └─────────────────────────────────────────────┘
```

### Message Flow Example

```
Alice (Client 1)                Bob (Client 2)
     │                              │
     │ 1. Compose message          │
     │ 2. Sign with Ed25519        │
     │ 3. Encrypt with XChaCha20   │
     │ 4. Wrap in Relay2 layer     │
     │ 5. Wrap in Relay1 layer     │
     │ 6. Wrap session key         │
     ├──────> 💾 send to Relay1  │
                   │                │
                   │ Relay1:        │
                   │ - Decrypts outer layer
                   │ - Sees "forward to Relay2"
                   │ - Removes first encryption
                   ├──────> 💾 Forward to Relay2
                              │
                              │ Relay2:
                              │ - Decrypts layer
                              │ - Sees "forward to Bob"
                              │ - Removes second encryption
                              ├──────> 💾 Forward to Bob
                                     │
                                     │ Bob:
                                     │ - Receives onion packet
                                     │ - Uses pre-shared session key
                                     │ - Decrypts message
                                     │ - Verifies signature (Ed25519)
                                     ✅ Message displayed
```

---

## 🔐 Cryptographic Model

### Key Material Structure

#### Per-Persona Keys:

```javascript
{
  encryptionPublicKey: Curve25519 (32 bytes),    // Shared with contacts
  encryptionSecretKey: Curve25519 (32 bytes),    // Never shared
  signingPublicKey: Ed25519 (32 bytes),          // Shared with contacts
  signingSecretKey: Ed25519 (64 bytes),          // Never shared
  derivedKey: Argon2id (32 bytes),               // From passphrase
  timestamp: Date (persona creation time)
}
```

#### Message Encryption Layers:

```
Original Message
     ↓
[XChaCha20-Poly1305 with symmetric key] → Encrypted Message
     ↓
[Curve25519 public key encryption] → Recipient packet
     ↓
[Curve25519 public key encryption] → Relay2 packet
     ↓
[Curve25519 public key encryption] → Relay1 packet
     ↓
Ready for transmission
```

### Cryptographic Algorithms Used

| Function                 | Algorithm          | Parameters                                   |
| ------------------------ | ------------------ | -------------------------------------------- |
| **Symmetric Encryption** | XChaCha20-Poly1305 | 256-bit key, 24-byte nonce, 128-bit auth tag |
| **Key Exchange**         | Curve25519         | 256-bit ECDH                                 |
| **Digital Signatures**   | Ed25519            | 256-bit EdDSA, 64-byte signatures            |
| **Key Derivation**       | Argon2id           | 2 passes, 64MB memory, 256-bit output        |
| **Random Generation**    | CSPRNG             | Via libsodium                                |

---

## 📋 Project Tasks & Phases

### PHASE 1: Frontend UI ✅ COMPLETED

#### Task 1.1: Persona Creation Page (Login.jsx)

- **Responsibilities:**
  - Render login form with username & passphrase fields
  - Window resizing (417x586px)
  - Submit handler for persona creation
  - Display hacker icon profile image
  - Styling with dark theme + neon green accents
- **Dependencies:** React, localStorage
- **Next Task:** Integration with Phase 2 (key generation)

#### Task 1.2: Persona Unlock Page (PasswordVerification.jsx)

- **Responsibilities:**
  - Render passphrase entry field
  - Verify passphrase against stored persona
  - Unlock encrypted persona keys
  - Display error message if wrong passphrase
  - Same window size as Login
- **Dependencies:** React, crypto layer (Phase 2)
- **Next Task:** Integration with Phase 2 crypto functions

#### Task 1.3: Chat UI (ChatUI.jsx)

- **Responsibilities:**
  - Render sidebar with profile circle and contacts list
  - Render chat panel with message area and input
  - Display menu icon (top right)
  - Handle message input and submission
  - Window resizing (1280x832px)
  - SVG icons for UI controls
- **Dependencies:** React, Phase 3 (message transmission)
- **Next Task:** Integration with Phase 3 WebSocket

#### Task 1.4: Styling & Theme

- **Responsibilities:**
  - Dark background (#242323)
  - Sidebar dark (#1D1D1D)
  - Neon accent green (#39FF14)
  - Courier Prime monospace font
  - CSS variables for maintainability
- **Files:** Login.css, PasswordVerification.css, ChatUI.css

---

### PHASE 2: Crypto Layer ✅ COMPLETED

#### Task 2.1: Key Generation (keyGeneration.js)

- **Responsibilities:**
  - Generate Curve25519 encryption keypair (`generatePersonaKeys()`)
  - Generate Ed25519 signing keypair
  - Derive key from passphrase using Argon2id (`deriveKeyFromPassphrase()`)
  - Generate random nonces for encryption
  - Serialize/deserialize keys to/from hex strings
- **Functions:**
  ```javascript
  generatePersonaKeys()
  deriveKeyFromPassphrase(passphrase, salt?)
  generateNonce()
  generateXChaCha20Nonce()
  keysToHex(keys)
  keysFromHex(hexKeys)
  ```
- **Dependencies:** libsodium.js
- **Integration Points:**
  - Called by PasswordVerification.jsx during persona creation
  - Called by usbPersistence.js during unlock
  - Called by onionRouting.js for message wrapping

#### Task 2.2: Message Encryption (encryption.js)

- **Responsibilities:**
  - Encrypt messages with XChaCha20-Poly1305 (`encryptMessage()`)
  - Decrypt messages (`decryptMessage()`)
  - Encrypt to public key (Curve25519) (`encryptToPublicKey()`)
  - Decrypt from public key (`decryptFromPublicKey()`)
  - Convert encryption results to/from JSON
- **Functions:**
  ```javascript
  encryptMessage(message, nonce, key, additionalData?)
  decryptMessage(ciphertext, nonce, key, additionalData?)
  encryptToPublicKey(message, recipientPublicKey, senderSecretKey)
  decryptFromPublicKey(ciphertext, nonce, senderPublicKey, recipientSecretKey)
  encryptionToJSON(encryptionResult)
  encryptionFromJSON(jsonData)
  ```
- **Key Features:**
  - Authenticated encryption (prevents tampering)
  - Random nonce per message
  - Support for additional authenticated data (AAD)
- **Dependencies:** libsodium.js
- **Integration Points:**
  - Called by onionRouting.js for message encryption
  - Called by usbPersistence.js for data-at-rest encryption
  - Used in signing.js for signed packets

#### Task 2.3: Digital Signatures (signing.js)

- **Responsibilities:**
  - Sign messages with Ed25519 (`signMessage()`)
  - Verify signatures (`verifySignature()`)
  - Create signed message packets
  - Verify signed packets with error handling
- **Functions:**
  ```javascript
  signMessage(message, signingSecretKey)
  verifySignature(message, signature, signingPublicKey)
  signMessageHex(message, signingSecretKey)
  verifySignatureHex(message, signatureHex, signingPublicKey)
  createSignedPacket(message, signingSecretKey, metadata?)
  verifySignedPacket(packet, signingPublicKey)
  ```
- **Key Features:**
  - Detached signatures (not embedded in message)
  - Metadata attachment (sender, timestamp, etc.)
  - Hex serialization for transmission
- **Dependencies:** libsodium.js
- **Integration Points:**
  - Called by ChatUI.jsx before sending messages
  - Called by relay servers during message validation
  - Called by receiving client to verify authenticity

#### Task 2.4: Onion Routing (onionRouting.js)

- **Responsibilities:**
  - Create onion packets with 2-hop layering (`createOnionPacket()`)
  - Relay unwraps layers without seeing full routing (`unwrapOnionLayer()`)
  - Recipient extracts final message (`extractMessageFromOnion()`)
- **Functions:**
  ```javascript
  createOnionPacket(message, relayKeys[], recipientPublicKey, senderSecretKey)
  unwrapOnionLayer(onionPacket, relaySecretKey, senderPublicKey)
  extractMessageFromOnion(onionPacket, relaySecretKey, sessionKey)
  ```
- **Encryption Structure:**
  ```
  Layer 0 (outermost): Message → encrypted with session key
  Layer 1: Session key + metadata → Relay2's public key
  Layer 2: Layer 1 encrypted → Relay1's public key
  Layer 3 (outermost payload): Layer 2 encrypted → Relay1 destination
  ```
- **Key Property:** Each relay only decrypts one layer
  - Relay1 sees only "forward to Relay2" (doesn't see message)
  - Relay2 sees only "forward to Recipient" (doesn't see sender or message content)
  - Recipient has separate session key to unlock message
- **Dependencies:** libsodium.js, encryption.js
- **Integration Points:**
  - Called by relayClient.js before sending to relay network
  - Called by relay servers during forwarding
  - Called by receiving client during message extraction

#### Task 2.5: USB Persistence (usbPersistence.js)

- **Responsibilities:**
  - Create encrypted persona files (`createEncryptedPersona()`)
  - Unlock personas from files (`decryptPersona()`)
  - Backup contacts with encryption
  - Backup/restore message history
- **Functions:**
  ```javascript
  createEncryptedPersona(personaData, passphrase);
  decryptPersona(personaFile, passphrase);
  createEncryptedContactBackup(contacts, backupPassphrase);
  decryptContactBackup(contactBackup, backupPassphrase);
  createEncryptedMessageHistory(messages, encryptionKey);
  decryptMessageHistory(messageBackup, encryptionKey);
  ```
- **Storage Structure:**
  ```json
  {
    "version": "1.0",
    "type": "ghostchat-persona",
    "salt": "hex_string",
    "nonce": "hex_string",
    "encryptedData": "hex_string",
    "createdAt": timestamp,
    "userId": "username"
  }
  ```
- **Key Features:**
  - Unique salt per persona (prevents rainbow tables)
  - Passphrase-derived keys (no master key)
  - Argon2id for brute-force resistance
  - At-rest encryption for all sensitive data
- **Dependencies:** libsodium.js, keyGeneration.js, encryption.js
- **Integration Points:**
  - Called by PasswordVerification.jsx to load persona
  - Called by ChatUI.jsx to export contacts
  - Called by browser storage APIs to persist data

---

### PHASE 3: WebSocket & Networking ⏳ TO DO

#### Task 3.1: Relay Client (relayClient.js)

- **Planned Size:** ~90 lines
- **Responsibilities:**
  - Create WebSocket connection to relay
  - Send encrypted onion packets
  - Receive messages for current persona
  - Handle connection state (connected/disconnected)
  - Implement reconnection logic with exponential backoff
- **Functions to Implement:**
  ```javascript
  createRelayConnection(relayURL);
  sendOnionPacket(packet);
  subscribeToMessages(personaPublicKey, callback);
  unsubscribe();
  getConnectionStatus();
  closeConnection();
  ```
- **Dependencies:** Phase 2 (onionRouting)
- **Integration Points:**
  - Called by ChatUI.jsx to send messages
  - Used by handshakeManager.js for keep-alive

#### Task 3.2: Handshake Manager (handshakeManager.js)

- **Planned Size:** ~120 lines
- **Responsibilities:**
  - Send PING messages to maintain relay connection
  - Receive PONG responses
  - Detect dead connections
  - Trigger reconnection on timeout
- **Functions to Implement:**
  ```javascript
  startPingInterval(interval);
  stopPingInterval();
  handlePing();
  handlePong();
  onConnectionLost(callback);
  ```
- **Dependencies:** relayClient.js

#### Task 3.3: Message Queue (messageQueue.js)

- **Planned Size:** ~70 lines
- **Responsibilities:**
  - Queue messages when offline
  - Flush queue when connection restored
  - Track failed delivery attempts
  - Prioritize messages (urgent vs. regular)
- **Functions to Implement:**
  ```javascript
  queueMessage(message);
  flushQueue();
  getPendingCount();
  clearQueue();
  ```
- **Dependencies:** relayClient.js

---

### PHASE 4: Relay Servers ⏳ TO DO

#### Task 4.1: FastAPI Server Setup

- **Planned Size:** ~200 lines
- **Responsibilities:**
  - Accept WebSocket connections
  - Route onion packets
  - Maintain persona subscriptions
  - Log minimal metadata

#### Task 4.2: Message Routing Logic

- **Planned Size:** ~150 lines
- **Responsibilities:**
  - Unwrap one layer per relay
  - Forward to next relay
  - Deliver to final recipient

#### Task 4.3: Connection Management

- **Planned Size:** ~100 lines
- **Responsibilities:**
  - Track active personas
  - Handle disconnections
  - Cleanup stale data

---

### PHASE 5: Storage & Persistence ⏳ TO DO

#### Task 5.1: IndexedDB Integration

- Caching for offline access
- Message history storage
- Contact lookup optimization

#### Task 5.2: USB Device Detection

- Auto-detect USB insertion
- Sync persona data
- Backup contacts

---

### PHASE 6: Testing & Security ⏳ TO DO

#### Task 6.1: Crypto Verification Tests

#### Task 6.2: Integration Tests

#### Task 6.3: Security Audit

#### Task 6.4: Performance Benchmarks

---

### PHASE 7: Live OS Deployment ⏳ TO DO

#### Task 7.1: Linux Image Creation

- USB-bootable environment
- Minimal attack surface
- Pre-installed GhostChat

#### Task 7.2: Final Hardening

- Kernel security patches
- Disabled unnecessary services
- Immutable system

---

## 🔄 Data Flow Diagram

### Complete Message Send/Receive Cycle

```
SENDER SIDE:
┌─────────────────────────────────────┐
│ ChatUI: User types message          │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ signing.js: Sign message (Ed25519)  │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ encryption.js: Encrypt with session │
│ key (XChaCha20-Poly1305)            │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ onionRouting.js: Wrap layers        │
│ L1: Relay1 public key               │
│ L2: Relay2's location               │
│ L3: Recipient's location + msg      │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ relayClient.js: Send to Relay1      │
│ (WebSocket)                         │
└─────────────────────────────────────┘
              ↓
        ┌─────────────┐
        │   RELAY 1   │
        │ (FastAPI)   │
        └─────────────┘
         Decrypts L1
         Forwards to Relay2
              ↓
        ┌─────────────┐
        │   RELAY 2   │
        │ (FastAPI)   │
        └─────────────┘
         Decrypts L2
         Forwards to Recipient

RECEIVER SIDE:
┌─────────────────────────────────────┐
│ relayClient.js: Receive onion       │
│ packet from Relay2                  │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ onionRouting.js: Extract message    │
│ with pre-shared session key         │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ signing.js: Verify signature        │
│ (Ed25519 with sender pubkey)        │
└─────────────────────────────────────┘
              ↓
┌─────────────────────────────────────┐
│ ChatUI: Display message             │
└─────────────────────────────────────┘
```

---

## 🔐 Security Properties by Component

### Frontend Layer

- **Threat Model:** Malicious JavaScript, local attacker with device access
- **Defenses:**
  - Keys stored encrypted (usbPersistence)
  - No keys in localStorage without encryption
  - Passphrase-based key derivation (Argon2id)
  - Secure random number generation

### Crypto Layer

- **Threat Model:** Eavesdropping, tampering, signature forgery
- **Defenses:**
  - XChaCha20 (stream cipher immune to nonce reuse)
  - Poly1305 (prevents auth tag forgery)
  - Ed25519 (prevents signature forgery)
  - Authenticated encryption (AEAD)

### Network Layer

- **Threat Model:** Relay compromise, traffic analysis, man-in-the-middle
- **Defenses:**
  - Onion routing (relays don't know sender/receiver pair)
  - Each relay sees only one layer
  - Layered encryption prevents replay
  - Session keys separate from routing keys

### Relay Servers

- **Threat Model:** Relay operator snooping, correlation attacks
- **Defenses:**
  - Relays can't decrypt message content (only routing layer)
  - Multiple relays required (2-hop minimum prevents full correlation)
  - Minimal logging (no permanent traffic records)
  - Nonces randomized (prevents pattern analysis)

---

## 📊 Completion Status

| Phase | Component                | Status | LOC | Next Task               |
| ----- | ------------------------ | ------ | --- | ----------------------- |
| 1     | Login.jsx                | ⏳     | 0   | Connect to Phase 2      |
| 1     | PasswordVerification.jsx | ⏳     | 0   | Connect to Phase 2      |
| 1     | ChatUI.jsx               | ⏳     | 0   | Connect to Phase 3      |
| 2     | keyGeneration.js         | ⏳     | 0   | Integrate with Phase 1  |
| 2     | keyGeneration.js         | ⏳     | 0   | Integrate with Phase 1  |
| 2     | keyGeneration.js         | ⏳     | 0   | Integrate with Phase 1  |
| 2     | encryption.js            | ⏳     | 0   | Integrate with Phase 3  |
| 2     | signing.js               | ⏳     | 0   | Integrate with signing  |
| 2     | onionRouting.js          | ⏳     | 0   | Integrate with Phase 3  |
| 2     | usbPersistence.js        | ⏳     | 0   | Integrate with Phase 1  |
| 3     | relayClient.js           | ⏳     | 0   | Create WebSocket client |
| 3     | handshakeManager.js      | ⏳     | 0   | Implement PING/PONG     |
| 3     | messageQueue.js          | ⏳     | 0   | Implement queue logic   |
| 4     | FastAPI Server           | ⏳     | 0   | Create relay backend    |
| 5     | IndexedDB Integration    | ⏳     | 0   | Add browser caching     |
| 6     | Tests & Audit            | ⏳     | 0   | Verify security         |
| 7     | Live OS                  | ⏳     | 0   | Package and deploy      |

**Total Completion: ~20%**

---

## 🎯 Key Design Decisions

1. **2-Hop Relays Instead of 3+**
   - Balances privacy vs. latency
   - Single relay = no privacy
   - 3+ relays = significant latency
   - 2 relays = good anonymity with acceptable speed

2. **Onion Routing Instead of Tor**
   - Simpler, application-level implementation
   - No need for entire OS-level routing
   - Easier to deploy and test
   - Sufficient for project scope

3. **Passphrase-Based Key Derivation**
   - No master key to steal
   - Each persona independently secured
   - Argon2id resistant to GPU brute-force
   - Users remember passphrase, not key

4. **XChaCha20-Poly1305 for Messages**
   - 24-byte nonce (safe random generation)
   - 256-bit key (strong security)
   - Hardware-accelerated on modern CPUs
   - Authenticated encryption prevents tampering

5. **Ed25519 for Signatures**
   - Fast verification (IoT/mobile friendly)
   - Deterministic (no randomness failures)
   - 64-byte signatures (compact)
   - Hard to forge without secret key

6. **Curve25519 for Key Exchange**
   - 256-bit security level
   - Fast computation
   - Safe against known attacks
   - Well-vetted (used in Signal protocol)
