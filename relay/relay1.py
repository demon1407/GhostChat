"""
Relay 1 — Entry relay (port 8001)
- Clients connect here via WebSocket to SEND packets and handshakes
- On REGISTER: stores sender pubkey → ws mapping
- On HANDSHAKE_REQUEST / HANDSHAKE_ACK: forwards to Relay 2 via HTTP
  (recipients listen on Relay 2, not Relay 1)
- On ONION_PACKET: unwraps outer seal layer → forwards inner to Relay 2 /unwrap
- GET /pubkey: clients fetch this relay's public key for onion construction
"""

import json
import os
import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from crypto_utils import unwrap_relay_layer, load_or_generate_keypair

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

KEYS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "relay_keys.json")
RELAY2_HTTP = "http://localhost:8002"

SECRET_KEY, PUBLIC_KEY = load_or_generate_keypair(KEYS_FILE, "relay1")
print(f"\n[Relay 1] Public key: {PUBLIC_KEY}\n")

# sender pubkey hex → WebSocket (senders only)
senders: dict[str, WebSocket] = {}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    client_pubkey: str | None = None

    try:
        async for raw in websocket.iter_text():
            try:
                packet = json.loads(raw)
            except Exception:
                continue

            ptype = packet.get("type")

            if ptype == "REGISTER":
                client_pubkey = packet.get("publicKey")
                if client_pubkey:
                    senders[client_pubkey] = websocket

            elif ptype in ("HANDSHAKE_REQUEST", "HANDSHAKE_ACK"):
                # Recipients are registered on Relay 2 — forward there
                try:
                    async with httpx.AsyncClient() as client:
                        await client.post(
                            f"{RELAY2_HTTP}/handshake",
                            json=packet,
                            timeout=5.0,
                        )
                except Exception as e:
                    print(f"[Relay 1] Handshake forward error: {e}")

            elif ptype == "ONION_PACKET":
                payload = packet.get("payload", {})
                layers = payload.get("onionLayers", {})
                print(f"[Relay 1] ONION_PACKET received — outer layer relayIndex={layers.get('relayIndex')}")
                try:
                    inner = unwrap_relay_layer(
                        layers["encrypted"],
                        SECRET_KEY,
                    )
                    print(f"[Relay 1] Outer layer peeled — forwarding inner blob to Relay 2")
                    print(f"[Relay 1] NOTE: Relay 1 cannot see recipient identity or message content")
                    async with httpx.AsyncClient() as client:
                        await client.post(
                            f"{RELAY2_HTTP}/unwrap",
                            json={
                                "payload": inner,
                                "sessionKeyPacket": payload.get("sessionKeyPacket"),
                            },
                            timeout=5.0,
                        )
                except Exception as e:
                    print(f"[Relay 1] Unwrap error: {e}")

    except WebSocketDisconnect:
        if client_pubkey and senders.get(client_pubkey) is websocket:
            del senders[client_pubkey]
            print(f"[Relay 1] Sender disconnected: {client_pubkey[:16]}...")


@app.get("/pubkey")
def get_pubkey():
    return {"publicKey": PUBLIC_KEY}
