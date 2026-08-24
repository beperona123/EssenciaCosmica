import React, { useEffect, useState } from 'react';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { generatePix, PixPaymentResponse, simulatePixPayment } from '@/services/mocks/abacatePayApi';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Loader2, Copy, Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCartStore } from '@/store/useCartStore';

interface PixModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function PixModal({ isOpen, onClose }: PixModalProps) {
  const router = useRouter();
  const { items, clearCart } = useCartStore();
  const [pixData, setPixData] = useState<PixPaymentResponse | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const total = items.reduce((acc, item) => acc + item.price * item.quantity, 0);

  useEffect(() => {
    if (isOpen && !pixData && !isGenerating) {
      setIsGenerating(true);
      generatePix(total).then((data) => {
        setPixData(data);
        setIsGenerating(false);

        // Simulando webhook de pagamento 
        // 80% chance de sucesso, 20% de falha/expirar
        const willSucceed = Math.random() > 0.2;
        simulatePixPayment(willSucceed, (result) => {
          if (result.success) {
            clearCart();
            router.push('/sucesso-pagamento');
          } else {
            router.push('/falha-pagamento');
          }
        }, 5000); // aguarda 5s antes do webhook
      });
    }
    
    if (!isOpen) {
      setPixData(null);
    }
  }, [isOpen, pixData, isGenerating, total, clearCart, router]);

  const handleCopy = () => {
    if (pixData) {
      navigator.clipboard.writeText(pixData.copyPasteKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <FeedbackModal
      isOpen={isOpen}
      onClose={onClose}
      title="Pagamento Pix"
      hideCloseButton
    >
      <div className="flex flex-col items-center justify-center gap-6 mt-4 w-full">
        {isGenerating || !pixData ? (
          <div className="flex flex-col items-center gap-4 py-8">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <Typography variant="body" className="text-on-surface opacity-70">
              Gerando seu código Pix Seguro...
            </Typography>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-6 w-full">
            <Typography variant="body" className="text-on-surface opacity-80 max-w-sm text-center">
              Abra o app do seu banco e escaneie o QRCode abaixo ou copie a chave Pix Copia e Cola.
            </Typography>

            <div className="w-48 h-48 bg-white p-2 rounded-lg flex items-center justify-center border-2 border-primary border-dashed">
              {/* Mock de Imagem do QRCode */}
              <div className="w-full h-full bg-gray-200 flex items-center justify-center text-gray-500 font-bold">
                [QR CODE]
              </div>
            </div>

            <div className="w-full max-w-sm flex items-center gap-2 bg-surface-container p-2 rounded-md border border-outline">
              <div className="flex-1 overflow-hidden">
                <p className="truncate text-sm font-mono text-on-surface opacity-70">
                  {pixData.copyPasteKey}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleCopy} className="flex-shrink-0">
                {copied ? <Check className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>

            <div className="flex items-center gap-2 mt-4 text-primary animate-pulse">
              <Loader2 className="w-4 h-4 animate-spin" />
              <Typography variant="label" className="font-bold">Aguardando confirmação do pagamento...</Typography>
            </div>
            
            <Button variant="outline" onClick={onClose} className="mt-4 w-full max-w-sm">
              Cancelar compra
            </Button>
          </div>
        )}
      </div>
    </FeedbackModal>
  );
}
