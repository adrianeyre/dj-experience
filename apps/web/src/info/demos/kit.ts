// The kit parts the demos use, imported one file at a time: the kit's own
// index re-exports every part, and each part brings its own CSS, which a
// bundler can't drop when it's unused.
export { Stage } from '../stageshow/kit/stage.tsx';
export type { Act } from '../stageshow/kit/act.ts';
export type { Layout } from '../stageshow/kit/looks.ts';
export { clock } from '../stageshow/kit/clock.ts';
export { useReducedMotion } from '../stageshow/kit/reduced-motion.ts';
export { Window, Bar } from '../stageshow/kit/window.tsx';
export { Count } from '../stageshow/kit/motion/Count.tsx';
export { Roll } from '../stageshow/kit/motion/Roll.tsx';
export { Collapse } from '../stageshow/kit/motion/Collapse.tsx';
export { States } from '../stageshow/kit/motion/States.tsx';
export { Meter } from '../stageshow/kit/parts/Meter.tsx';
export { Spinner } from '../stageshow/kit/parts/Spinner.tsx';
export { Kbd } from '../stageshow/kit/parts/Kbd.tsx';
export { Button } from '../stageshow/kit/controls/Button.tsx';
