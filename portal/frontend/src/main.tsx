import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./academy.css";
import "./cyberquest.css";
import "./participant.css";

// The invitation stays in this tab across sign-in, registration and profile setup.
const invite = location.hash.match(/^#join=([A-Za-z0-9_-]{32})$/);
if (location.pathname === "/cabinet" && invite) {
  sessionStorage.setItem("cq-team-invite", invite[1]);
  history.replaceState(history.state, "", "/cabinet");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
