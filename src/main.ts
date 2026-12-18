import './style.css';
import { Game } from './game';

const app = document.getElementById('app');
if (app) {
  const game = new Game(app);
  (window as unknown as { __game?: Game }).__game = game;
}
