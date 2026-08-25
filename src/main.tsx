import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './styles/global.css';

// 全局禁止浏览器原生右键菜单：仅自定义标题栏品牌区通过 React 状态弹出自定义菜单，
// 应用界面其他所有区域（内容、侧边栏、工具栏、全屏/迷你/媒体库等）均不弹出原生右键菜单。
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
