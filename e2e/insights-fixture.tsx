import { createRoot } from "react-dom/client";
import { Insights } from "../src/app/insights/Insights";

const root = document.getElementById("fixture");
if (root) createRoot(root).render(<Insights today="2026-12-17" />);
