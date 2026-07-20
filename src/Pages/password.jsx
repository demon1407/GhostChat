import React, { useState } from "react";
import hackerIcon from "../assets/hacker icon.webp";
import "./password.css";
import { decryptPersona, loadPersonaFromFile } from "../Crypto/usbPersistence.js";
import { keysFromHex } from "../Crypto/keyGeneration.js";

export default function PasswordVerification({ onSuccess, onSwitchToCreate }) {
  const [password, setPassword] = useState("");
  const [personaBlob, setPersonaBlob] = useState(null);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);

  const handleLoadFile = async () => {
    setError("");
    try {
      const blob = await loadPersonaFromFile();
      if (blob?.type !== "ghostchat-persona") {
        setError("Invalid persona file.");
        return;
      }
      setPersonaBlob(blob);
      setFilename(blob.userId ? `${blob.userId}.ghost` : "persona.ghost");
    } catch (err) {
      if (err.name === 'AbortError' || err.message === 'cancelled') return;
      setError("Could not read persona file.");
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!personaBlob) { setError("Load your persona file first."); return; }
    setIsUnlocking(true);
    setError("");
    try {
      const personaData = await decryptPersona(personaBlob, password);
      const keys = await keysFromHex(personaData.keys);
      onSuccess({ username: personaData.username, keys });
    } catch {
      setError("Wrong passphrase.");
    } finally {
      setIsUnlocking(false);
    }
  };

  return (
    <div className="verification-container">
      <div className="verification-frame">
        <div className="profile-image-wrapper">
          <img src={hackerIcon} alt="Profile" className="profile-image" />
        </div>

        <form onSubmit={handleVerify} className="login-form">
          <button
            type="button"
            className="verification-button"
            onClick={handleLoadFile}
            disabled={isUnlocking}
          >
            {filename ? filename : "Load Persona File"}
          </button>

          <p className="input-label">Passphrase</p>
          <input
            type="password"
            placeholder="Passphrase"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-field"
            required
            disabled={isUnlocking || !personaBlob}
          />
          {error && <p className="error-text">{error}</p>}
          <button
            type="submit"
            className="verification-button"
            disabled={isUnlocking || !personaBlob}
          >
            {isUnlocking ? "Unlocking..." : "Unlock Identity"}
          </button>
          <p className="switch-link" onClick={onSwitchToCreate}>
            New user? Create a persona
          </p>
        </form>
      </div>
    </div>
  );
}
