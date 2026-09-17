import { AsyncLocalStorage } from 'node:async_hooks';
const storage = new AsyncLocalStorage();
export const runWithCanteenScope = (canteenId, fn) => storage.run({ canteenId }, fn);
export const currentCanteenId = () => storage.getStore()?.canteenId || null;
