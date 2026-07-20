// Relay URLs — use localhost for dev, .onion addresses for production
export const RELAY1_URL = 'ws://localhost:8001/ws';
export const RELAY2_URL = 'ws://localhost:8002/ws';

export const HANDSHAKE_TIMEOUT_MS = 10000;

// Argon2id parameters — switch to SENSITIVE for Live OS deployment
export const ARGON2_OPSLIMIT = 'MODERATE';
export const ARGON2_MEMLIMIT = 'MODERATE';
