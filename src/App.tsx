import MainPanel from './components/MainPanel/MainPanel';
import SkinProvider from './components/SkinProvider';
import ThemeProvider from './components/ThemeProvider';
import ToastProvider from './components/Toast/ToastProvider';

function App() {
  return (
    <ThemeProvider>
      <SkinProvider>
        <div style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}>
          <MainPanel />
        </div>
        <ToastProvider />
      </SkinProvider>
    </ThemeProvider>
  );
}

export default App;
