"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { Typography } from '@/reusable/ui/typography';

interface Step {
  title: string;
}

interface AuthStepIndicatorProps {
  steps: Step[];
  currentStep: number;
}

export function AuthStepIndicator({ steps, currentStep }: AuthStepIndicatorProps) {
  return (
    <div className="flex w-full items-center justify-between gap-2 mb-8">
      {steps.map((step, index) => {
        const isActive = index === currentStep;
        const isCompleted = index < currentStep;
        
        let state = 'pending';
        if (isActive) state = 'active';
        else if (isCompleted) state = 'completed';

        return (
          <div 
            key={step.title} 
            className="flex flex-col items-start flex-1 gap-1"
            data-state={state}
          >
            <Typography 
              variant="label" 
              className={`text-[0.65rem] md:text-xs tracking-wider transition-colors duration-300 ${isActive || isCompleted ? 'text-umber font-semibold' : 'text-gray-700'}`}
            >
              {step.title}
            </Typography>
            
            <div className="w-full h-1 bg-gray-200 rounded-full overflow-hidden relative">
              <motion.div
                className="absolute top-0 left-0 h-full bg-primary"
                initial={false}
                animate={{ 
                  width: isCompleted ? '100%' : (isActive ? '50%' : '0%') 
                }}
                transition={{ duration: 0.4, ease: "easeInOut" }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
