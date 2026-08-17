"use client";

import React, { createContext, useContext, useState } from 'react';
import { motion } from 'framer-motion';
import { RoughCard } from '@/components/ui/RoughCard';
import { AuthStepIndicator } from './AuthStepIndicator';

type AuthStep = { title: string };

interface AuthLayoutContextType {
  setSteps: (steps: AuthStep[]) => void;
  setCurrentStep: (step: number) => void;
}

const AuthLayoutContext = createContext<AuthLayoutContextType | null>(null);

export function useAuthLayout() {
  return useContext(AuthLayoutContext);
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  const [steps, setSteps] = useState<AuthStep[]>([]);
  const [currentStep, setCurrentStep] = useState(0);

  return (
    <AuthLayoutContext.Provider value={{ setSteps, setCurrentStep }}>
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-t from-surface via-surface to-white pt-[23vh] pb-[10vh] px-page-margin relative overflow-hidden">
        <motion.div
          className="w-full max-w-4xl z-10 flex flex-col items-center"
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        >
          {steps.length > 0 && (
            <div className="w-full flex justify-center mb-6">
              <AuthStepIndicator steps={steps} currentStep={currentStep} />
            </div>
          )}
          <RoughCard
            className="flex flex-col items-center justify-center p-8 md:p-10"
            containerClassName="rounded-2xl w-full"
            noiseScale={60}
            noiseFrequency={0.03}
            backgroundContent={
              <>
                {/* Texture Background */}
                <div
                  className="absolute inset-0 z-0 pointer-events-none"
                  style={{
                    backgroundImage: "url('/images/Cloth_Tile_Texture.png')",
                    backgroundRepeat: "repeat",
                    backgroundSize: "600px"
                  }}
                />
                {/* Color Overlay with Mix Blend */}
                <div className="absolute inset-0 z-0 pointer-events-none bg-secondary-container/80 mix-blend-multiply" />
              </>
            }
          >
            {/* Content */}
            <div className="relative z-10 w-full flex flex-col items-center">
              {children}
            </div>
          </RoughCard>
        </motion.div>
      </div>
    </AuthLayoutContext.Provider>
  );
}
