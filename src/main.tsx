import React from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './Root';
import '@fontsource-variable/noto-sans-tc';
import '@fontsource-variable/noto-serif-tc';
import './styles.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><Root /></React.StrictMode>);
