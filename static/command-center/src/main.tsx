import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

// Enable native Atlassian Design System tokens (--ds-*) & automatic Light/Dark mode sync inside Forge iframe
void (async () => {
  try {
    if (window.self !== window.top) {
      const { view } = await import('@forge/bridge');
      if (view?.theme?.enable) {
        await view.theme.enable();
      }
    }
  } catch {
    // Standalone browser preview — fall back to light/dark CSS tokens
  }
})();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
