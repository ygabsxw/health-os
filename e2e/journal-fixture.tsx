import { createRoot } from "react-dom/client";
import { Journal } from "../src/app/journal/Journal";

const root = document.getElementById("fixture");
if (root)
	createRoot(root).render(
		<Journal
			today="2025-06-02"
			initial="2025-06-01"
			zone="America/Sao_Paulo"
		/>,
	);
