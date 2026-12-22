import { useEffect, useRef, useState } from 'react';
import { cancelPendingWipeNavigation } from '../context/PageWipeContext';

export const PageWipe: React.FC = () => {
  const [wipeKey, setWipeKey] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const dir = (e as CustomEvent<{ direction: 'forward' | 'backward' }>).detail.direction;
      if (timerRef.current) clearTimeout(timerRef.current);
      setDirection(dir);
      setWipeKey(k => k + 1);
      document.documentElement.classList.add('page-wiping');
      timerRef.current = setTimeout(() => {
        setWipeKey(0);
        document.documentElement.classList.remove('page-wiping');
      }, 280);
    };
    window.addEventListener('page-wipe', handler);
    return () => {
      window.removeEventListener('page-wipe', handler);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      cancelPendingWipeNavigation();
      document.documentElement.classList.remove('page-wiping');
    };
  }, []);

  if (wipeKey === 0) return null;

  const animName = direction === 'forward' ? 'page-wipe' : 'page-wipe-reverse';

  return <div key={wipeKey} className="page-veil" style={{ animationName: animName }} />;
};
