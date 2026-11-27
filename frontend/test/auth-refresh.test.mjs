import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const bundle = await build({
  entryPoints: ['src/store/authStore.ts'], bundle: true, write: false, format: 'esm', platform: 'browser',
  alias: { '@': resolve('src') }, define: { 'import.meta.env.VITE_API_BASE_URL': '"http://localhost/api"', 'import.meta.env.VITE_API_URL': 'undefined' },
});
const source = Buffer.from(bundle.outputFiles[0].text).toString('base64');
const session = (token) => ({ token, accessToken: token, user: { _id: 'user-1', name: 'User', role: 'sales', status: 'active' } });

test('renewing an existing session does not set the page loading state', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, fn) { return fn(); } } } });
  globalThis.BroadcastChannel = undefined;
  let finish;
  globalThis.fetch = () => new Promise((resolve) => { finish = () => resolve({ ok: true, json: async () => ({ data: session('renewed') }) }); });
  const { useAuthStore } = await import(`data:text/javascript;base64,${source}#background-renewal`);
  useAuthStore.getState().setSession(session('existing'));
  const pending = useAuthStore.getState().refresh();
  assert.equal(useAuthStore.getState().loading, false);
  assert.equal(useAuthStore.getState().token, 'existing');
  finish();
  await pending;
  assert.equal(useAuthStore.getState().loading, false);
  assert.equal(useAuthStore.getState().token, 'renewed');
});

test('session restoration blocks initial rendering and rejects an invalid refresh', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, fn) { return fn(); } } } });
  globalThis.BroadcastChannel = undefined;
  let finish;
  globalThis.fetch = () => new Promise((resolve) => { finish = () => resolve({ ok: false, json: async () => ({ error: { message: 'Authentication required' } }) }); });
  const { useAuthStore } = await import(`data:text/javascript;base64,${source}#initial-restore`);
  const pending = useAuthStore.getState().refresh();
  assert.equal(useAuthStore.getState().loading, true);
  assert.equal(useAuthStore.getState().token, undefined);
  finish();
  await assert.rejects(pending, /Authentication required/);
  assert.equal(useAuthStore.getState().loading, false);
  assert.equal(useAuthStore.getState().token, undefined);
});

test('a rejected renewal still clears an existing session', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, fn) { return fn(); } } } });
  globalThis.BroadcastChannel = undefined;
  globalThis.fetch = async () => ({ ok: false, json: async () => ({ error: { message: 'Authentication required' } }) });
  const { useAuthStore } = await import(`data:text/javascript;base64,${source}#rejected-renewal`);
  useAuthStore.getState().setSession(session('existing'));
  await assert.rejects(useAuthStore.getState().refresh(), /Authentication required/);
  assert.equal(useAuthStore.getState().token, undefined);
  assert.equal(useAuthStore.getState().user, undefined);
});

test('simultaneous tabs serialize refresh and share the resulting access token', async () => {
  let lock = Promise.resolve();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, fn) { const result = lock.then(fn, fn); lock = result.catch(() => {}); return result; } } } });
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const channels = [];
  globalThis.BroadcastChannel = class {
    constructor() { channels.push(this); }
    postMessage(data) { for (const channel of channels) if (channel !== this) queueMicrotask(() => channel.onmessage?.({ data })); }
  };
  let requests = 0;
  let cookie = 'initial';
  globalThis.fetch = async () => {
    const used = cookie;
    requests += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(used, cookie, 'a refresh cookie must not be used concurrently');
    cookie = `cookie-${requests}`;
    return { ok: true, json: async () => ({ data: session(`access-${requests}`) }) };
  };
  const first = await import(`data:text/javascript;base64,${source}#first`);
  const second = await import(`data:text/javascript;base64,${source}#second`);
  const results = await Promise.all([first.useAuthStore.getState().refresh(), second.useAuthStore.getState().refresh()]);
  assert.equal(requests, 1);
  assert.equal(results[0].token, results[1].token);
  assert.equal(first.useAuthStore.getState().token, second.useAuthStore.getState().token);
  assert.ok([...values.values()].every((value) => !String(value).includes('access-')));
});

test('delayed cross-tab messages cannot replace a newer access token', async () => {
  let lock = Promise.resolve();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, fn) { const result = lock.then(fn, fn); lock = result.catch(() => {}); return result; } } } });
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const channels = [];
  globalThis.BroadcastChannel = class {
    constructor() { channels.push(this); }
    postMessage(data) {
      const delay = data.session.token === 'access-1' ? 30 : 5;
      for (const channel of channels) if (channel !== this) setTimeout(() => channel.onmessage?.({ data }), delay);
    }
  };
  let requests = 0;
  let cookie = 'initial';
  globalThis.fetch = async () => {
    const used = cookie;
    requests += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(used, cookie, 'refresh requests must remain serialized');
    cookie = `cookie-${requests}`;
    return { ok: true, json: async () => ({ data: session(`access-${requests}`) }) };
  };
  const first = await import(`data:text/javascript;base64,${source}#delayed-first`);
  const second = await import(`data:text/javascript;base64,${source}#delayed-second`);
  await Promise.all([first.useAuthStore.getState().refresh(), second.useAuthStore.getState().refresh()]);
  assert.equal(requests, 2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(first.useAuthStore.getState().token, 'access-2');
  assert.equal(second.useAuthStore.getState().token, 'access-2');
});

test('the IndexedDB fallback serializes refreshes when Web Locks are unavailable', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  let previous = Promise.resolve();
  globalThis.indexedDB = {
    open() {
      const request = {};
      const db = {
        createObjectStore() {}, close() {},
        transaction() {
          const wait = previous;
          let release;
          previous = new Promise((resolve) => { release = resolve; });
          let pending = 0;
          const tx = {
            objectStore() {
              return { get() {
                const query = {};
                pending += 1;
                wait.then(() => setImmediate(() => {
                  pending -= 1;
                  query.onsuccess?.();
                  if (!pending) setImmediate(() => { if (!pending) { release(); tx.oncomplete?.(); } });
                }));
                return query;
              } };
            },
          };
          return tx;
        },
      };
      request.result = db;
      queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); });
      return request;
    },
  };
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const channels = [];
  globalThis.BroadcastChannel = class {
    constructor() { channels.push(this); }
    postMessage(data) { for (const channel of channels) if (channel !== this) queueMicrotask(() => channel.onmessage?.({ data })); }
  };
  let active = 0;
  let maxActive = 0;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1; active += 1; maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return { ok: true, json: async () => ({ data: session(`access-${requests}`) }) };
  };
  const first = await import(`data:text/javascript;base64,${source}#idb-first`);
  const second = await import(`data:text/javascript;base64,${source}#idb-second`);
  await Promise.all([first.useAuthStore.getState().refresh(), second.useAuthStore.getState().refresh()]);
  assert.equal(maxActive, 1);
  assert.equal(requests, 1);
  assert.equal(first.useAuthStore.getState().token, second.useAuthStore.getState().token);
});

test('logout still reaches the server if browser lock storage is unavailable', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  globalThis.indexedDB = undefined;
  globalThis.BroadcastChannel = class { postMessage() {} };
  let requests = 0;
  globalThis.fetch = async (url, options) => {
    requests += 1;
    assert.match(url, /\/auth\/logout$/);
    assert.equal(options.headers.Authorization, 'Bearer access-1');
    return { ok: true };
  };
  const tab = await import(`data:text/javascript;base64,${source}#logout-fallback`);
  tab.useAuthStore.getState().setSession(session('access-1'));
  await tab.useAuthStore.getState().logout();
  assert.equal(requests, 1);
  assert.equal(tab.useAuthStore.getState().token, undefined);
});
