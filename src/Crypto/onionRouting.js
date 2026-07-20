import { getSodium } from './sodium.js';
import * as encryption from './encryption.js';

export const createOnionPacket = async (message, relayKeys, recipientPublicKey, senderPublicKey) => {
  const sodium = await getSodium();

  const sessionKey = sodium.randombytes_buf(32);
  console.log("[ONION] Step 1 — random session key:", sodium.to_hex(sessionKey));

  const messageNonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const encryptedMessage = await encryption.encryptMessage(message, messageNonce, sessionKey);
  console.log("[ONION] Step 2 — message encrypted with XChaCha20-Poly1305");
  console.log("  nonce:", sodium.to_hex(messageNonce));
  console.log("  ciphertext:", sodium.to_hex(encryptedMessage).slice(0, 32) + "...");

  const payload = {
    message: sodium.to_hex(encryptedMessage),
    messageNonce: sodium.to_hex(messageNonce),
    recipientPublicKey: sodium.to_hex(recipientPublicKey),
    senderPublicKey: sodium.to_hex(senderPublicKey),
  };

  let currentPayload = payload;

  // Use crypto_box_seal for relay layers — relays only need their own secret key to decrypt,
  // so neither relay learns the sender's identity
  for (let i = relayKeys.length - 1; i >= 0; i--) {
    const relayPublicKey = relayKeys[i];
    const encryptedPayload = sodium.crypto_box_seal(
      sodium.from_string(JSON.stringify(currentPayload)),
      relayPublicKey,
    );
    console.log(`[ONION] Step ${relayKeys.length - i + 2} — layer sealed for relay${i + 1} (crypto_box_seal)`);
    console.log("  relay pubkey:", sodium.to_hex(relayPublicKey).slice(0, 16) + "...");
    console.log("  sealed blob:", sodium.to_hex(encryptedPayload).slice(0, 32) + "...");
    currentPayload = {
      encrypted: sodium.to_hex(encryptedPayload),
      relayIndex: i,
    };
  }

  // Seal session key for recipient — decrypted with recipient's keypair only
  const encryptedSessionKey = sodium.crypto_box_seal(sessionKey, recipientPublicKey);
  console.log("[ONION] Step 5 — session key sealed for recipient (crypto_box_seal)");
  console.log("  sealed key:", sodium.to_hex(encryptedSessionKey).slice(0, 32) + "...");
  console.log("[ONION] Packet ready — outer onion + session key packet built");

  return {
    onionLayers: currentPayload,
    sessionKeyPacket: {
      encryptedKey: sodium.to_hex(encryptedSessionKey),
    },
    timestamp: Date.now(),
  };
};

// Used by relay servers (Python) — kept here for reference/testing
// Relay only needs its own secret key (no sender pubkey needed with SealedBox)
export const unwrapOnionLayer = async (onionPacket, relayPublicKey, relaySecretKey) => {
  const sodium = await getSodium();
  const { onionLayers } = onionPacket;

  const encryptedPayload = sodium.from_hex(onionLayers.encrypted);

  const decryptedPayload = sodium.crypto_box_seal_open(
    encryptedPayload,
    relayPublicKey,
    relaySecretKey,
  );

  const payload = JSON.parse(new TextDecoder().decode(decryptedPayload));

  if (payload.message) {
    return { isRecipient: true, payload, originalPacket: onionPacket };
  } else {
    return { isRecipient: false, nextHop: payload, originalPacket: onionPacket };
  }
};

// Called by recipient after relay2 delivers the inner payload + sessionKeyPacket
export const extractMessageFromOnion = async (deliveredPacket, recipientPublicKey, recipientSecretKey) => {
  const sodium = await getSodium();
  const { payload, sessionKeyPacket } = deliveredPacket;

  console.log("[DECRYPT] Step 1 — opening sealed session key with recipient secret key");
  const encryptedKey = sodium.from_hex(sessionKeyPacket.encryptedKey);
  const sessionKey = sodium.crypto_box_seal_open(encryptedKey, recipientPublicKey, recipientSecretKey);
  console.log("[DECRYPT] Step 2 — session key recovered:", sodium.to_hex(sessionKey));

  const encryptedMessage = sodium.from_hex(payload.message);
  const messageNonce = sodium.from_hex(payload.messageNonce);
  console.log("[DECRYPT] Step 3 — decrypting message with XChaCha20-Poly1305");
  console.log("  nonce:", sodium.to_hex(messageNonce));
  console.log("  sender pubkey (known after relay2 strip):", payload.senderPublicKey?.slice(0, 16) + "...");

  const plaintext = await encryption.decryptMessage(encryptedMessage, messageNonce, sessionKey);
  console.log("[DECRYPT] Step 4 — plaintext recovered:", sodium.to_string(plaintext));
  return plaintext;
};

export default {
  createOnionPacket,
  unwrapOnionLayer,
  extractMessageFromOnion,
};
