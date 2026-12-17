import React from 'react';
import ReactDOM from 'react-dom/client';
import { setGlassTempo } from '@/components/liquid-glass';
import App from './App.jsx';
import './index.css';

// Use Emil Kowalski's crisp timings globally for modal / toast / primary CTA glass effects.
setGlassTempo('quick');

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
