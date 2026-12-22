import { Bar, Button, Stage } from './kit.ts';
import './look.css';
import './tiles.css';

// A still: the Booth's recorder mid-Set, as the HUD shows it. The live
// recording leads; the Set recorded before it sits underneath, ready to
// download with its Tracklist.
export default function RecordTile() {
  return (
    <Stage width={372} height={236} theme="dark" fill className="dj tl tl-record">
      {() => (
        <div className="tl-panel rec">
          <div className="rec-head">
            <span className="rec-title">Record</span>
            <span className="rec-live">
              <span className="rec-dot" aria-hidden="true" />
              Recording 42:18
            </span>
          </div>
          <Button size="small">Stop recording</Button>
          <div className="rec-file">
            <span className="rec-file__name">38:05 · WAV · 384.2 MB</span>
            <span className="rec-file__actions" aria-hidden="true">
              <Bar w={96} h={6} tone={2} />
              <Bar w={84} h={6} tone={2} />
            </span>
          </div>
        </div>
      )}
    </Stage>
  );
}
