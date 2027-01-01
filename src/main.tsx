import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
import App from './App';
import { BloomProvider } from './store/BloomProvider';

const container = document.getElementById('root');
if (!container) throw new Error('Bloom could not find its root element.');

createRoot(container).render(
  <StrictMode>
    <BloomProvider>
      <App />
    </BloomProvider>
  </StrictMode>,
);
