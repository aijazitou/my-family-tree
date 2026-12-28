/* all calls to the Worker */
import { WORKER_URL } from './config.js';

const KEY = 'mft.session';
export const session = {
  get() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return this.memory || ''; } },
  set(v) { this.memory = v; try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} }
};

export async function api(path, body) {
  let res;
  const token = session.get();
  try {
    res = await fetch(WORKER_URL + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
      body: body && JSON.stringify(body)
    });
  } catch (e) { throw new Error('Could not reach the server. Check your connection.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}
