const config = {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  verbose: true,
  testMatch: ["<rootDir>/tests/integration/**/*.integration.ts", "<rootDir>/tests/integration/**/*.spec.ts"],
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
    "^next/cache$": "<rootDir>/tests/integration/__mocks__/next-cache.ts"
  },
  globalSetup: "<rootDir>/tests/integration/global-setup.ts",
  setupFilesAfterEnv: ["<rootDir>/tests/integration/setup.ts"],
  extensionsToTreatAsEsm: [".ts"],
};

export default config;
