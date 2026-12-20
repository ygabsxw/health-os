"use client";
import Link from "next/link";
import { useRef } from "react";
import { Brand } from "./Brand";
import { Icon } from "./dashboard/ui";

const primaryRoutes = [
	["/", "today", "Hoje"],
	["/treinos", "lift", "Treinos"],
	["/nutricao", "food", "Nutrição"],
	["/journal", "journal", "Diário"],
	["/insights", "trend", "Insights"],
] as const;

const accountRoute = ["/configuracoes", "gear", "Configurações"] as const;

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
	function item([url, icon, title]:
		| (typeof primaryRoutes)[number]
		| typeof accountRoute) {
		const contents = (
			<>
				<Icon name={icon} size={19} />
				{title}
			</>
		);
		const isCurrent =
			active === url ||
			(url === "/" && (active === "/?view=sleep" || active === "/energia")) ||
			(url === "/configuracoes" &&
				(active === "/lab" || active === "/lab/calibracao"));
		const current = isCurrent ? "page" : undefined;
		if (onView && icon === "today")
			return (
				<button
					key={url}
					type="button"
					aria-current={current}
					onClick={() => onView("today")}
				>
					{contents}
				</button>
			);
		const href =
			day && (icon === "food" || icon === "journal")
				? `${url}?day=${day}`
				: url;
		return (
			<Link key={url} href={href} aria-current={current}>
				{contents}
			</Link>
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
				{primaryRoutes.slice(0, 3).map(item)}
				<span>Acompanhamento</span>
				{primaryRoutes.slice(3).map(item)}
				<div className="sideAccount">
					{item(accountRoute)}
					{logout}
				</div>
			</div>
			<div className="bottomMenu">
				{primaryRoutes.slice(0, 4).map(item)}
				<button
					type="button"
					aria-haspopup="dialog"
					aria-current={
						active === "/insights" ||
						active === "/configuracoes" ||
						active === "/lab"
							? "true"
							: undefined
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
				{item(primaryRoutes[4])}
				{item(accountRoute)}
				<Link href="/energia">
					<Icon name="bolt" size={19} />
					Energia
				</Link>
				<Link href="/lab">
					<Icon name="lab" size={19} />
					Avançado (Lab)
				</Link>
				{logout}
			</dialog>
		</nav>
	);
}
