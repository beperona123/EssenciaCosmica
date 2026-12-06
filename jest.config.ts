const config = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  verbose: true,
  maxWorkers: 2,
  modulePathIgnorePatterns: ["<rootDir>/.next/", "<rootDir>/.next-e2e/", "<rootDir>/.next-perf/"],
  testPathIgnorePatterns: ["/node_modules/", "/tests/e2e/", "/tests/integration/", "tarot"],
  transformIgnorePatterns: [
    "/node_modules/(?!(jose)/)"
  ],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^.+\\.css$": "<rootDir>/src/__mocks__/emptyModule.js",
  },
  setupFiles: ["<rootDir>/jest.setup.ts"],
};

export default config;
