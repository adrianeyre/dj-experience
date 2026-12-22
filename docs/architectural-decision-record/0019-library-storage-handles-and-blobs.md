# Library stores file handles on Chromium and Blobs elsewhere

To reload Tracks quickly, the Library keeps a `FileSystemFileHandle` where the File System Access API exists (Chromium; the player re-grants permission on reload). In other browsers it stores the file Blob in IndexedDB. The app calls `navigator.storage.persist()`, shows how much storage is in use in settings, and lets the player remove Tracks from the Library.

## Considered Options

- **Storing only analysis and making players re-add files each visit**: rejected because it adds too much friction for a toy.
