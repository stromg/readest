import { describe, expect, it, vi } from 'vitest';

// A portrait page (600 x 800) whose own /Rotate is set per test; getViewport
// swaps width and height for a quarter turn, as pdf.js does.
let pageRotate = 0;
const rotations: number[] = [];

vi.mock('@pdfjs/pdf.min.mjs', () => {
  class PDFDataRangeTransport {
    requestDataRange!: (begin: number, end: number) => void;
    onDataRange = vi.fn();
    constructor(
      public length: number,
      public initialData: unknown,
    ) {}
  }
  const makePage = () => ({
    rotate: pageRotate,
    getViewport: ({ scale, rotation }: { scale: number; rotation: number }) => {
      rotations.push(rotation);
      const quarter = rotation % 180 !== 0;
      return { width: (quarter ? 800 : 600) * scale, height: (quarter ? 600 : 800) * scale };
    },
    cleanup: vi.fn(),
  });
  (globalThis as unknown as { pdfjsLib: unknown }).pdfjsLib = {
    GlobalWorkerOptions: {},
    PDFDataRangeTransport,
    getDocument: vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 1,
        getPage: vi.fn(async () => makePage()),
        getMetadata: vi.fn(async () => ({ metadata: undefined, info: {} })),
        getViewerPreferences: vi.fn(async () => null),
        getOutline: vi.fn(async () => null),
        getPageLabels: vi.fn(async () => null),
        destroy: vi.fn(),
      }),
      destroy: vi.fn(),
    })),
  };
  return {};
});

const fakeFile = {
  size: 1,
  slice: () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
} as unknown as File;

type PdfBook = { rendition: { viewport: { width: number; height: number } } };

describe('foliate-js PDF rotation', () => {
  it('lays out a sideways scan turned a quarter', async () => {
    const { makePDF } = await import('foliate-js/pdf.js');
    pageRotate = 0;
    const book = (await makePDF(fakeFile, { rotation: 90 })) as unknown as PdfBook;
    expect(book.rendition.viewport).toEqual({ width: 800, height: 600 });
  });

  it("adds the chosen rotation to the page's own", async () => {
    const { makePDF } = await import('foliate-js/pdf.js');
    pageRotate = 270;
    rotations.length = 0;
    await makePDF(fakeFile, { rotation: 90 });
    expect(rotations).toEqual([0]);
  });

  it('leaves pages as they are without a rotation', async () => {
    const { makePDF } = await import('foliate-js/pdf.js');
    pageRotate = 90;
    rotations.length = 0;
    await makePDF(fakeFile);
    expect(rotations).toEqual([90]);
  });
});
