export default function Loading() {
	return (
		<main className="appBoundary" aria-busy="true" aria-live="polite">
			<div className="skeletonBar skeletonTitle" />
			<div className="skeletonBar" />
			<div className="skeletonBar skeletonShort" />
		</main>
	);
}
