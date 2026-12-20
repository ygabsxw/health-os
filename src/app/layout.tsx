import "./style.css";
import "./interface.css";
import "./studio.css";
import "./experience.css";
import { Device } from "./Device";
export const viewport = { themeColor: "#090b10", viewportFit: "cover" };
export const metadata = {
	title: "Health OS",
	icons: { icon: "/health.svg", apple: "/health-180.png" },
	appleWebApp: {
		capable: true,
		title: "Health OS",
		statusBarStyle: "black-translucent",
	},
	robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="pt-BR">
			<body>
				<Device />
				{children}
			</body>
		</html>
	);
}
