export default {
  preset: "ts-jest",
  testEnvironment: "node",
  verbose: true,
  testMatch: ["<rootDir>/tests/integration/**/*.integration.ts"],
  transformIgnorePatterns: [
    "/node_modules/(?!(jose|@prisma)/)"
  ],
  transform: {
    "^.+\\.[tjm]sx?$": ["ts-jest", { useESM: true }]
  },
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^jose$": "<rootDir>/tests/integration/__mocks__/jose.ts"
  },
  setupFilesAfterEnv: ["<rootDir>/tests/integration/setup.ts"],
};
