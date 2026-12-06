import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/global.css";
import App from "./App";
import { SettingsApp } from "./SettingsApp";

const viewParam = new URLSearchParams(window.location.search).get("view");
const isSettingsView = viewParam === "settings";

if (isSettingsView) {
  document.documentElement.classList.add("settings-window");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isSettingsView ? <SettingsApp /> : <App />}
  </React.StrictMode>,
);
