import { toast as sonnerToast } from 'sonner';
import { CustomToast, ToastType } from '@/reusable/ui/CustomToast';
import { productLimitToastMessage } from '@/features/checkout/lib/productLimit';

interface ToastOptions {
  description?: React.ReactNode;
  duration?: number;
}

/** One toast id for the limit: repeated taps at the limit replace it instead of stacking. */
const PRODUCT_LIMIT_TOAST_ID = 'product-limit';

const showCustomToast = (title: React.ReactNode, type: ToastType, options?: ToastOptions & { id?: string }) => {
  return sonnerToast.custom((id) => (
    <CustomToast id={id} title={title} description={options?.description} type={type} />
  ), {
    id: options?.id,
    duration: options?.duration || 4000,
    unstyled: true,
    className: '!bg-transparent !border-none !shadow-none',
  });
};

export const appToast = {
  success: (title: React.ReactNode, options?: ToastOptions) => showCustomToast(title, 'success', options),
  error: (title: React.ReactNode, options?: ToastOptions) => showCustomToast(title, 'error', options),
  info: (title: React.ReactNode, options?: ToastOptions) => showCustomToast(title, 'info', options),
  warning: (title: React.ReactNode, options?: ToastOptions) => showCustomToast(title, 'warning', options),
  /** The per-product limit: a limit, not a failure, so the warning look (see `cart-product-limit-feedback`). */
  productLimit: () => showCustomToast(productLimitToastMessage(), 'warning', { id: PRODUCT_LIMIT_TOAST_ID }),
  dismiss: sonnerToast.dismiss,
};
