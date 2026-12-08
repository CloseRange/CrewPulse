export default function AppLoading() {
  return (
    <div aria-label="Loading workspace" className="loading-view" role="status">
      <div className="skeleton skeleton-heading" />
      <div className="skeleton skeleton-description" />
      <div className="skeleton-grid">
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
      <div className="skeleton skeleton-section" />
    </div>
  );
}
