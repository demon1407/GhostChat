import { useState } from "react";
import Login from "./Pages/Login";
import PasswordVerification from "./Pages/password";
import ChatUI from "./Pages/ChatUI";
import "./App.css";

function App() {
  const [page, setPage] = useState("unlock");
  const [persona, setPersona] = useState(null);

  const handleSuccess = (p) => {
    setPersona(p);
    setPage("chat");
  };

  if (page === "login")
    return (
      <Login
        onSuccess={handleSuccess}
        onSwitchToLoad={() => setPage("unlock")}
      />
    );

  if (page === "unlock")
    return (
      <PasswordVerification
        onSuccess={handleSuccess}
        onSwitchToCreate={() => setPage("login")}
      />
    );

  return (
    <ChatUI
      persona={persona}
      onLogout={() => {
        setPersona(null);
        setPage("unlock");
      }}
    />
  );
}

export default App;
