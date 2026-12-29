import { useEffect, useState } from 'react';

function currentMinute(): number {
  return Math.floor(Date.now() / 60000) * 60;
}

/** Current time in Unix seconds, rounded to the minute and refreshed every minute. */
export function useNow(): number {
  const [now, setNow] = useState(currentMinute);
  useEffect(() => {
    const tick = () => setNow(currentMinute());
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}
