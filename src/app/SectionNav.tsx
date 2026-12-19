import { Icon } from "./dashboard/ui";

const routes = [
	["/", "today", "Hoje"],
	["/?view=sleep", "sleep", "Sono"],
	["/treinos", "lift", "Treinos"],
	["/nutricao", "food", "Nutrição"],
	["/insights", "trend", "Insights"],
] as const;
export function SectionNav({ active }: { active: string }) {
	return (
		<nav aria-label="Áreas do Health OS" className="sectionNav">
			{routes.map(([href, icon, title]) => (
				<a
					key={href}
					href={href}
					aria-current={href === active ? "page" : undefined}
				>
					<Icon name={icon} />
					{title}
				</a>
			))}
		</nav>
	);
}
