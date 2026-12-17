// Browser-only component mount. Never imported by Next, no auth shortcut.
import { createRoot } from "react-dom/client";
import { Dashboard } from "../src/app/dashboard/Dashboard";

const root = document.getElementById("fixture");
if (root) createRoot(root).render(<Dashboard timezone="America/Sao_Paulo" />);
