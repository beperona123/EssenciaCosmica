const config = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  verbose: true,
  maxWorkers: 2,
  testPathIgnorePatterns: ["/node_modules/", "/tests/e2e/", "/tests/integration/", "tarot"],
  transformIgnorePatterns: [
    "/node_modules/(?!(jose)/)"
  ],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  setupFiles: ["<rootDir>/jest.setup.ts"],
};

export default config;
