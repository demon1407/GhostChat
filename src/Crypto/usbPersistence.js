import { getSodium } from './sodium.js';
import * as keyGen from './keyGeneration.js';
import * as encryption from './encryption.js';

export const createEncryptedPersona = async (personaData, passphrase) => {
  const sodium = await getSodium();
  const { key, salt } = await keyGen.deriveKeyFromPassphrase(passphrase);
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const plaintextBytes = sodium.from_string(JSON.stringify(personaData));
  const encryptedData = await encryption.encryptMessage(plaintextBytes, nonce, key);
  return {
    version: '1.0',
    type: 'ghostchat-persona',
    salt: sodium.to_hex(salt),
    nonce: sodium.to_hex(nonce),
    encryptedData: sodium.to_hex(encryptedData),
    createdAt: Date.now(),
    userId: personaData.username,
  };
};

export const decryptPersona = async (personaFile, passphrase) => {
  const sodium = await getSodium();
  const salt = sodium.from_hex(personaFile.salt);
  const { key } = await keyGen.deriveKeyFromPassphrase(passphrase, salt);
  const nonce = sodium.from_hex(personaFile.nonce);
  const encryptedData = sodium.from_hex(personaFile.encryptedData);
  try {
    const decryptedBytes = await encryption.decryptMessage(encryptedData, nonce, key);
    return JSON.parse(sodium.to_string(decryptedBytes));
  } catch {
    throw new Error('Failed to unlock persona. Wrong passphrase?');
  }
};

// Save encrypted persona blob to a .ghost file via OS file picker
export const savePersonaToFile = async (blob, username) => {
  const json = JSON.stringify(blob, null, 2);

  if (window.showSaveFilePicker) {
    const fh = await window.showSaveFilePicker({
      suggestedName: `ghostchat-${username}.ghost`,
      types: [{ description: 'GhostChat Persona', accept: { 'application/json': ['.ghost'] } }],
    });
    const writable = await fh.createWritable();
    await writable.write(json);
    await writable.close();
  } else {
    // Fallback for Firefox/Safari
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `ghostchat-${username}.ghost`;
    a.click();
    URL.revokeObjectURL(url);
  }
};

// Load encrypted persona blob from a .ghost file via OS file picker
export const loadPersonaFromFile = async () => {
  if (window.showOpenFilePicker) {
    const [fh] = await window.showOpenFilePicker({
      types: [{ description: 'GhostChat Persona', accept: { 'application/json': ['.ghost'] } }],
      multiple: false,
    });
    const file = await fh.getFile();
    return JSON.parse(await file.text());
  } else {
    // Fallback: <input type="file">
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.ghost,application/json';
      input.onchange = async () => {
        try {
          const text = await input.files[0].text();
          resolve(JSON.parse(text));
        } catch {
          reject(new Error('Could not read persona file.'));
        }
      };
      input.oncancel = () => reject(new Error('cancelled'));
      input.click();
    });
  }
};

export default { createEncryptedPersona, decryptPersona, savePersonaToFile, loadPersonaFromFile };
