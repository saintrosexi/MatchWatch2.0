import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App.jsx';
import './styles/index.css';
import { warmCatalog } from './engine/catalog.js';
import { DEFAULT_FILTERS } from './features/deck/FiltersSheet.jsx';
import { loadLocal, STORAGE_KEYS } from './lib/storage.js';

warmCatalog(loadLocal(STORAGE_KEYS.FILTERS, DEFAULT_FILTERS) ?? {});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
