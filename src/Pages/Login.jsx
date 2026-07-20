import React, { useState } from "react";
import hackerIcon from "../assets/hacker icon.webp";
import "./Login.css";
import { generatePersonaKeys, keysToHex } from "../Crypto/keyGeneration.js";
import { createEncryptedPersona, savePersonaToFile } from "../Crypto/usbPersistence.js";

export default function Login({ onSuccess, onSwitchToLoad }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsGenerating(true);
    setError("");
    try {
      const keys = await generatePersonaKeys();
      const hexKeys = await keysToHex(keys);
      const blob = await createEncryptedPersona({ username, keys: hexKeys }, password);
      await savePersonaToFile(blob, username);
      onSuccess({ username, keys });
    } catch (err) {
      if (err.name === 'AbortError' || err.message === 'cancelled') return;
      setError("Failed to create identity. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-frame">
        <div className="profile-image-wrapper">
          <img src={hackerIcon} alt="Profile" className="profile-image" />
        </div>

        <form onSubmit={handleLogin} className="login-form">
          <p className="input-label">Username</p>
          <input
            type="text"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="input-field"
            required
            disabled={isGenerating}
          />
          <p className="input-label">Passphrase</p>
          <input
            type="password"
            placeholder="Passphrase"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-field"
            required
            disabled={isGenerating}
          />
          {error && <p className="error-text">{error}</p>}
          <button type="submit" className="login-button" disabled={isGenerating}>
            {isGenerating ? "Generating keys..." : "Initialize Identity"}
          </button>
          <p className="switch-link" onClick={onSwitchToLoad}>
            Already have a persona? Load it
          </p>
        </form>
      </div>
    </div>
  );
}
