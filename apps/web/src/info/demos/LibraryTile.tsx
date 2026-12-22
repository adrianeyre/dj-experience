import { Bar, Collapse, Count, Spinner, Stage, States, type Act, type Layout } from './kit.ts';
import './look.css';
import './tiles.css';

// The bento's lead tile: your own Track joins Your Library, the way the
// Track picker lists it. No cursor: this is what the game does, not a
// gesture. Beats: the new row opens at the top and pushes the list down,
// with the Genre and Key read from its tags at once; its BPM column shows
// Analysing while the browser works out the BPM and Beat Grid, then the BPM
// settles in its place. It plays once as it comes into view and holds.
//
// Real words: the new Track and its values, the two Bundled Tracks under it
// with their Genre and BPM, the column heads and the caption.

type S = { added: boolean; analysed: boolean };

const initial: S = { added: false, analysed: false };

async function script(a: Act<S>) {
  await a.wait(700);
  a.mark('added');
  await a.set({ added: true });
  await a.wait(2200);
  a.mark('analysed');
  await a.set({ analysed: true });
}

const OTHERS = [
  { title: 'Acid Rain Check', genre: 'Techno', bpm: '130.0', name: 0 },
  { title: 'Concrete Pulse', genre: 'Techno', bpm: '134.0', name: 0 },
] as const;

const COLUMNS: Record<Layout, string> = {
  wide: 'minmax(0, 1fr) 104px 84px 48px 56px',
  compact: 'minmax(0, 1fr) 76px 40px',
};

export default function LibraryTile() {
  return (
    <Stage<S>
      width={760}
      height={300}
      compact={{ below: 560, width: 358, height: 300 }}
      theme="dark"
      play="once"
      initial={initial}
      poster={{ added: true, analysed: true }}
      script={script}
      fill
      className="dj tl tl-library"
    >
      {(s, _rect, layout) => {
        const wide = layout === 'wide';
        return (
          <div className="tl-panel lib" style={{ ['--cols' as string]: COLUMNS[layout] }}>
            <div className="lib-caption">Your Library</div>
            <div className="lib-head">
              <span>Track</span>
              {wide && <span>Genre</span>}
              <span className="lib-num">BPM</span>
              <span>Key</span>
              {wide && <span className="lib-num">Length</span>}
            </div>
            <Collapse open={s.added}>
              <div className="lib-row lib-row--new">
                <span className="lib-title">Night Drive (Extended Mix)</span>
                {wide && <span className="lib-cell">House</span>}
                <span className="lib-num">
                  <States
                    value={s.analysed ? 'done' : 'busy'}
                    align="end"
                    states={{
                      busy: (
                        <span className="lib-busy">
                          <Spinner size={12} />
                          {wide && 'Analysing'}
                        </span>
                      ),
                      done: <Count value={s.analysed ? 122 : 0} duration={500} format={(n) => n.toFixed(1)} />,
                    }}
                  />
                </span>
                <span className="lib-cell">4A</span>
                {wide && <span className="lib-num lib-cell">6:48</span>}
              </div>
            </Collapse>
            {OTHERS.map((row) => (
              <div key={row.title} className="lib-row">
                <span className="lib-title lib-title--quiet">{row.title}</span>
                {wide && <span className="lib-cell">{row.genre}</span>}
                <span className="lib-num lib-cell">{row.bpm}</span>
                <Bar w={22} h={6} tone={2} />
                {wide && (
                  <span className="lib-num">
                    <Bar w={30} h={6} tone={2} />
                  </span>
                )}
              </div>
            ))}
            {[0, 1].map((i) => (
              <div key={i} className="lib-row" aria-hidden="true">
                <Bar w={[150, 120][i]!} h={7} tone={2} />
                {wide && <Bar w={[52, 64][i]!} h={6} tone={1} />}
                <span className="lib-num">
                  <Bar w={34} h={6} tone={1} />
                </span>
                <Bar w={22} h={6} tone={1} />
                {wide && (
                  <span className="lib-num">
                    <Bar w={30} h={6} tone={1} />
                  </span>
                )}
              </div>
            ))}
          </div>
        );
      }}
    </Stage>
  );
}
