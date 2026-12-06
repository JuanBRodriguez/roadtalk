import './styles/main.css';
import { RoadTalkApp } from './js/app.js';

const root = document.getElementById('app');
const app = new RoadTalkApp(root);
app.render();

// Register Service Worker for installable PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
