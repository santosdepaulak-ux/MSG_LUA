import { getToken } from './api.js';

export function connectSocket() {
  return window.io({
    auth: { token: getToken() },
    transports: ['websocket', 'polling'],
  });
}
