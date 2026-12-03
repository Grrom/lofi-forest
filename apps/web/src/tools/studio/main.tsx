import React from 'react';
import ReactDOM from 'react-dom/client';
import { StudioApp } from './StudioApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <StudioApp />
    </React.StrictMode>
  );
}
