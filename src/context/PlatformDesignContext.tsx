'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_PLATFORM_DESIGN,
  type PlatformDesignConfig,
} from '@/lib/platform-design';

interface PlatformDesignContextType {
  design: PlatformDesignConfig;
  setDesign: React.Dispatch<React.SetStateAction<PlatformDesignConfig>>;
}

const PlatformDesignContext = createContext<PlatformDesignContextType>({
  design: DEFAULT_PLATFORM_DESIGN,
  setDesign: () => {},
});

interface PlatformDesignProviderProps {
  initialDesign?: PlatformDesignConfig;
  children: React.ReactNode;
}

/**
 * Provides the owner-controlled global platform design configuration across all pages
 * and applies live custom CSS color/radius variables when `custom_colors_enabled` is active.
 */
export function PlatformDesignProvider({
  initialDesign = DEFAULT_PLATFORM_DESIGN,
  children,
}: PlatformDesignProviderProps) {
  const [design, setDesign] = useState<PlatformDesignConfig>(initialDesign);

  // Sync custom CSS variables onto <html> whenever owner color overrides are active
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    if (design.custom_colors_enabled) {
      root.classList.add('custom-design-active');
      root.style.setProperty('--evolve-custom-bg', design.bg_color);
      root.style.setProperty('--evolve-custom-surface', design.surface_color);
      root.style.setProperty('--evolve-custom-accent', design.accent_color);
      root.style.setProperty('--evolve-custom-text', design.text_color);
      root.style.setProperty('--evolve-custom-radius', `${design.card_radius_px}px`);
    } else {
      root.classList.remove('custom-design-active');
      root.style.removeProperty('--evolve-custom-bg');
      root.style.removeProperty('--evolve-custom-surface');
      root.style.removeProperty('--evolve-custom-accent');
      root.style.removeProperty('--evolve-custom-text');
      root.style.removeProperty('--evolve-custom-radius');
    }
  }, [design]);

  return (
    <PlatformDesignContext.Provider value={{ design, setDesign }}>
      {children}
    </PlatformDesignContext.Provider>
  );
}

/** Hook returning the current global platform design config and live updater. */
export function usePlatformDesign() {
  return useContext(PlatformDesignContext);
}
