import "@fontsource-variable/golos-text";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CameraPage } from "./CameraPage.tsx";
import { ProductsPage } from "./ProductsPage.tsx";
import { RegisterPage } from "./RegisterPage.tsx";
import { StatsPage } from "./StatsPage.tsx";
import { TestPage } from "./TestPage.tsx";

const pages: Record<string, () => React.JSX.Element> = {
  "/camera": CameraPage,
  "/products": ProductsPage,
  "/test": TestPage,
  "/stats": StatsPage,
};
const Page = pages[location.pathname.replace(/\/$/, "")] ?? RegisterPage;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
