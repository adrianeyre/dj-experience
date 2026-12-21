# Isolator EQ, and Audible Gain as one number per Channel

Each Channel's EQ is an isolator: Linkwitz-Riley crossovers (fourth order, built from Web Audio biquads, with all-pass phase compensation) split the signal into 3 or 4 bands, each band has its own gain, and the bands are summed. Turning a band fully down sets its gain to 0, which is a true full kill. With every band at unity the bands sum back to a flat response. The crossover frequencies are fixed per band count (300 Hz and 3 kHz for 3 bands; 200 Hz, 1 kHz and 5 kHz for 4).

The snapshot gives each Channel an **Audible Gain**: trim × channel fader × crossfader × EQ loudness, where EQ loudness is the power average of the band gains, treating each band as an equal share of the music. Clash detection and the Lead Deck read this number (ADR-0013). The filter and the master level are left out. Even a fully closed filter leaves part of the Track audible, and the master level scales both Decks equally, so it changes neither which Deck leads nor whether both are heard.

## Consequences

- The narrow middle bands of the 4-band EQ only reach about -22 dB at their centres when killed, because the crossover slopes overlap. Every band of the 3-band EQ reaches at least -34 dB at its centre, and much deeper away from the band edges.
- Audible Gain is an estimate. A Track with all its energy in one band will sound louder or quieter after a kill than the number says, but it is deterministic and cheap, which Clash detection needs.

## Considered Options

- **Shelving and peaking biquads**, as on many club mixers: rejected because a shelf can't reach silence, and DJs expect a kill to remove the band completely.
- **Measuring loudness from the output audio**: rejected for the same reasons as ADR-0013. It is noisy, it lags, and it can't be replayed in a test.
