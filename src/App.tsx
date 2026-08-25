import MainPanel from './components/MainPanel/MainPanel';
import SkinProvider from './components/SkinProvider';
import ThemeProvider from './components/ThemeProvider';
import ToastProvider from './components/Toast/ToastProvider';
import FontProvider from './components/FontProvider';
import { IconSprite } from './components/icon';

function App() {
  return (
    <ThemeProvider>
      <SkinProvider>
        <FontProvider>
          <IconSprite />
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <MainPanel />
          </div>
          <ToastProvider />
        </FontProvider>
      </SkinProvider>
    </ThemeProvider>
  );
}

export default App;
