import { useEffect, useRef } from 'react';

export function useRealtime(
  channel: string,
  onEvent: (eventType: string, data: unknown) => void,
  enabled = true
) {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource(`/api/events?channel=${encodeURIComponent(channel)}`);
    const events = ['order_created', 'order_updated', 'bill_requested', 'staff_called', 'bill_paid', 'table_updated', 'menu_updated'];

    for (const evName of events) {
      es.addEventListener(evName, (ev) => {
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          callbackRef.current(evName, parsed);
        } catch {
          callbackRef.current(evName, {});
        }
      });
    }

    return () => {
      es.close();
    };
  }, [channel, enabled]);
}
