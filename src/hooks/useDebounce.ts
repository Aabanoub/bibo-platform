import { useEffect, useState } from 'react';

/**
 * Delays propagating rapid value changes until `delay` milliseconds pass without new updates.
 * Keeps search inputs responsive while avoiding excessive filter or save work on every keystroke.
 */
export function useDebounce<T>(value: T, delay = 200): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);

  return debounced;
}
