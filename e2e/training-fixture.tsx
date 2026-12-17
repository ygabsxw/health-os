// Isolated browser fixture with no authentication shortcut.
import { createRoot } from "react-dom/client";
import { Training } from "../src/app/treinos/Training";

const root = document.getElementById("fixture");
if (root) createRoot(root).render(<Training timezone="America/Sao_Paulo" />);
