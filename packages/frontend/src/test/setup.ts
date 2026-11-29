import { afterEach, beforeAll } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../i18n/locales/en.json';

// jsdom has no layout engine: every element measures 0x0 and ResizeObserver is
// absent. Recharts' ResponsiveContainer measures its parent via ResizeObserver
// and renders nothing at zero size, so chart tests would silently assert against
// an empty container. This stub reports a fixed non-zero rect on observe().
const RESIZE_OBSERVER_STUB_WIDTH = 800;
const RESIZE_OBSERVER_STUB_HEIGHT = 400;

class ResizeObserverStub implements ResizeObserver {
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element) {
    const rect = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: RESIZE_OBSERVER_STUB_WIDTH,
      bottom: RESIZE_OBSERVER_STUB_HEIGHT,
      width: RESIZE_OBSERVER_STUB_WIDTH,
      height: RESIZE_OBSERVER_STUB_HEIGHT,
      toJSON: () => ({}),
    } as DOMRectReadOnly;
    const size = [
      { inlineSize: RESIZE_OBSERVER_STUB_WIDTH, blockSize: RESIZE_OBSERVER_STUB_HEIGHT },
    ] as ReadonlyArray<ResizeObserverSize>;
    this.callback(
      [
        {
          target,
          contentRect: rect,
          borderBoxSize: size,
          contentBoxSize: size,
          devicePixelContentBoxSize: size,
        },
      ],
      this,
    );
  }

  unobserve() {}

  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverStub;

// Mock localStorage and sessionStorage
class LocalStorageMock {
  private store: Record<string, string> = {};

  clear() {
    this.store = {};
  }

  getItem(key: string) {
    return this.store[key] || null;
  }

  setItem(key: string, value: string) {
    this.store[key] = value.toString();
  }

  removeItem(key: string) {
    delete this.store[key];
  }

  get length() {
    return Object.keys(this.store).length;
  }

  key(index: number) {
    const keys = Object.keys(this.store);
    return keys[index] || null;
  }
}

beforeAll(() => {
  global.localStorage = new LocalStorageMock() as Storage;
  global.sessionStorage = new LocalStorageMock() as Storage;

  i18n.use(initReactI18next).init({
    resources: { en: { translation: en } },
    lng: 'en',
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
  });
});

// Cleanup after each test
afterEach(() => {
  cleanup();
});
