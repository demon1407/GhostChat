import { getSodium } from "./sodium.js";

export const encryptMessage = async (
  message,
  nonce,
  key,
  additionalData = null,
) => {
  const sodium = await getSodium();
  return sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    message,
    additionalData,
    null,
    nonce,
    key,
  );
};

export const decryptMessage = async (
  ciphertext,
  nonce,
  key,
  additionalData = null,
) => {
  const sodium = await getSodium();
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    ciphertext,
    additionalData,
    nonce,
    key,
  );
};

export const encryptToPublicKey = async (
  message,
  recipientPublicKey,
  senderSecretKey,
) => {
  const sodium = await getSodium();
  const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES);
  const ciphertext = sodium.crypto_box(
    message,
    nonce,
    recipientPublicKey,
    senderSecretKey,
  );
  return { ciphertext, nonce };
};

export const decryptFromPublicKey = async (
  ciphertext,
  nonce,
  senderPublicKey,
  recipientSecretKey,
) => {
  const sodium = await getSodium();
  return sodium.crypto_box_open(
    ciphertext,
    nonce,
    senderPublicKey,
    recipientSecretKey,
  );
};

export const encryptionToJSON = async (encryptionResult) => {
  const sodium = await getSodium();
  return {
    ciphertext: sodium.to_hex(encryptionResult.ciphertext),
    nonce: sodium.to_hex(encryptionResult.nonce),
  };
};

export const encryptionFromJSON = async (jsonData) => {
  const sodium = await getSodium();
  return {
    ciphertext: sodium.from_hex(jsonData.ciphertext),
    nonce: sodium.from_hex(jsonData.nonce),
  };
};

export default {
  encryptMessage,
  decryptMessage,
  encryptToPublicKey,
  decryptFromPublicKey,
  encryptionToJSON,
  encryptionFromJSON,
};
