import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/jersey-10/400.css';
import { gameEngine } from '../engine/game';
import { DirectorController } from './controller';
import { DirectorApp } from './DirectorApp';
import './director.css';

async function start(): Promise<void> {
  const controller = new DirectorController(gameEngine);
  const holder = document.createElement('div');
  // captions are drawn into the canvas, so their font has to be ready first
  await document.fonts.load('32px "Jersey 10"').catch(() => []);
  await gameEngine.init(holder, controller.hooks);
  await controller.restore();
  // scripts (and agents) direct scenes through this
  (window as unknown as { director: DirectorController }).director = controller;
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <DirectorApp controller={controller} canvas={gameEngine.app.canvas} />
    </React.StrictMode>
  );
}

start().catch(console.error);
