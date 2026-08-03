"use client";

import { useDesignSystem, DesignConfig } from "@/components/providers/DesignSystemProvider";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

export function TypographyEditor() {
  const { config, updateConfig } = useDesignSystem();

  const handleFontChange = (key: keyof DesignConfig["typography"], value: string) => {
    updateConfig({ typography: { [key]: value } as any });
  };

  const FontInput = ({ label, configKey, description }: { label: string; configKey: keyof DesignConfig["typography"]; description: string }) => (
    <div className="space-y-2">
      <Label htmlFor={configKey}>{label}</Label>
      <Input 
        id={configKey}
        type="text" 
        value={config.typography[configKey]} 
        onChange={(e) => handleFontChange(configKey, e.target.value)}
        placeholder="e.g. Roboto, Open Sans, Cinzel Decorative"
      />
      <p className="text-xs text-on-surface/60">{description}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-md bg-secondary/10 p-4 border border-secondary/20">
        <h3 className="font-headline text-secondary mb-2">Google Fonts Integration</h3>
        <p className="text-sm text-on-surface/80">
          Enter any Google Font name exactly as it appears on fonts.google.com. 
          The system will automatically fetch and apply it.
        </p>
      </div>

      <FontInput 
        label="Headline Font Family" 
        configKey="headlineFont" 
        description="Used for main titles and hero sections (h1, h2, h3)."
      />
      
      <FontInput 
        label="Body Font Family" 
        configKey="bodyFont" 
        description="Used for standard paragraphs and generic text."
      />

      <FontInput 
        label="Label Font Family" 
        configKey="labelFont" 
        description="Used for small caps, metadata, eyebrows, and input labels."
      />
    </div>
  );
}
