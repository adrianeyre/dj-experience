import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initSiteFooter } from '../site/footer.ts';
import { App } from './App.tsx';
import { openAppStorage } from './storage/app-storage.ts';
import '../site/site-footer.css';
import './app.css';

// The site footer is in the page's HTML, outside React (scripts/site-pages.ts).
initSiteFooter();

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

// Saved settings load before the app renders, so the photosensitivity warning
// and reduced-flash mode are right from the first frame. Opening storage never
// fails: without it, settings live in memory and the app says so.
void openAppStorage().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
