"""
Relay 2 — Exit relay (port 8002)
- Clients connect here via WebSocket to RECEIVE messages and handshakes
- On REGISTER: stores receiver pubkey → ws mapping
- POST /unwrap: called by Relay 1 with inner onion payload
  Unwraps seal layer → delivers MESSAGE to recipient's ws
- POST /handshake: called by Relay 1 to route handshake packets to recipients
- GET /pubkey: clients fetch this relay's public key for onion construction
- Relay 2 never sees the sender's identity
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

SECRET_KEY, PUBLIC_KEY = load_or_generate_keypair(KEYS_FILE, "relay2")
print(f"\n[Relay 2] Public key: {PUBLIC_KEY}\n")

# receiver pubkey hex → WebSocket (receivers only)
receivers: dict[str, WebSocket] = {}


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

            if packet.get("type") == "REGISTER":
                client_pubkey = packet.get("publicKey")
                if client_pubkey:
                    receivers[client_pubkey] = websocket

    except WebSocketDisconnect:
        if client_pubkey and receivers.get(client_pubkey) is websocket:
            del receivers[client_pubkey]
            print(f"[Relay 2] Receiver disconnected: {client_pubkey[:16]}...")


class UnwrapBody(BaseModel):
    payload: dict
    sessionKeyPacket: dict


@app.post("/unwrap")
async def unwrap(body: UnwrapBody):
    """Relay 1 forwards the inner onion payload here to be unwrapped and delivered."""
    recipient_pubkey = None
    try:
        payload = body.payload
        print(f"[Relay 2] /unwrap received — payload fields: {list(payload.keys())}")

        if "encrypted" in payload:
            print(f"[Relay 2] Inner layer still sealed — peeling with Relay 2 secret key")
            inner = unwrap_relay_layer(payload["encrypted"], SECRET_KEY)
        else:
            inner = payload

        recipient_pubkey = inner.get("recipientPublicKey")
        print(f"[Relay 2] Recipient pubkey visible after peel: {recipient_pubkey[:16] if recipient_pubkey else 'None'}...")
        print(f"[Relay 2] NOTE: Relay 2 sees recipient identity but NOT sender identity or plaintext")
        if not recipient_pubkey:
            return {"status": "error", "message": "no recipientPublicKey"}

        ws = receivers.get(recipient_pubkey)
        if ws:
            print(f"[Relay 2] Recipient connected — delivering MESSAGE packet")
            await ws.send_text(json.dumps({
                "type": "MESSAGE",
                "payload": inner,
                "sessionKeyPacket": body.sessionKeyPacket,
            }))
            return {"status": "delivered"}

        print(f"[Relay 2] Recipient not connected")
        return {"status": "recipient_not_connected"}

    except Exception as e:
        print(f"[Relay 2] Unwrap error: {e}")
        if recipient_pubkey:
            receivers.pop(recipient_pubkey, None)
        return {"status": "error", "message": str(e)}


@app.post("/handshake")
async def handshake(packet: dict):
    """Relay 1 forwards handshake packets here to reach recipients on Relay 2."""
    to = packet.get("to")
    ws = receivers.get(to) if to else None
    if ws:
        try:
            await ws.send_text(json.dumps(packet))
            return {"status": "delivered"}
        except Exception as e:
            print(f"[Relay 2] Handshake deliver error: {e}")
            receivers.pop(to, None)
            return {"status": "recipient_disconnected"}
    return {"status": "recipient_not_connected"}


@app.get("/pubkey")
def get_pubkey():
    return {"publicKey": PUBLIC_KEY}
