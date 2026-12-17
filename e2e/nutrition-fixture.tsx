import { createRoot } from "react-dom/client";
import { Nutrition } from "../src/app/nutricao/Nutrition";

const root = document.getElementById("fixture");
if (root) createRoot(root).render(<Nutrition today="2026-12-17" />);
