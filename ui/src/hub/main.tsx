import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "../styles/index.css";

// The stylesheet owns the reset, the tokens and the CRT vocabulary. Only the
// full-height chain lives here, because #root is per-entry.
const style = document.createElement("style");
style.textContent = `html, body, #root { height: 100%; }`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
