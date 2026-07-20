import { HANDSHAKE_TIMEOUT_MS } from '../config.js';

// Tracks handshake state per contact public key
// States: 'idle' | 'pending' | 'succeeded' | 'failed'

export function createHandshakeManager(relayConnection, onStateChange) {
  const states = {};      // publicKeyHex → state
  const timers = {};      // publicKeyHex → timeout ID

  function getState(publicKeyHex) {
    return states[publicKeyHex] || 'idle';
  }

  function setState(publicKeyHex, state) {
    states[publicKeyHex] = state;
    onStateChange?.(publicKeyHex, state);
  }

  function clearTimer(publicKeyHex) {
    if (timers[publicKeyHex]) {
      clearTimeout(timers[publicKeyHex]);
      delete timers[publicKeyHex];
    }
  }

  // Alice initiates — sends request and starts timeout
  function initiateHandshake(contactPublicKeyHex) {
    const current = getState(contactPublicKeyHex);
    if (current === 'pending' || current === 'succeeded') return;

    setState(contactPublicKeyHex, 'pending');

    const sent = relayConnection.sendHandshakeRequest(contactPublicKeyHex);
    if (!sent) {
      setState(contactPublicKeyHex, 'failed');
      return;
    }

    timers[contactPublicKeyHex] = setTimeout(() => {
      if (getState(contactPublicKeyHex) === 'pending') {
        setState(contactPublicKeyHex, 'failed');
      }
    }, HANDSHAKE_TIMEOUT_MS);
  }

  // Called by relayClient when a HANDSHAKE_REQUEST arrives for us
  function handleIncomingRequest(packet) {
    const { from } = packet;
    if (!from) return;
    // Auto-reply with ACK
    relayConnection.sendHandshakeAck(from);
    // Mark our side as succeeded too (they're clearly online)
    clearTimer(from);
    setState(from, 'succeeded');
  }

  // Called by relayClient when a HANDSHAKE_ACK arrives for us
  function handleIncomingAck(packet) {
    const { from } = packet;
    if (!from) return;
    if (getState(from) === 'pending') {
      clearTimer(from);
      setState(from, 'succeeded');
    }
  }

  function reset(publicKeyHex) {
    clearTimer(publicKeyHex);
    setState(publicKeyHex, 'idle');
  }

  return { initiateHandshake, handleIncomingRequest, handleIncomingAck, getState, reset };
}
