const config = {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  verbose: true,
  maxWorkers: 2,
  modulePathIgnorePatterns: ["<rootDir>/.next/", "<rootDir>/.next-e2e/"],
  testMatch: ["<rootDir>/tests/integration/**/*.integration.ts"],
  transformIgnorePatterns: [
    "/node_modules/(?!(jose|@prisma)/)"
  ],
  transform: {
    "^.+\\.[tjm]sx?$": ["ts-jest", {
      useESM: true
    }]
  },
  moduleNameMapper: {
    "(^|/)email\\.service$": "<rootDir>/tests/integration/__mocks__/email.service.ts",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^jose$": "<rootDir>/tests/integration/__mocks__/jose.ts",
    "^next/cache$": "<rootDir>/tests/integration/__mocks__/next-cache.ts",
    "^next/headers$": "<rootDir>/tests/integration/__mocks__/next-headers.ts"
  },
  globalSetup: "<rootDir>/tests/integration/global-setup.ts",
  // Points each worker at its own database clone and Redis key prefix before any module loads.
  setupFiles: ["<rootDir>/tests/integration/worker-env.ts"],
  setupFilesAfterEnv: ["<rootDir>/tests/integration/setup.ts"],
  extensionsToTreatAsEsm: [".ts"],
};

export default config;
