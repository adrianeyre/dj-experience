import { Bar, Kbd, Stage } from './kit.ts';
import './look.css';
import './tiles.css';

// A still: the game's keyboard shortcuts overlay (press ? in the Booth),
// cropped to the three keys a first mix needs. The tile's copy names the
// other ways to play; this is the one that fits in a picture.
const ROWS = [
  { keys: ['Space'], label: 'Play/pause' },
  { keys: ['Y'], label: 'Sync to the other Deck' },
  { keys: ['←', '→'], label: 'Crossfader nudge' },
] as const;

export default function KeysTile() {
  return (
    <Stage width={372} height={236} theme="dark" fill className="dj tl tl-keys">
      {() => (
        <div className="tl-panel keys">
          <div className="keys-title">Keyboard shortcuts</div>
          {ROWS.map((row) => (
            <div key={row.label} className="keys-row">
              <Kbd keys={[...row.keys]} />
              <span className="keys-label">{row.label}</span>
            </div>
          ))}
          <div className="keys-row" aria-hidden="true">
            <span className="keys-cap-filler" />
            <Bar w={118} h={7} tone={2} />
          </div>
        </div>
      )}
    </Stage>
  );
}
