import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const { formatjsOverrideIdFn } = await import("./scripts/formatjs-id.mjs");

  return {
    plugins: [
      react({
        babel: {
          plugins: [
            [
              "babel-plugin-formatjs",
              {
                overrideIdFn: (
                  id: string | undefined,
                  defaultMessage: string | undefined,
                  description: string | undefined,
                  filePath: string | undefined,
                ) =>
                  formatjsOverrideIdFn(
                    id,
                    defaultMessage,
                    description,
                    filePath,
                  ) ?? id,
              },
            ],
          ],
        },
      }),
    ],
    test: {
      environment: "node",
      include: [
        "src/**/*.test.ts",
        "test/integration/**/*.test.ts",
        "test/evals/**/*.test.ts",
      ],
      setupFiles: ["./test/helpers/setup.ts"],
    },
  };
});
