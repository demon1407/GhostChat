import json
import os
import nacl.public
import nacl.encoding


def unwrap_relay_layer(encrypted_hex: str, relay_secret_key_hex: str) -> dict:
    """
    Unwrap one onion layer using SealedBox.
    Relay only needs its own secret key — sender identity is never revealed.
    """
    print(f"[RELAY CRYPTO] Unwrapping layer — sealed blob: {encrypted_hex[:32]}...")
    relay_sk = nacl.public.PrivateKey(bytes.fromhex(relay_secret_key_hex))
    box = nacl.public.SealedBox(relay_sk)
    decrypted = box.decrypt(bytes.fromhex(encrypted_hex))
    result = json.loads(decrypted.decode("utf-8"))
    keys_visible = [k for k in result.keys()]
    print(f"[RELAY CRYPTO] Layer opened — fields visible to this relay: {keys_visible}")
    return result


def load_or_generate_keypair(keys_file: str, relay_name: str) -> tuple[str, str]:
    """Load keypair from file or generate and save a new one."""
    if os.path.exists(keys_file):
        with open(keys_file) as f:
            data = json.load(f)
        if relay_name in data:
            entry = data[relay_name]
            return entry["secret"], entry["public"]

    private_key = nacl.public.PrivateKey.generate()
    secret_hex = private_key.encode(nacl.encoding.HexEncoder).decode()
    public_hex = private_key.public_key.encode(nacl.encoding.HexEncoder).decode()

    data = {}
    if os.path.exists(keys_file):
        with open(keys_file) as f:
            data = json.load(f)

    data[relay_name] = {"secret": secret_hex, "public": public_hex}
    with open(keys_file, "w") as f:
        json.dump(data, f, indent=2)

    return secret_hex, public_hex
