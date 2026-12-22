import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest.json";

const localesDir = path.resolve(__dirname, "locales");
const desktopRoot = path.resolve(__dirname, "../..");

const readLocale = (locale: string): Record<string, string> => {
  const filePath = path.join(localesDir, `${locale}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  expect(parsed && typeof parsed === "object" && !Array.isArray(parsed)).toBe(
    true,
  );
  return parsed as Record<string, string>;
};

const isPluralOrSelectBranch = (prefix: string): boolean => {
  return /(?:^|[\s,}])(zero|one|two|few|many|other|=\d+)\s*$/.test(prefix);
};

const extractPlaceholders = (message: string): string[] => {
  const placeholders = new Set<string>();
  let i = 0;

  while (i < message.length) {
    const ch = message[i];
    if (ch === "'" && i + 1 < message.length && /[{}']/.test(message[i + 1])) {
      i += 2;
      continue;
    }
    if (ch === "{") {
      const rest = message.slice(i + 1);
      const match = rest.match(/^\s*([a-zA-Z0-9_]+)\s*(,|\})/);
      const prefix = message.slice(Math.max(0, i - 12), i);
      if (match && (match[2] === "," || !isPluralOrSelectBranch(prefix))) {
        placeholders.add(match[1]);
      }
    }
    i += 1;
  }

  return [...placeholders].sort();
};

const extractSourceMessages = (): Record<string, string> => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "voquill-i18n-"));
  const outFile = path.join(tempDir, "en.json");
  try {
    const formatjsBin = path.join(
      desktopRoot,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "formatjs.cmd" : "formatjs",
    );
    execFileSync(
      process.platform === "win32" ? "cmd.exe" : formatjsBin,
      process.platform === "win32"
        ? [
            "/d",
            "/s",
            "/c",
            formatjsBin,
            "extract",
            "src/**/*.{ts,tsx}",
            "--ignore",
            "src/**/*.d.ts",
            "--out-file",
            outFile,
            "--format",
            "./scripts/formatjs-formatter.mjs",
            "--id-interpolation-pattern",
            "[sha1:contenthash:base64:6]",
          ]
        : [
            "extract",
            "src/**/*.{ts,tsx}",
            "--ignore",
            "src/**/*.d.ts",
            "--out-file",
            outFile,
            "--format",
            "./scripts/formatjs-formatter.mjs",
            "--id-interpolation-pattern",
            "[sha1:contenthash:base64:6]",
          ],
      {
        cwd: desktopRoot,
        stdio: "pipe",
      },
    );
    return JSON.parse(fs.readFileSync(outFile, "utf8")) as Record<
      string,
      string
    >;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
};

describe("locale files", () => {
  const enMessages = readLocale(manifest.defaultLocale);
  const enKeys = Object.keys(enMessages).sort();

  it("matches messages extracted from source", () => {
    const extracted = extractSourceMessages();
    const extractedKeys = Object.keys(extracted).sort();
    const missingInEn = extractedKeys.filter((key) => !(key in enMessages));
    const extraInEn = enKeys.filter((key) => !(key in extracted));
    const changedInEn = extractedKeys.filter(
      (key) => key in enMessages && enMessages[key] !== extracted[key],
    );

    expect({ missingInEn, extraInEn, changedInEn }).toEqual({
      missingInEn: [],
      extraInEn: [],
      changedInEn: [],
    });
  }, 30000);

  it("keeps all supported locales in sync with the default locale", () => {
    for (const locale of manifest.supportedLocales) {
      const messages = readLocale(locale);
      const keys = Object.keys(messages);
      const missing = enKeys.filter((key) => !(key in messages));
      const extra = keys.filter((key) => !(key in enMessages));
      const empty = enKeys.filter(
        (key) =>
          key in messages &&
          (typeof messages[key] !== "string" || messages[key].length === 0),
      );
      const placeholderMismatches = enKeys
        .filter((key) => key in messages)
        .filter((key) => {
          const expected = extractPlaceholders(enMessages[key]);
          const actual = extractPlaceholders(messages[key]);
          return expected.join(",") !== actual.join(",");
        })
        .map((key) => ({
          key,
          expected: extractPlaceholders(enMessages[key]),
          actual: extractPlaceholders(messages[key]),
        }));

      expect({ locale, missing, extra, empty, placeholderMismatches }).toEqual({
        locale,
        missing: [],
        extra: [],
        empty: [],
        placeholderMismatches: [],
      });
    }
  });
});
