/**
 * The loading screen shown while a Venue loads (PRD §9.4): what's happening
 * and how far along it is. Shown first while the 3D code itself downloads,
 * then while the Venue's configuration loads and its lighting is baked.
 */
export function VenueLoadingScreen({ venueName, fraction, step }: { venueName: string; fraction: number; step: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <section className="venue-loading" aria-label={`Loading ${venueName}`}>
      <div className="venue-loading-panel">
        <h1>Entering {venueName}</h1>
        <progress className="venue-loading-bar" max={100} value={percent} aria-label={`Loading ${venueName}`} />
        <p className="venue-loading-step" role="status">
          {step}… <span className="muted">{percent}%</span>
        </p>
      </div>
    </section>
  );
}
