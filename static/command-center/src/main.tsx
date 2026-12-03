import React from 'react';
import ReactDOM from 'react-dom/client';
import { view } from '@forge/bridge';
import App from './App';
import './styles.css';

// Enable native Atlassian Design System tokens (--ds-*) & automatic Light/Dark mode sync inside Forge
void (async () => {
  try {
    if (view?.theme?.enable) {
      await view.theme.enable();
    }
  } catch {
    // Running outside Forge host (local Vite preview) — fall back to CSS prefers-color-scheme / light tokens
  }
})();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
