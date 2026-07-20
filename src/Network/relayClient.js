import { RELAY1_URL, RELAY2_URL } from '../config.js';

export async function fetchRelayPublicKeys() {
  const relay1HTTP = new URL(RELAY1_URL.replace('ws://', 'http://').replace('wss://', 'https://')).origin;
  const relay2HTTP = new URL(RELAY2_URL.replace('ws://', 'http://').replace('wss://', 'https://')).origin;
  const [r1, r2] = await Promise.all([
    fetch(`${relay1HTTP}/pubkey`).then((r) => r.json()),
    fetch(`${relay2HTTP}/pubkey`).then((r) => r.json()),
  ]);
  console.log("[fetchRelayPublicKeys] relay1 raw response:", r1);
  console.log("[fetchRelayPublicKeys] relay2 raw response:", r2);
  return { relay1PublicKey: r1.publicKey, relay2PublicKey: r2.publicKey };
}

const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 30000;

function createSocket(url, myPublicKeyHex, onPacket, onStatusChange, label) {
  let ws = null;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let closed = false;

  function connect() {
    if (closed) return;
    ws = new WebSocket(url);
    onStatusChange?.('connecting');

    ws.onopen = () => {
      reconnectAttempt = 0;
      onStatusChange?.('connected');
      ws.send(JSON.stringify({ type: 'REGISTER', publicKey: myPublicKeyHex }));
    };

    ws.onmessage = (event) => {
      let packet;
      try { packet = JSON.parse(event.data); } catch { return; }
      onPacket(packet);
    };

    ws.onclose = () => {
      if (closed) return;
      onStatusChange?.('disconnected');
      const delay = Math.min(BACKOFF_BASE_MS * 2 ** reconnectAttempt, BACKOFF_MAX_MS);
      reconnectAttempt++;
      reconnectTimer = setTimeout(connect, delay);
    };

    ws.onerror = () => { ws.close(); };
  }

  connect();

  return {
    send(packet) {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(packet));
        return true;
      }
      return false;
    },
    close() {
      closed = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    },
  };
}

export function createRelayConnection(myPublicKeyHex, callbacks = {}) {
  const { onMessage, onHandshakeRequest, onHandshakeAck, onStatusChange } = callbacks;

  // ws1 → Relay1: used for sending onion packets and handshake messages
  // ws2 → Relay2: used for receiving messages and handshake replies
  let combinedStatus = { relay1: 'disconnected', relay2: 'disconnected' };

  function notifyStatus() {
    const status =
      combinedStatus.relay1 === 'connected' && combinedStatus.relay2 === 'connected'
        ? 'connected'
        : combinedStatus.relay1 === 'connecting' || combinedStatus.relay2 === 'connecting'
        ? 'connecting'
        : 'disconnected';
    onStatusChange?.(status);
  }

  const ws1 = createSocket(
    RELAY1_URL,
    myPublicKeyHex,
    () => { /* Relay1 never sends anything to clients */ },
    (s) => { combinedStatus.relay1 = s; notifyStatus(); },
    'Relay1',
  );

  const ws2 = createSocket(
    RELAY2_URL,
    myPublicKeyHex,
    (packet) => {
      switch (packet.type) {
        case 'HANDSHAKE_REQUEST': onHandshakeRequest?.(packet); break;
        case 'HANDSHAKE_ACK':    onHandshakeAck?.(packet);    break;
        case 'MESSAGE':          onMessage?.(packet);          break;
        default: break;
      }
    },
    (s) => { combinedStatus.relay2 = s; notifyStatus(); },
    'Relay2',
  );

  function sendHandshakeRequest(toPublicKeyHex) {
    return ws1.send({
      type: 'HANDSHAKE_REQUEST',
      from: myPublicKeyHex,
      to: toPublicKeyHex,
      timestamp: Date.now(),
    });
  }

  function sendHandshakeAck(toPublicKeyHex) {
    return ws1.send({
      type: 'HANDSHAKE_ACK',
      from: myPublicKeyHex,
      to: toPublicKeyHex,
      timestamp: Date.now(),
    });
  }

  function sendOnionPacket(toPublicKeyHex, onionPayload) {
    return ws1.send({
      type: 'ONION_PACKET',
      to: toPublicKeyHex,
      payload: onionPayload,
      timestamp: Date.now(),
    });
  }

  function close() {
    ws1.close();
    ws2.close();
    onStatusChange?.('closed');
  }

  return { sendHandshakeRequest, sendHandshakeAck, sendOnionPacket, close };
}
