import {
  safeGetStorageItem,
  safeReadCookie,
  safeRemoveStorageItem,
  safeSetStorageItem,
  safeWriteCookie,
} from './safeStorage';

describe('safeStorage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it('reads, writes, and removes items when storage works', () => {
    expect(safeSetStorageItem('k', 'v')).toEqual({ ok: true, value: undefined });
    expect(safeGetStorageItem('k')).toEqual({ ok: true, value: 'v' });
    expect(safeRemoveStorageItem('k')).toEqual({ ok: true, value: undefined });
    expect(safeGetStorageItem('k')).toEqual({ ok: true, value: null });
  });

  it('returns err without throwing when getItem, setItem, or removeItem throws', () => {
    const securityError = new DOMException('Access is denied.', 'SecurityError');
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw securityError;
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw securityError;
    });
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw securityError;
    });

    expect(safeGetStorageItem('k')).toEqual({ ok: false, error: securityError });
    expect(safeSetStorageItem('k', 'v')).toEqual({ ok: false, error: securityError });
    expect(safeRemoveStorageItem('k')).toEqual({ ok: false, error: securityError });
  });

  it('returns err without throwing when accessing window.localStorage itself throws', () => {
    const securityError = new DOMException('Access is denied.', 'SecurityError');
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw securityError;
    });

    expect(safeGetStorageItem('k')).toEqual({ ok: false, error: securityError });
  });

  it('reads and writes document.cookie safely and returns err when cookie access throws', () => {
    let cookieJar = '';
    const securityError = new DOMException('Access is denied.', 'SecurityError');

    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => cookieJar,
      set: (value: string) => {
        cookieJar = value;
      },
    });

    expect(safeWriteCookie('a=1')).toEqual({ ok: true, value: undefined });
    expect(safeReadCookie()).toEqual({ ok: true, value: 'a=1' });

    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => {
        throw securityError;
      },
      set: () => {
        throw securityError;
      },
    });

    expect(safeReadCookie()).toEqual({ ok: false, error: securityError });
    expect(safeWriteCookie('a=2')).toEqual({ ok: false, error: securityError });
  });
});
