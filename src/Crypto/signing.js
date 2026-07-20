import { getSodium } from './sodium.js';

export const signMessage = async (message, signingSecretKey) => {
  const sodium = await getSodium();
  return sodium.crypto_sign_detached(message, signingSecretKey);
};

export const verifySignature = async (message, signature, signingPublicKey) => {
  const sodium = await getSodium();
  try {
    return sodium.crypto_sign_verify_detached(signature, message, signingPublicKey);
  } catch {
    return false;
  }
};

export const signMessageHex = async (message, signingSecretKey) => {
  const sodium = await getSodium();
  const signature = await signMessage(message, signingSecretKey);
  return sodium.to_hex(signature);
};

export const verifySignatureHex = async (message, signatureHex, signingPublicKey) => {
  const sodium = await getSodium();
  const signature = sodium.from_hex(signatureHex);
  return verifySignature(message, signature, signingPublicKey);
};

export const createSignedPacket = async (message, signingSecretKey, metadata = {}) => {
  const sodium = await getSodium();
  const signature = await signMessage(message, signingSecretKey);
  return {
    message: sodium.to_hex(message),
    signature: sodium.to_hex(signature),
    metadata,
    timestamp: Date.now(),
  };
};

export const verifySignedPacket = async (packet, signingPublicKey) => {
  const sodium = await getSodium();
  const message = sodium.from_hex(packet.message);
  const signature = sodium.from_hex(packet.signature);
  const isValid = await verifySignature(message, signature, signingPublicKey);
  if (!isValid) throw new Error('Signature verification failed');
  return { message, metadata: packet.metadata, timestamp: packet.timestamp };
};

export default {
  signMessage,
  verifySignature,
  signMessageHex,
  verifySignatureHex,
  createSignedPacket,
  verifySignedPacket,
};
