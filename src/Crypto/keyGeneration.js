import { getSodium } from "./sodium.js";
import { ARGON2_OPSLIMIT, ARGON2_MEMLIMIT } from "../config.js";

export const generatePersonaKeys = async () => {
  const sodium = await getSodium();
  const encryptionKeyPair = sodium.crypto_box_keypair();
  const signingKeyPair = sodium.crypto_sign_keypair();
  return {
    encryptionPublicKey: encryptionKeyPair.publicKey,
    encryptionSecretKey: encryptionKeyPair.privateKey,
    signingPublicKey: signingKeyPair.publicKey,
    signingSecretKey: signingKeyPair.privateKey,
    timestamp: Date.now(),
  };
};

export const deriveKeyFromPassphrase = async (passphrase, salt = null) => {
  const sodium = await getSodium();
  const derivedSalt =
    salt || sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const opsLimit = sodium[`crypto_pwhash_OPSLIMIT_${ARGON2_OPSLIMIT}`];
  const memLimit = sodium[`crypto_pwhash_MEMLIMIT_${ARGON2_MEMLIMIT}`];
  const key = sodium.crypto_pwhash(
    32,
    passphrase,
    derivedSalt,
    opsLimit,
    memLimit,
    sodium.crypto_pwhash_ALG_DEFAULT,
  );
  return { key, salt: derivedSalt };
};

export const generateNonce = async () => {
  const sodium = await getSodium();
  return sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES);
};

export const generateXChaCha20Nonce = async () => {
  const sodium = await getSodium();
  return sodium.randombytes_buf(
    sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
  );
};

export const keysToHex = async (keys) => {
  const sodium = await getSodium();
  return {
    encryptionPublicKey: sodium.to_hex(keys.encryptionPublicKey),
    encryptionSecretKey: sodium.to_hex(keys.encryptionSecretKey),
    signingPublicKey: sodium.to_hex(keys.signingPublicKey),
    signingSecretKey: sodium.to_hex(keys.signingSecretKey),
    timestamp: keys.timestamp,
  };
};

export const keysFromHex = async (hexKeys) => {
  const sodium = await getSodium();
  return {
    encryptionPublicKey: sodium.from_hex(hexKeys.encryptionPublicKey),
    encryptionSecretKey: sodium.from_hex(hexKeys.encryptionSecretKey),
    signingPublicKey: sodium.from_hex(hexKeys.signingPublicKey),
    signingSecretKey: sodium.from_hex(hexKeys.signingSecretKey),
    timestamp: hexKeys.timestamp,
  };
};

export default {
  generatePersonaKeys,
  deriveKeyFromPassphrase,
  generateNonce,
  generateXChaCha20Nonce,
  keysToHex,
  keysFromHex,
};
