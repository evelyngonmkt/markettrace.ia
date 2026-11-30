import { useState } from 'react';

import { applyTheme, currentTheme, saveTheme, type Theme } from '../lib/theme';
import { Moon, Sun } from './icons';

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => currentTheme());
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={next === 'light' ? 'Mudar para o modo claro' : 'Mudar para o modo escuro'}
      title={next === 'light' ? 'Modo claro' : 'Modo escuro'}
      onClick={() => {
        applyTheme(next);
        saveTheme(next);
        setTheme(next);
      }}
    >
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
