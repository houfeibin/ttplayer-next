import { Component, type ReactNode } from 'react';
import { logError } from '@/utils/logger';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** 全局错误边界：捕获子树渲染期错误，显示降级 UI 防止白屏 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    logError('ErrorBoundary', error);
    console.error('[TTPlayer] componentStack:', info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100vh',
            gap: 12,
            fontFamily: 'var(--font-body)',
            color: '#1a1a1a',
            background: '#f2f2f2',
          }}
        >
          <h2 style={{ margin: 0, fontSize: 20 }}>播放器渲染异常</h2>
          <code style={{ color: '#dc2626', fontSize: 13, maxWidth: 600, wordBreak: 'break-word' }}>
            {this.state.error.message}
          </code>
          <button
            type="button"
            onClick={() => location.reload()}
            style={{
              padding: '8px 18px',
              border: 'none',
              borderRadius: 6,
              background: '#7c6cf0',
              color: '#fff',
              cursor: 'pointer',
              fontSize: 14,
            }}
          >
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
