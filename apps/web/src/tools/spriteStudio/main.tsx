import React from 'react';
import ReactDOM from 'react-dom/client';
import { SpriteStudioApp } from './SpriteStudioApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <SpriteStudioApp />
    </React.StrictMode>
  );
}
