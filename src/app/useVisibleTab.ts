import { useEffect } from "react";

// Adjust only the horizontal rail, keeping the page at the user's reading position.
export function useVisibleTab(selected: string) {
	useEffect(() => {
		if (!selected) return;
		const tab = document.querySelector<HTMLElement>(
			".workspace nav.toggle [aria-pressed=true]",
		);
		const rail = tab?.parentElement;
		if (!tab || !rail || rail.scrollWidth <= rail.clientWidth) return;
		const bounds = rail.getBoundingClientRect();
		const item = tab.getBoundingClientRect();
		if (item.left < bounds.left + 8 || item.right > bounds.right - 8)
			rail.scrollLeft +=
				item.left - bounds.left + (item.width - bounds.width) / 2;
	}, [selected]);
}
