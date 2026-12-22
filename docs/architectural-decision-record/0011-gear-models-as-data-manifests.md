# Deck Models and Mixer Models as data manifests

Each Deck Model and Mixer Model is a data manifest. It lists the model's controls (type, range, behaviour) and maps them onto shared control components and engine capability flags (for example `reverse`, `slip`, `keyLock`, `eqBands: 3 | 4`), plus a reference to its 3D asset. Adding a model should mean new data and a model file, not new code. The rare control that doesn't fit uses an explicit escape hatch: a named custom behaviour registered in code. Unique controls must not be modelled by forking the shared components.
