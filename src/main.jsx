import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// Szövegkijelölésnél (egér lenyomva egy beviteli mezőben, felengedve az ablakon kívül) a böngésző a háttérre
// küld „click” eseményt, ami bezárná az ablakot. Ezt itt kiszűrjük: háttérkattintás csak akkor számít,
// ha a lenyomás is a háttéren történt.
let pressTarget = null;
document.addEventListener('mousedown', (e) => (pressTarget = e.target), true);
document.addEventListener('touchstart', (e) => (pressTarget = e.target), true);
document.addEventListener(
  'click',
  (e) => {
    const t = e.target;
    if (pressTarget && t !== pressTarget && t instanceof Element && t.classList.contains('fixed') && t.classList.contains('inset-0')) {
      e.stopPropagation();
    }
  },
  true
);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
