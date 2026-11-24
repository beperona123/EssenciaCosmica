import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import { appToast } from '@/lib/toast';
import { MEDIA_MAX_BYTES } from '@/features/admin/schemas/productMedia.schema';
import { ProductMediaSection } from '../ProductMediaSection';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('@/lib/toast', () => ({
  appToast: { success: jest.fn(), error: jest.fn(), info: jest.fn(), warning: jest.fn() },
}));

/**
 * `product-content-completeness`: a client-side, non-blocking completeness
 * indicator on the product edit page's media section — main photo, main gif,
 * and gallery-count status, derived from the already-loaded media list.
 */

function buildMedia(overrides: {
  catalogPhoto?: boolean;
  catalogGif?: boolean;
  carouselCount?: number;
}) {
  const { catalogPhoto = false, catalogGif = false, carouselCount = 0 } = overrides;
  const rows: Array<{ id: string; url: string; mediaType: 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO'; displayOrder: number }> = [];
  if (catalogPhoto) rows.push({ id: 'cp', url: 'a.jpg', mediaType: 'CATALOG_PHOTO', displayOrder: 0 });
  if (catalogGif) rows.push({ id: 'cg', url: 'a.gif', mediaType: 'CATALOG_GIF', displayOrder: 0 });
  for (let i = 1; i <= carouselCount; i++) {
    rows.push({ id: `car-${i}`, url: `${i}.jpg`, mediaType: 'CAROUSEL_PHOTO', displayOrder: i });
  }
  return rows;
}

describe('ProductMediaSection — presentation in pt-BR on light surface (AD14)', () => {
  it('renders section title in pt-BR as "Mídias do Produto"', () => {
    render(<ProductMediaSection productId="p1" initialMedia={[]} />);
    expect(screen.getByRole('heading', { name: /mídias do produto/i })).toBeInTheDocument();
    expect(screen.queryByText('Product Media')).not.toBeInTheDocument();
  });

  it('renders image preview with pt-BR alt text', () => {
    render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: true })}
      />,
    );
    expect(screen.getByAltText(/pré-visualização da mídia foto catálogo/i)).toBeInTheDocument();
    expect(screen.queryByAltText('preview')).not.toBeInTheDocument();
  });
});

describe('ProductMediaSection — media completeness indicator', () => {
  it('shows an incomplete-state indicator naming what is missing (0 photo / 0 gif / 4 gallery)', () => {
    render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: false, catalogGif: false, carouselCount: 4 })}
      />,
    );
    expect(screen.getByText(/foto principal/i)).toBeInTheDocument();
    // Owner decision 3: the hover slot takes a GIF or a still photo.
    expect(screen.getByText(/imagem de hover/i)).toBeInTheDocument();
    expect(screen.getByText(/4\s*\/\s*6/)).toBeInTheDocument();
    expect(screen.getByText(/mídia incompleta/i)).toBeInTheDocument();
  });

  it('shows a complete-state indicator for exactly 1 photo / 1 gif / 6 gallery', () => {
    render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: true, catalogGif: true, carouselCount: 6 })}
      />,
    );
    expect(screen.getByText(/6\s*\/\s*6/)).toBeInTheDocument();
    expect(screen.getByText(/mídia completa/i)).toBeInTheDocument();
    expect(screen.queryByText(/mídia incompleta/i)).not.toBeInTheDocument();
  });

  it('does not disable any save/add/delete action in either state', () => {
    const { rerender } = render(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: false, catalogGif: false, carouselCount: 0 })}
      />,
    );
    expect(screen.getByRole('button', { name: /adicionar mídia/i })).not.toBeDisabled();

    rerender(
      <ProductMediaSection
        productId="p1"
        initialMedia={buildMedia({ catalogPhoto: true, catalogGif: true, carouselCount: 6 })}
      />,
    );
    expect(screen.getByRole('button', { name: /adicionar mídia/i })).not.toBeDisabled();
  });
});

/**
 * `product-media-cdn` 3.1: an upload control next to the URL field. The browser checks
 * type and size before sending (the server checks the content); one click, one upload.
 */
describe('ProductMediaSection — file upload', () => {
  const HASH = 'b'.repeat(64);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function openAddForm() {
    render(<ProductMediaSection productId="p1" initialMedia={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /adicionar mídia/i }));
  }

  function chooseFile(file: File) {
    fireEvent.change(screen.getByLabelText(/arquivo da mídia/i), { target: { files: [file] } });
  }

  it('uploads the chosen image with its type and order, and lists the /media/... entry', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { data: { id: 'm1', url: `/media/${HASH}.jpg`, mediaType: 'CATALOG_PHOTO', displayOrder: 2 } },
    });
    openAddForm();
    chooseFile(new File(['jpeg-bytes'], 'photo.jpg', { type: 'image/jpeg' }));
    fireEvent.change(screen.getByLabelText(/ordem da nova mídia/i), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /^salvar$/i }));

    await waitFor(() => expect(screen.getByText(`/media/${HASH}.jpg`)).toBeInTheDocument());
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    const [url, body] = mockedAxios.post.mock.calls[0];
    expect(url).toBe('/api/admin/products/p1/media/upload');
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    expect((form.get('file') as File).name).toBe('photo.jpg');
    expect(form.get('mediaType')).toBe('CATALOG_PHOTO');
    expect(form.get('displayOrder')).toBe('2');
    expect(appToast.success).toHaveBeenCalled();
  });

  it('disables the URL field while a file is chosen', () => {
    openAddForm();
    chooseFile(new File(['gif'], 'loop.gif', { type: 'image/gif' }));
    expect(screen.getByLabelText(/url da mídia/i)).toBeDisabled();
    expect(screen.getByText('loop.gif')).toBeInTheDocument();
  });

  it.each([
    ['an SVG', new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }), /JPEG, PNG, WebP ou GIF/],
    ['an HTML file', new File(['<html>'], 'page.html', { type: 'text/html' }), /JPEG, PNG, WebP ou GIF/],
  ])('refuses %s in the browser without sending it', (_name, file, message) => {
    openAddForm();
    chooseFile(file);
    expect(appToast.error).toHaveBeenCalledWith(expect.stringMatching(message));
    expect(screen.getByLabelText(/url da mídia/i)).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^salvar$/i }));
    expect(mockedAxios.post).not.toHaveBeenCalledWith('/api/admin/products/p1/media/upload', expect.anything());
  });

  it('refuses a file over 8 MB in the browser', () => {
    openAddForm();
    const big = new File(['x'], 'big.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: MEDIA_MAX_BYTES + 1 });
    chooseFile(big);
    expect(appToast.error).toHaveBeenCalledWith(expect.stringMatching(/8 MB/));
    expect(screen.getByLabelText(/url da mídia/i)).not.toBeDisabled();
  });

  it('sends one upload when Salvar is clicked twice in a row', async () => {
    let resolve: (value: unknown) => void = () => {};
    mockedAxios.post.mockReturnValue(new Promise((r) => { resolve = r; }));
    openAddForm();
    chooseFile(new File(['jpeg-bytes'], 'photo.jpg', { type: 'image/jpeg' }));
    const save = screen.getByRole('button', { name: /^salvar$/i });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    resolve({ data: { data: { id: 'm1', url: `/media/${HASH}.jpg`, mediaType: 'CATALOG_PHOTO', displayOrder: 1 } } });
    await waitFor(() => expect(screen.getByText(`/media/${HASH}.jpg`)).toBeInTheDocument());
  });

  it('keeps the form and shows the server error when the upload is rejected', async () => {
    mockedAxios.post.mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { error: 'O tipo ou a extensão do arquivo não corresponde ao conteúdo.' } },
    });
    openAddForm();
    chooseFile(new File(['not-a-png'], 'fake.png', { type: 'image/png' }));
    fireEvent.click(screen.getByRole('button', { name: /^salvar$/i }));
    await waitFor(() => expect(appToast.error).toHaveBeenCalled());
    expect(screen.getByText('fake.png')).toBeInTheDocument();
  });
});

// admin-mobile-detail-and-forms 1.2: at 360 px "Adicionar Mídia" was cut at the edge and the
// page scrolled sideways. jsdom has no layout, so the phone layout is pinned by its classes.
describe('ProductMediaSection — phone layout', () => {
  it('lets the title and "Adicionar Mídia" wrap instead of overflowing the card', () => {
    render(<ProductMediaSection productId="p1" initialMedia={[]} />);

    const header = screen.getByRole('heading', { name: /mídias do produto/i }).parentElement;
    expect(header).toHaveClass('flex-wrap', 'gap-2');
    expect(screen.getByRole('button', { name: /adicionar mídia/i })).toBeVisible();
  });

  it('opens the add form and keeps its save and cancel buttons reachable', () => {
    render(<ProductMediaSection productId="p1" initialMedia={[]} />);

    fireEvent.click(screen.getByRole('button', { name: /adicionar mídia/i }));

    const save = screen.getByRole('button', { name: 'Salvar' });
    expect(save.parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeVisible();
  });

  it('lets a media row wrap its actions under the preview on a narrow screen', () => {
    render(<ProductMediaSection productId="p1" initialMedia={buildMedia({ catalogPhoto: true })} />);

    const row = screen.getByAltText(/pré-visualização/i).closest('li');
    expect(row).toHaveClass('flex-wrap');
  });
});
