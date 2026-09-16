/**
 * فاکتوریار — ارتباط بلادرنگ (WebSocket)
 * v1.7.2: به‌روزرسانی زنده برای کاربران هم‌زمان
 */

let ws = null;
let reconnectTimer = null;
const listeners = new Set();

export function connectRealtime(url, token) {
  if (ws) { try { ws.close(); } catch {} }
  try {
    const wsUrl = url.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(token);
    ws = new WebSocket(wsUrl);
    ws.onopen = () => { console.log('[realtime] متصل'); notify('open'); };
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        notify('message', msg);
      } catch {}
    };
    ws.onclose = () => {
      console.log('[realtime] قطع — تلاش مجدد در ۵ ثانیه');
      notify('close');
      reconnectTimer = setTimeout(() => connectRealtime(url, token), 5000);
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  } catch (e) {
    console.warn('[realtime] WebSocket در دسترس نیست:', e.message);
  }
}

export function disconnectRealtime() {
  clearTimeout(reconnectTimer);
  if (ws) { try { ws.close(); } catch {} ws = null; }
}

export function onRealtimeEvent(cb) { listeners.add(cb); return () => listeners.delete(cb); }

function notify(type, data) {
  for (const cb of listeners) { try { cb(type, data); } catch {} }
}

/** ارسال پیام به سرور */
export function sendRealtime(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
    return true;
  }
  return false;
}
