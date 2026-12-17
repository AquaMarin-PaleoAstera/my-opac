import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { consumeRedirectToken } from './lib/gdrive';

// Googleログイン（リダイレクト方式）から戻ったとき、#access_token=... をルーターより先に受け取る
consumeRedirectToken();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
