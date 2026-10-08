"use client";

import { useDesignSystem, DesignConfig } from "@/reusable/providers/DesignSystemProvider";
import { Label } from "@/reusable/ui/label";
import { Input } from "@/reusable/ui/input";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/reusable/ui/accordion";

const ColorInput = ({ 
  label, 
  configKey, 
  config, 
  onChange 
}: { 
  label: string; 
  configKey: keyof DesignConfig["colors"]; 
  config: DesignConfig; 
  onChange: (key: keyof DesignConfig["colors"], value: string) => void;
}) => (
  <div className="flex items-center justify-between gap-4">
    <Label htmlFor={configKey} className="flex-1">{label}</Label>
    <div className="flex items-center gap-2">
      <Input 
        type="color" 
        id={configKey} 
        value={config.colors[configKey]} 
        onChange={(e) => onChange(configKey, e.target.value)}
        className="w-12 h-10 p-1 cursor-pointer rounded"
      />
      <Input 
        type="text" 
        value={config.colors[configKey]} 
        onChange={(e) => onChange(configKey, e.target.value)}
        className="w-24 font-mono text-xs uppercase"
      />
    </div>
  </div>
);

export function ColorEditor() {
  const { config, updateConfig } = useDesignSystem();

  const handleColorChange = (key: keyof DesignConfig["colors"], value: string) => {
    updateConfig({ colors: { [key]: value } });
  };

  return (
    <Accordion type="multiple" defaultValue={["brand", "surfaces", "neutrals"]}>
      <AccordionItem value="brand">
        <AccordionTrigger>Brand & Accents</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Primary" configKey="primary" config={config} onChange={handleColorChange} />
          <ColorInput label="Primary Container" configKey="primaryContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Secondary" configKey="secondary" config={config} onChange={handleColorChange} />
          <ColorInput label="Secondary Container" configKey="secondaryContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Tertiary" configKey="tertiary" config={config} onChange={handleColorChange} />
          <ColorInput label="Tertiary Container" configKey="tertiaryContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Logo Color" configKey="logoColor" config={config} onChange={handleColorChange} />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="surfaces">
        <AccordionTrigger>Surfaces & Backgrounds</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Surface" configKey="surface" config={config} onChange={handleColorChange} />
          <ColorInput label="Surface Container" configKey="surfaceContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="On Surface (Text)" configKey="onSurface" config={config} onChange={handleColorChange} />
          <ColorInput label="Outline (Borders)" configKey="outline" config={config} onChange={handleColorChange} />
          <ColorInput label="Umber (Base)" configKey="umber" config={config} onChange={handleColorChange} />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="neutrals">
        <AccordionTrigger>Neutrals & Highlights</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Starlight" configKey="starlight" config={config} onChange={handleColorChange} />
          <ColorInput label="Pure White" configKey="pureWhite" config={config} onChange={handleColorChange} />
          <ColorInput label="Void Black" configKey="voidBlack" config={config} onChange={handleColorChange} />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="imageOverlays">
        <AccordionTrigger>Image Overlays (Text)</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Text on Light Image" configKey="textOnImageLight" config={config} onChange={handleColorChange} />
          <ColorInput label="Text on Dark Image" configKey="textOnImageDark" config={config} onChange={handleColorChange} />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="semantic">
        <AccordionTrigger>Semantic & Feedback</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Success" configKey="success" config={config} onChange={handleColorChange} />
          <ColorInput label="Success Container" configKey="successContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Error" configKey="error" config={config} onChange={handleColorChange} />
          <ColorInput label="Error Container" configKey="errorContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Warning" configKey="warning" config={config} onChange={handleColorChange} />
          <ColorInput label="Warning Container" configKey="warningContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Info" configKey="info" config={config} onChange={handleColorChange} />
          <ColorInput label="Info Container" configKey="infoContainer" config={config} onChange={handleColorChange} />
          <ColorInput label="Success on Surface (text)" configKey="successOnSurface" config={config} onChange={handleColorChange} />
          <ColorInput label="Error on Surface (text)" configKey="errorOnSurface" config={config} onChange={handleColorChange} />
          <ColorInput label="Warning on Surface (text)" configKey="warningOnSurface" config={config} onChange={handleColorChange} />
          <ColorInput label="Info on Surface (text)" configKey="infoOnSurface" config={config} onChange={handleColorChange} />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
