import { toast as sonnerToast } from 'sonner';
import { CustomToast, ToastType } from '@/reusable/ui/CustomToast';

interface ToastOptions {
  description?: React.ReactNode;
  duration?: number;
}

const showCustomToast = (title: React.ReactNode, type: ToastType, options?: ToastOptions) => {
  return sonnerToast.custom((id) => (
    <CustomToast id={id} title={title} description={options?.description} type={type} />
  ), {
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
  dismiss: sonnerToast.dismiss,
};
