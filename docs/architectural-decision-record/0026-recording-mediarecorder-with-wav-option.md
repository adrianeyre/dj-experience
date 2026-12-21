# Recording uses MediaRecorder by default, with an optional WAV capture

By default, Set recordings use `MediaRecorder` on the master bus, which produces small files whose format depends on the browser (WebM/Opus on Chromium and Firefox, MP4/AAC on Safari). The record dialog offers a WAV option that captures raw PCM in a worklet. That is lossless and the same in every browser, but large (about 100 MB for 10 minutes). Recordings are downloaded by the player, with a tracklist generated from the Tracks played. Nothing is uploaded.
