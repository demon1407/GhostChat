import { generatePersonaKeys, keysToHex, keysFromHex } from '../keyGeneration.js';
import { createEncryptedPersona, decryptPersona } from '../usbPersistence.js';
import { getSodium } from '../sodium.js';

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ ${label}`);
    failed++;
  }
}

async function testKeyGeneration() {
  console.log('\n[1] Key Generation');
  const keys = await generatePersonaKeys();

  assert(keys.encryptionPublicKey instanceof Uint8Array, 'encryptionPublicKey is Uint8Array');
  assert(keys.encryptionSecretKey instanceof Uint8Array, 'encryptionSecretKey is Uint8Array');
  assert(keys.signingPublicKey instanceof Uint8Array, 'signingPublicKey is Uint8Array');
  assert(keys.signingSecretKey instanceof Uint8Array, 'signingSecretKey is Uint8Array');
  assert(keys.encryptionPublicKey.length === 32, 'encryptionPublicKey is 32 bytes');
  assert(keys.signingPublicKey.length === 32, 'signingPublicKey is 32 bytes');
}

async function testKeysHexRoundTrip() {
  console.log('\n[2] Keys Hex Round-Trip');
  const sodium = await getSodium();
  const keys = await generatePersonaKeys();
  const hex = await keysToHex(keys);
  const restored = await keysFromHex(hex);

  assert(typeof hex.encryptionPublicKey === 'string', 'hex encryptionPublicKey is string');
  assert(
    sodium.to_hex(restored.encryptionPublicKey) === hex.encryptionPublicKey,
    'encryptionPublicKey survives hex round-trip',
  );
  assert(
    sodium.to_hex(restored.encryptionSecretKey) === hex.encryptionSecretKey,
    'encryptionSecretKey survives hex round-trip',
  );
  assert(
    sodium.to_hex(restored.signingPublicKey) === hex.signingPublicKey,
    'signingPublicKey survives hex round-trip',
  );
}

async function testPersonaEncryptDecrypt() {
  console.log('\n[3] Persona Encrypt → Decrypt Round-Trip');
  const keys = await generatePersonaKeys();
  const hexKeys = await keysToHex(keys);
  const personaData = { username: 'alice', keys: hexKeys };
  const passphrase = 'correct-horse-battery-staple';

  const blob = await createEncryptedPersona(personaData, passphrase);

  assert(blob.version === '1.0', 'blob has version field');
  assert(blob.type === 'ghostchat-persona', 'blob has correct type');
  assert(typeof blob.salt === 'string' && blob.salt.length > 0, 'blob has salt');
  assert(typeof blob.encryptedData === 'string' && blob.encryptedData.length > 0, 'blob has encryptedData');

  const decrypted = await decryptPersona(blob, passphrase);

  assert(decrypted.username === personaData.username, 'username matches after decrypt');
  assert(
    decrypted.keys.encryptionPublicKey === hexKeys.encryptionPublicKey,
    'encryptionPublicKey matches after decrypt',
  );
  assert(
    decrypted.keys.signingPublicKey === hexKeys.signingPublicKey,
    'signingPublicKey matches after decrypt',
  );
}

async function testWrongPassphraseFails() {
  console.log('\n[4] Wrong Passphrase Throws');
  const keys = await generatePersonaKeys();
  const hexKeys = await keysToHex(keys);
  const blob = await createEncryptedPersona({ username: 'bob', keys: hexKeys }, 'right-password');

  let threw = false;
  try {
    await decryptPersona(blob, 'wrong-password');
  } catch {
    threw = true;
  }
  assert(threw, 'decryptPersona throws on wrong passphrase');
}

export async function runTests() {
  console.log('=== GhostChat Crypto Round-Trip Tests ===');
  try {
    await testKeyGeneration();
    await testKeysHexRoundTrip();
    await testPersonaEncryptDecrypt();
    await testWrongPassphraseFails();
  } catch (err) {
    console.error('Unexpected error:', err);
    failed++;
  }
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  return failed === 0;
}

// Auto-run when executed directly (node or vite script runner)
runTests().then((ok) => {
  if (typeof process !== 'undefined') process.exit(ok ? 0 : 1);
});
