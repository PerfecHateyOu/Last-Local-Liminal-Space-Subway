import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
if (import.meta.env.MODE === 'test') {
  Object.assign(window, {
    __mountGame: (mounted: boolean) => flushSync(() => root.render(mounted ? <App /> : null)),
  });
}
