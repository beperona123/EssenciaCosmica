"use client";

import { useDesignSystem, DesignConfig } from "@/reusable/providers/DesignSystemProvider";
import { Label } from "@/reusable/ui/label";
import { Input } from "@/reusable/ui/input";

const FontInput = ({ 
  label, 
  configKey, 
  description,
  config,
  onChange
}: { 
  label: string; 
  configKey: keyof DesignConfig["typography"]; 
  description: string;
  config: DesignConfig;
  onChange: (key: keyof DesignConfig["typography"], value: string) => void;
}) => (
  <div className="space-y-2">
    <Label htmlFor={configKey}>{label}</Label>
    <Input 
      id={configKey}
      type="text" 
      value={config.typography[configKey]} 
      onChange={(e) => onChange(configKey, e.target.value)}
      placeholder="e.g. Roboto, Open Sans, Cinzel Decorative"
    />
    <p className="text-xs opacity-60">{description}</p>
  </div>
);

export function TypographyEditor() {
  const { config, updateConfig } = useDesignSystem();

  const handleFontChange = (key: keyof DesignConfig["typography"], value: string) => {
    updateConfig({ typography: { [key]: value } as any });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-md bg-secondary/10 p-4 border border-secondary/20">
        <h3 className="font-headline mb-2">Google Fonts Integration</h3>
        <p className="text-sm opacity-80">
          Enter any Google Font name exactly as it appears on fonts.google.com. 
          The system will automatically fetch and apply it.
        </p>
      </div>

      <FontInput 
        label="Headline Font Family" 
        configKey="headlineFont" 
        description="Used for main titles and hero sections (h1, h2, h3)."
        config={config}
        onChange={handleFontChange}
      />
      
      <FontInput 
        label="Body Font Family" 
        configKey="bodyFont" 
        description="Used for standard paragraphs and generic text."
        config={config}
        onChange={handleFontChange}
      />

      <FontInput 
        label="Label Font Family" 
        configKey="labelFont" 
        description="Used for small caps, metadata, eyebrows, and input labels."
        config={config}
        onChange={handleFontChange}
      />
    </div>
  );
}
