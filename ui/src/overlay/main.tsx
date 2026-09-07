import React from "react";
import ReactDOM from "react-dom/client";
import { FlowBar } from "./FlowBar";
import "../styles/index.css";

// The overlay window is transparent — `body.overlay` in the stylesheet keeps the
// document ground clear so only the pill paints. Without that class the overlay
// shows up as a black rectangle floating over the desktop.
document.documentElement.classList.add("overlay");
document.body.classList.add("overlay");

const style = document.createElement("style");
style.textContent = `html, body, #root { height: 100%; }`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <FlowBar />
  </React.StrictMode>,
);
