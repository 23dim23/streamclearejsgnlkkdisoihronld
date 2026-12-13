import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/pinggy-sw.js').catch(() => {
    // Ignore if Service Worker is unsupported in restricted WebViews
  });
}

createRoot(document.getElementById('root')!).render(<App />);
