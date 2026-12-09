import { act, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { MotionProvider } from "@/reusable/providers/MotionProvider";
import { FoundersSection } from "./FoundersSection";

function renderFounders() {
  return render(
    <MotionProvider>
      <FoundersSection />
    </MotionProvider>,
  );
}

// Mock resize observer; tests trigger it by hand to emulate a layout change.
let resizeCallbacks: Array<() => void> = [];
global.ResizeObserver = class ResizeObserver {
  constructor(cb: () => void) {
    resizeCallbacks.push(cb);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// The page's load event, flipped by hand (fix-home-snakes-early-fetch).
let mockAfterLoad = false;
jest.mock("@/hooks/useAfterLoad", () => ({ useAfterLoad: () => mockAfterLoad }));

jest.mock("framer-motion", () => {
  const actual = jest.requireActual("framer-motion");
  return {
    ...actual,
    animate: jest.fn(),
  };
});

const BOX = { left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => ({}) };

function pointer(type: "pointerDown" | "pointerMove" | "pointerUp", target: Element, coords: { clientX?: number; clientY?: number } = {}) {
  const event = createEvent[type](target, { pointerId: 1 });
  Object.defineProperty(event, "clientX", { value: coords.clientX ?? 0 });
  Object.defineProperty(event, "clientY", { value: coords.clientY ?? 0 });
  fireEvent(target, event);
}

describe("FoundersSection (storefront-mobile-layout-fixes, M-10)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resizeCallbacks = [];
    jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(BOX as DOMRect);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("desktop", () => {
    beforeEach(() => {
      global.innerWidth = 1000;
    });

    it("centres the divider in percent, without measuring pixels", () => {
      renderFounders();
      expect(screen.getByTestId("founders-divider").style.left).toBe("50%");
    });

    it("stays centred when the layout resizes (photos loading, rotation) before any drag", () => {
      renderFounders();
      act(() => resizeCallbacks.forEach((cb) => cb()));
      expect(screen.getByTestId("founders-divider").style.left).toBe("50%");
    });

    it("follows the handle while it is dragged, as a share of the container", async () => {
      renderFounders();
      const handle = screen.getByTestId("founders-handle");
      pointer("pointerDown", handle, { clientX: 500 });
      pointer("pointerMove", handle, { clientX: 250 });
      await waitFor(() => expect(screen.getByTestId("founders-divider").style.left).toBe("25%"));
    });

    it("clamps the divider inside the container", async () => {
      renderFounders();
      const handle = screen.getByTestId("founders-handle");
      pointer("pointerDown", handle, { clientX: 500 });
      pointer("pointerMove", handle, { clientX: 5000 });
      await waitFor(() => expect(screen.getByTestId("founders-divider").style.left).toBe("100%"));
      pointer("pointerMove", handle, { clientX: -5000 });
      await waitFor(() => expect(screen.getByTestId("founders-divider").style.left).toBe("0%"));
    });

    it("ignores pointer movement that does not start on the handle", () => {
      renderFounders();
      const divider = screen.getByTestId("founders-divider");
      pointer("pointerMove", divider, { clientX: 100 });
      pointer("pointerDown", divider, { clientX: 500 });
      pointer("pointerMove", divider, { clientX: 100 });
      expect(divider.style.left).toBe("50%");
    });

    it("does not move when the page scrolls", () => {
      renderFounders();
      fireEvent.scroll(window, { target: { scrollY: 800 } });
      expect(screen.getByTestId("founders-divider").style.left).toBe("50%");
    });

    it("stops following the pointer once it is released", async () => {
      renderFounders();
      const handle = screen.getByTestId("founders-handle");
      pointer("pointerDown", handle, { clientX: 500 });
      pointer("pointerMove", handle, { clientX: 300 });
      await waitFor(() => expect(screen.getByTestId("founders-divider").style.left).toBe("30%"));
      pointer("pointerUp", handle, { clientX: 300 });
      pointer("pointerMove", handle, { clientX: 900 });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
      expect(screen.getByTestId("founders-divider").style.left).not.toBe("90%");
    });
  });

  describe("mobile", () => {
    beforeEach(() => {
      global.innerWidth = 390;
    });

    it("centres the divider vertically in percent", () => {
      renderFounders();
      const divider = screen.getByTestId("founders-divider");
      expect(divider.style.top).toBe("50%");
      expect(divider.style.left).toBe("");
    });

    it("follows the handle on the vertical axis", async () => {
      renderFounders();
      const handle = screen.getByTestId("founders-handle");
      pointer("pointerDown", handle, { clientY: 300 });
      pointer("pointerMove", handle, { clientY: 150 });
      await waitFor(() => expect(screen.getByTestId("founders-divider").style.top).toBe("25%"));
    });
  });

  // home-hero "Below-the-fold decoration waits for the page load": `loading="lazy"` on a
  // display:none image did not stop Chrome from fetching 539 KB with the hero on phones.
  describe("snakes illustration", () => {
    const snakes = () => document.querySelector('img[src*="snakes_v1"]');

    afterEach(() => {
      mockAfterLoad = false;
    });

    it("is not in the server HTML", () => {
      global.innerWidth = 1280;
      const host = document.createElement("div");
      host.innerHTML = renderToString(<FoundersSection />);
      expect(host.querySelector('img[src*="snakes_v1"]')).toBeNull();
    });

    it("is not requested before the page has loaded", () => {
      global.innerWidth = 1280;
      renderFounders();
      expect(snakes()).toBeNull();
    });

    it("is never requested on a phone, even after load", () => {
      global.innerWidth = 390;
      mockAfterLoad = true;
      renderFounders();
      expect(snakes()).toBeNull();
    });

    it("appears after load on wider screens, sized to the screen", () => {
      global.innerWidth = 1280;
      mockAfterLoad = true;
      renderFounders();
      expect(snakes()).not.toBeNull();
      expect(snakes()!.getAttribute("sizes")).toBeTruthy();
    });
  });
});
