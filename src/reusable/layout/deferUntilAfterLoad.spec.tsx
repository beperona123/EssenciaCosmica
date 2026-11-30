import { act, render, screen } from '@testing-library/react';

const afterLoadCallbacks: Array<() => void> = [];
jest.mock('@/lib/afterLoad', () => ({
  onAfterLoad: (callback: () => void) => {
    afterLoadCallbacks.push(callback);
    return () => {
      const i = afterLoadCallbacks.indexOf(callback);
      if (i >= 0) afterLoadCallbacks.splice(i, 1);
    };
  },
}));

import { deferUntilAfterLoad } from './deferUntilAfterLoad';

type Props = { label: string; isOpen?: boolean };
function Panel({ label }: Props) {
  return <p>{label}</p>;
}

async function pageLoaded() {
  await act(async () => {
    afterLoadCallbacks.splice(0).forEach((callback) => callback());
  });
}

describe('deferUntilAfterLoad', () => {
  beforeEach(() => afterLoadCallbacks.splice(0));

  it('renders nothing and loads nothing until the page has loaded, then the component with its props', async () => {
    const load = jest.fn(async () => Panel);
    const Deferred = deferUntilAfterLoad(load);
    render(<Deferred label="carrinho" />);

    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByText('carrinho')).toBeNull();

    await pageLoaded();
    expect(await screen.findByText('carrinho')).toBeTruthy();
  });

  it('loads right away when the props need it before the page load (cart opened early)', async () => {
    const load = jest.fn(async () => Panel);
    const Deferred = deferUntilAfterLoad<Props>(load, { now: (props) => props.isOpen === true });
    const { rerender } = render(<Deferred label="carrinho" isOpen={false} />);
    expect(load).not.toHaveBeenCalled();

    rerender(<Deferred label="carrinho" isOpen />);
    expect(await screen.findByText('carrinho')).toBeTruthy();
  });

  it('loads once for every instance', async () => {
    const load = jest.fn(async () => Panel);
    const Deferred = deferUntilAfterLoad(load);
    render(
      <>
        <Deferred label="um" />
        <Deferred label="dois" />
      </>,
    );
    await pageLoaded();

    expect(await screen.findByText('um')).toBeTruthy();
    expect(await screen.findByText('dois')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows at once on a mount after preload() (the cart icon was touched)', async () => {
    const load = jest.fn(async () => Panel);
    const Deferred = deferUntilAfterLoad(load);
    await Deferred.preload();

    render(<Deferred label="carrinho" />);
    expect(screen.getByText('carrinho')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reports a failed load and tries again on the next mount', async () => {
    const reportError = jest.fn();
    const original = window.reportError;
    window.reportError = reportError;
    try {
      const load = jest.fn().mockRejectedValueOnce(new Error('chunk failed')).mockResolvedValue(Panel);
      const Deferred = deferUntilAfterLoad<Props>(load);
      const first = render(<Deferred label="carrinho" />);
      await pageLoaded();
      expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'chunk failed' }));
      first.unmount();

      render(<Deferred label="carrinho" />);
      await pageLoaded();
      expect(await screen.findByText('carrinho')).toBeTruthy();
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      window.reportError = original;
    }
  });
});
