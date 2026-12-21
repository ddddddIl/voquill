import { config } from "dotenv";
import { resolve } from "path";
import { vi } from "vitest";

config({ path: resolve(__dirname, ".env") });

// Tests run without the build-time formatjs id transform, so format messages from defaultMessage.
vi.mock("../../src/i18n/intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/i18n/intl")>();
  return {
    ...actual,
    getIntl: (...args: Parameters<typeof actual.getIntl>) => {
      const intl = actual.getIntl(...args);
      return {
        ...intl,
        formatMessage: (
          descriptor: { defaultMessage?: string },
          values?: Record<string, unknown>,
        ) => {
          const message = descriptor.defaultMessage ?? "";
          if (!values) {
            return message;
          }
          return message.replace(/\{(\w+)\}/g, (match, key: string) =>
            key in values ? String(values[key]) : match,
          );
        },
      };
    },
  };
});

// Node's built-in localStorage is unusable without --localstorage-file,
// but zustand's persist middleware expects a working Storage implementation.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } satisfies Storage,
});
