import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { SeasonProvider } from './context/SeasonContext';
import ErrorBoundary from './components/ErrorBoundary';
import App from './App.jsx';
import './index.css';
import './styles/aurora.css';
import './styles/home-v12.css';
import './styles/pages-v13.css';
import { applyLiteClass } from './utils/lite';
import { applyRouteTheme } from './utils/routeFx';

applyLiteClass();
applyRouteTheme(window.location.pathname);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <SeasonProvider>
            <App />
          </SeasonProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
