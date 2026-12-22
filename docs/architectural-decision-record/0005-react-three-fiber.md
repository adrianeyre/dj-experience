# React Three Fiber for the 3D layer

The 3D booth, Venues and lighting are built with React Three Fiber on top of Three.js, rather than with vanilla Three.js under a separate UI framework. Hundreds of interactive controls (knobs, faders, buttons, platters) map naturally onto reusable declarative components, and the menus, settings and booth builder are React anyway. Performance-critical paths such as audio timing and the game simulation stay outside React (ADR-0004), so React's re-render cost only affects visuals. Hot paths in the frame loop should use `useFrame` and refs, not React state.
