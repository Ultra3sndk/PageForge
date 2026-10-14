import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import '@pageforge/editor-ui/styles.css';
import './app.css';

const root = document.getElementById('root');
if (root === null) throw new Error('root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
