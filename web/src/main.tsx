import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";
import { App } from "./App";
import { installScale } from "./ui/scale";
import { missingFeatures, Problem } from "./ui/Problem";
import { copy } from "./copy";
installScale();

const missing = missingFeatures();
createRoot(document.getElementById("root")!).render(
  <StrictMode>{missing ? <Problem title={copy.problem.browserTitle} line={copy.problem.browserLine(missing)} home={false} /> : <App />}</StrictMode>,
);
