# Lights driven by Beat Grid and Crowd Energy, not FFT

Lighting and visuals are timed from the Beat Grid and the engine clock, and their intensity comes from Crowd Energy. They are not driven by real-time FFT of the audio. Effects hit exactly on the beat, cost no analysis, and behave the same every time. FFT is allowed only for optional decorative extras such as spectrum bars on LED walls.

## Consequences

- A wrong Beat Grid makes the lights visibly off-beat. That's another reason grid correction is core (see ADR-0013).
