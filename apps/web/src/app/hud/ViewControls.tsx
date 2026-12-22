import { useSetState } from '../game.ts';
import { useView, view } from './view.ts';

/** Hide the HUD and full screen, in the HUD beside Home while a Set is played. */
export function ViewControls() {
  const { phase } = useSetState();
  const { fullScreen } = useView();
  if (phase !== 'playing') return null;
  return (
    <div className="view-controls" role="group" aria-label="View">
      <button type="button" className="view-control" onClick={() => view.toggleHud()}>
        Hide HUD <kbd aria-hidden="true">U</kbd>
      </button>
      {view.canFullScreen() && (
        <button type="button" className="view-control" onClick={() => void view.toggleFullScreen()}>
          {fullScreen ? 'Exit full screen' : 'Full screen'} <kbd aria-hidden="true">⇧F</kbd>
        </button>
      )}
    </div>
  );
}

/** With the HUD hidden, the one thing left over the Booth: a faint button to bring it back. */
export function ShowHudButton() {
  const { phase } = useSetState();
  const { hudHidden } = useView();
  if (phase !== 'playing' || !hudHidden) return null;
  return (
    <button type="button" className="view-control view-show-hud" onClick={() => view.toggleHud()}>
      Show HUD <kbd aria-hidden="true">U</kbd>
    </button>
  );
}
