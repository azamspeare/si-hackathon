import "@fontsource-variable/golos-text";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { StatsPage } from "./StatsPage.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{location.pathname === "/stats" ? <StatsPage /> : <App />}</StrictMode>,
);
