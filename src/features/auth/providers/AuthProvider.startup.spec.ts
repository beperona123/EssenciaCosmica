/**
 * perf-home-startup-js: axios and the refresh interceptor load with the modules that call the API
 * (httpClient.guard.spec.ts), not with the provider every page hydrates. Its own file: undoing the
 * mocks below would also undo jest.setup's axios mock for the provider's behavior specs.
 */
it('does not load axios or @/lib/httpClient at startup', async () => {
  await jest.isolateModulesAsync(async () => {
    const notAtStartup = () => {
      throw new Error('loaded at startup');
    };
    jest.doMock('axios', notAtStartup);
    jest.doMock('@/lib/httpClient', notAtStartup);
    await expect(import('./AuthProvider')).resolves.toBeDefined();
  });
});
