import type { ComponentProps } from "react";

// The standalone dashboard fixture runs without the Next router.
export default function LinkFixture(props: ComponentProps<"a">) {
	return <a {...props} />;
}
