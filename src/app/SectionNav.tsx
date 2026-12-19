"use client";
import { useRef } from "react";
import { Brand } from "./Brand";
import { Icon } from "./dashboard/ui";

const routes = [
	["/", "today", "Hoje"],
	["/?view=sleep", "sleep", "Sono"],
	["/treinos", "lift", "Treinos"],
	["/nutricao", "food", "Nutrição"],
	["/energia", "bolt", "Energia"],
	["/journal", "journal", "Diário"],
	["/insights", "trend", "Insights"],
	["/lab", "lab", "Algorithm Lab"],
	["/configuracoes", "gear", "Configurações"],
] as const;

export function SectionNav({
	active,
	day,
	onView,
}: {
	active: string;
	day?: string;
	onView?: (view: "today" | "sleep") => void;
}) {
	const menu = useRef<HTMLDialogElement>(null);
	function item([url, icon, title]: (typeof routes)[number]) {
		const contents = (
			<>
				<Icon name={icon} size={19} />
				{title}
			</>
		);
		const current = active === url ? "page" : undefined;
		if (onView && (icon === "today" || icon === "sleep"))
			return (
				<button
					key={url}
					type="button"
					aria-current={current}
					onClick={() => onView(icon)}
				>
					{contents}
				</button>
			);
		const href =
			day && ["food", "bolt", "journal"].includes(icon)
				? `${url}?day=${day}`
				: url;
		return (
			<a key={url} href={href} aria-current={current}>
				{contents}
			</a>
		);
	}
	const logout = (
		<form method="post" action="/api/auth/logout">
			<button type="submit">
				<Icon name="logout" size={19} />
				Sair
			</button>
		</form>
	);
	return (
		<nav className="sectionNav" aria-label="Principal">
			<div className="sideMenu">
				<Brand />
				<span>Meu dia</span>
				{routes.slice(0, 5).map(item)}
				<span>Acompanhamento</span>
				{routes.slice(5, 8).map(item)}
				<div className="sideAccount">
					{item(routes[8])}
					{logout}
				</div>
			</div>
			<div className="bottomMenu">
				{routes.slice(0, 4).map(item)}
				<button
					type="button"
					aria-haspopup="dialog"
					aria-current={
						routes.slice(4).some(([url]) => url === active) ? "true" : undefined
					}
					onClick={() => menu.current?.showModal()}
				>
					<Icon name="more" />
					Mais
				</button>
			</div>
			<dialog ref={menu} aria-label="Mais áreas">
				<div className="menuTitle">
					Health OS
					<button
						type="button"
						aria-label="Fechar menu"
						onClick={() => menu.current?.close()}
					>
						<Icon name="close" />
					</button>
				</div>
				{routes.slice(4).map(item)}
				{logout}
			</dialog>
		</nav>
	);
}
