import React, { useEffect, useState, useRef, useCallback } from "react";
import hackerIcon from "../assets/hacker icon.webp";
import exportIcon from "../assets/mdi--export.svg";
import importIcon from "../assets/iconoir--import.svg";
import sendIcon from "../assets/material-symbols-light--send-outline.svg";
import barsIcon from "../assets/uil--bars.svg";
import "./ChatUI.css";
import { getSodium } from "../Crypto/sodium.js";
import {
  createRelayConnection,
  fetchRelayPublicKeys,
} from "../Network/relayClient.js";
import { createHandshakeManager } from "../Network/handshakeManager.js";
import {
  createOnionPacket,
  extractMessageFromOnion,
} from "../Crypto/onionRouting.js";

export default function ChatUI({ persona, onLogout }) {
  const [message, setMessage] = useState("");
  const [contacts, setContacts] = useState([]);
  const [selectedContact, setSelectedContact] = useState(null);
  const [messages, setMessages] = useState({}); // { contactPubKeyHex: [{text, from, direction, timestamp}] }
  const [relayStatus, setRelayStatus] = useState("disconnected");
  const [handshakeStates, setHandshakeStates] = useState({});
  const [menuOpen, setMenuOpen] = useState(false);

  const relayRef = useRef(null);
  const menuRef = useRef(null);
  const handshakeRef = useRef(null);
  const relayKeysRef = useRef(null); // { relay1PublicKey, relay2PublicKey }

  // Initialise relay + handshake manager once persona is available
  useEffect(() => {
    if (!persona?.keys) return;

    getSodium().then((sodium) => {
      const myPubKeyHex = sodium.to_hex(persona.keys.encryptionPublicKey);

      // Fetch relay public keys for onion packet construction
      fetchRelayPublicKeys()
        .then((keys) => {
          relayKeysRef.current = keys;
        })
        .catch(() => {
          /* relays not up yet — keys fetched on next send */
        });

      const relay = createRelayConnection(myPubKeyHex, {
        onStatusChange: setRelayStatus,

        onHandshakeRequest: (packet) => {
          handshakeRef.current?.handleIncomingRequest(packet);
        },

        onHandshakeAck: (packet) => {
          handshakeRef.current?.handleIncomingAck(packet);
        },

        onMessage: async (packet) => {
          try {
            const sodium = await getSodium();
            const decrypted = await extractMessageFromOnion(
              packet,
              persona.keys.encryptionPublicKey,
              persona.keys.encryptionSecretKey,
            );
            const text = sodium.to_string(decrypted);
            const senderKey = packet.payload?.senderPublicKey ?? "unknown";
            setMessages((prev) => {
              const thread = prev[senderKey] ?? [];
              return {
                ...prev,
                [senderKey]: [
                  ...thread,
                  {
                    text,
                    from: senderKey,
                    direction: "in",
                    timestamp: Date.now(),
                  },
                ],
              };
            });
          } catch (err) {
            console.error("Message decryption failed:", err);
          }
        },
      });

      const handshake = createHandshakeManager(relay, (pubKeyHex, state) => {
        setHandshakeStates((prev) => ({ ...prev, [pubKeyHex]: state }));
      });

      relayRef.current = relay;
      handshakeRef.current = handshake;
    });

    return () => {
      relayRef.current?.close();
    };
  }, [persona]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!message.trim() || !selectedContact) return;

    const text = message;
    setMessage("");

    try {
      const sodium = await getSodium();

      // Fetch relay keys if not yet loaded
      if (!relayKeysRef.current) {
        relayKeysRef.current = await fetchRelayPublicKeys();
      }

      const { relay1PublicKey, relay2PublicKey } = relayKeysRef.current;

      console.log("[send] relay1PublicKey:", relay1PublicKey);
      console.log("[send] relay2PublicKey:", relay2PublicKey);
      console.log(
        "[send] selectedContact.encryptionPublicKey:",
        selectedContact.encryptionPublicKey,
      );
      console.log(
        "[send] persona.keys.encryptionPublicKey:",
        persona.keys.encryptionPublicKey,
      );

      const onionPacket = await createOnionPacket(
        sodium.from_string(text),
        [sodium.from_hex(relay1PublicKey), sodium.from_hex(relay2PublicKey)],
        sodium.from_hex(selectedContact.encryptionPublicKey),
        persona.keys.encryptionPublicKey,
      );

      const sent = relayRef.current?.sendOnionPacket(
        selectedContact.encryptionPublicKey,
        onionPacket,
      );
      if (!sent) throw new Error("Relay not connected");

      const contactKey = selectedContact.encryptionPublicKey;
      setMessages((prev) => {
        const thread = prev[contactKey] ?? [];
        return {
          ...prev,
          [contactKey]: [
            ...thread,
            { text, direction: "out", timestamp: Date.now() },
          ],
        };
      });
    } catch (err) {
      console.error("Send failed:", err);
      setMessage(text);
    }
  };

  const handleHandshake = useCallback((contact) => {
    handshakeRef.current?.initiateHandshake(contact.encryptionPublicKey);
  }, []);

  const handleExportCard = async () => {
    if (!persona) return;
    const sodium = await getSodium();
    const card = {
      username: persona.username,
      encryptionPublicKey: sodium.to_hex(persona.keys.encryptionPublicKey),
      signingPublicKey: sodium.to_hex(persona.keys.signingPublicKey),
      createdAt: Date.now(),
    };
    const blob = new Blob([JSON.stringify(card, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ghostchat-${persona.username}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadContactsDir = async () => {
    if (!window.showDirectoryPicker) {
      alert(
        "Your browser does not support folder picking. Please use Chrome or Edge.",
      );
      return;
    }
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: "read" });
      const loaded = [];
      for await (const [name, handle] of dirHandle.entries()) {
        if (handle.kind === "file" && name.endsWith(".json")) {
          try {
            const file = await handle.getFile();
            const card = JSON.parse(await file.text());
            if (
              card.username &&
              card.encryptionPublicKey &&
              card.signingPublicKey
            ) {
              loaded.push(card);
            }
          } catch {
            // skip malformed files
          }
        }
      }
      setContacts(loaded);
    } catch (err) {
      if (err.name !== "AbortError") {
        console.error("Failed to load contacts:", err);
        alert("Failed to load contacts: " + err.message);
      }
    }
  };

  const getHandshakeLabel = (pubKey) => {
    const state = handshakeStates[pubKey];
    switch (state) {
      case "pending":
        return "Connecting...";
      case "succeeded":
        return "Handshake succeeded";
      case "failed":
        return "Handshake failed";
      default:
        return null;
    }
  };

  const isContactReady = (contact) =>
    handshakeStates[contact.encryptionPublicKey] === "succeeded";

  return (
    <div className="chat-container">
      <div className="sidebar">
        <div className="profile-circle">
          <img src={hackerIcon} alt="User" className="profile-img" />
        </div>

        <div className="welcome-text">
          {persona ? "Welcome " + persona.username : "Welcome user"}
        </div>

        <div className={`relay-status relay-status--${relayStatus}`}>
          {relayStatus === "connected" ? "● online" : "○ offline"}
        </div>

        <div className="contacts-label">Contacts :</div>

        <div className="contacts-area">
          {contacts.map((c) => {
            const state = handshakeStates[c.encryptionPublicKey] || "idle";
            const label = getHandshakeLabel(c.encryptionPublicKey);
            return (
              <div
                key={c.username}
                className={`contact-item${selectedContact?.username === c.username ? " active" : ""}`}
                onClick={() => setSelectedContact(c)}
              >
                <span className="contact-name">{c.username}</span>
                <button
                  className={`handshake-btn handshake-btn--${state}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleHandshake(c);
                  }}
                  disabled={state === "pending" || state === "succeeded"}
                  title="Initiate handshake"
                >
                  {state === "pending" ? "..." : "⇋"}
                </button>
              </div>
            );
          })}
        </div>

        <div className="sidebar-actions">
          <button
            className="action-btn"
            onClick={handleExportCard}
            title="Export my contact card"
          >
            <img src={exportIcon} alt="Export" width="43" height="43" />
          </button>

          <button
            className="action-btn"
            onClick={handleLoadContactsDir}
            title="Load contacts from folder"
          >
            <img src={importIcon} alt="Import" width="43" height="43" />
          </button>
        </div>
      </div>

      <div className="chat-panel">
        <div className="menu-wrapper" ref={menuRef}>
          <button
            className="menu-btn"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <img src={barsIcon} alt="Menu" width="24" height="24" />
          </button>
          {menuOpen && (
            <div className="menu-dropdown">
              <button
                className="menu-dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout?.();
                }}
              >
                Logout
              </button>
            </div>
          )}
        </div>

        {selectedContact && (
          <div
            className={`handshake-banner handshake-banner--${handshakeStates[selectedContact.encryptionPublicKey] || "idle"}`}
          >
            {getHandshakeLabel(selectedContact.encryptionPublicKey) ||
              "Click ⇋ to initiate handshake"}
          </div>
        )}

        <div className="messages-area">
          {(messages[selectedContact?.encryptionPublicKey] ?? []).map(
            (m, i) => (
              <div key={i} className="irc-line">
                <span className="irc-username">
                  {m.direction === "out"
                    ? persona?.username
                    : (contacts.find((c) => c.encryptionPublicKey === m.from)
                        ?.username ?? m.from?.slice(0, 8))}
                  :
                </span>
                <span className="irc-text">{m.text}</span>
              </div>
            ),
          )}
        </div>

        <form onSubmit={handleSendMessage} className="message-input-form">
          <input
            type="text"
            placeholder={
              !selectedContact
                ? "Select a contact to start chatting..."
                : !isContactReady(selectedContact)
                  ? "Complete handshake to start chatting..."
                  : `Message ${selectedContact.username}...`
            }
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="message-input"
            disabled={!selectedContact || !isContactReady(selectedContact)}
          />
          <button
            type="submit"
            className="send-btn"
            disabled={!selectedContact || !isContactReady(selectedContact)}
          >
            <img src={sendIcon} alt="Send" width="24" height="24" />
          </button>
        </form>
      </div>
    </div>
  );
}
