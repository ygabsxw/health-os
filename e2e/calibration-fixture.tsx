import { createRoot } from "react-dom/client";
import { Calibration } from "../src/app/lab/calibracao/Calibration";

const root = document.getElementById("fixture");
if (root) createRoot(root).render(<Calibration today="2026-12-17" />);
