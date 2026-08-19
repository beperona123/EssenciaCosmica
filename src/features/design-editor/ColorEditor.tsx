"use client";

import { useDesignSystem, DesignConfig } from "@/reusable/providers/DesignSystemProvider";
import { Label } from "@/reusable/ui/label";
import { Input } from "@/reusable/ui/input";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/reusable/ui/accordion";

export function ColorEditor() {
  const { config, updateConfig } = useDesignSystem();

  const handleColorChange = (key: keyof DesignConfig["colors"], value: string) => {
    updateConfig({ colors: { [key]: value } as any });
  };

  const ColorInput = ({ label, configKey }: { label: string; configKey: keyof DesignConfig["colors"] }) => (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={configKey} className="flex-1">{label}</Label>
      <div className="flex items-center gap-2">
        <Input 
          type="color" 
          id={configKey} 
          value={config.colors[configKey]} 
          onChange={(e) => handleColorChange(configKey, e.target.value)}
          className="w-12 h-10 p-1 cursor-pointer rounded"
        />
        <Input 
          type="text" 
          value={config.colors[configKey]} 
          onChange={(e) => handleColorChange(configKey, e.target.value)}
          className="w-24 font-mono text-xs uppercase"
        />
      </div>
    </div>
  );

  return (
    <Accordion type="multiple" defaultValue={["brand", "surfaces", "neutrals"]}>
      <AccordionItem value="brand">
        <AccordionTrigger>Brand & Accents</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Primary" configKey="primary" />
          <ColorInput label="Primary Container" configKey="primaryContainer" />
          <ColorInput label="Secondary" configKey="secondary" />
          <ColorInput label="Secondary Container" configKey="secondaryContainer" />
          <ColorInput label="Tertiary" configKey="tertiary" />
          <ColorInput label="Tertiary Container" configKey="tertiaryContainer" />
          <ColorInput label="Logo Color" configKey="logoColor" />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="surfaces">
        <AccordionTrigger>Surfaces & Backgrounds</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Surface" configKey="surface" />
          <ColorInput label="Surface Container" configKey="surfaceContainer" />
          <ColorInput label="On Surface (Text)" configKey="onSurface" />
          <ColorInput label="Outline (Borders)" configKey="outline" />
          <ColorInput label="Umber (Base)" configKey="umber" />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="neutrals">
        <AccordionTrigger>Neutrals & Highlights</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Starlight" configKey="starlight" />
          <ColorInput label="Pure White" configKey="pureWhite" />
          <ColorInput label="Void Black" configKey="voidBlack" />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="imageOverlays">
        <AccordionTrigger>Image Overlays (Text)</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Text on Light Image" configKey="textOnImageLight" />
          <ColorInput label="Text on Dark Image" configKey="textOnImageDark" />
        </AccordionContent>
      </AccordionItem>
      
      <AccordionItem value="semantic">
        <AccordionTrigger>Semantic & Feedback</AccordionTrigger>
        <AccordionContent className="space-y-4 pt-4">
          <ColorInput label="Success" configKey="success" />
          <ColorInput label="Success Container" configKey="successContainer" />
          <ColorInput label="Error" configKey="error" />
          <ColorInput label="Error Container" configKey="errorContainer" />
          <ColorInput label="Warning" configKey="warning" />
          <ColorInput label="Warning Container" configKey="warningContainer" />
          <ColorInput label="Info" configKey="info" />
          <ColorInput label="Info Container" configKey="infoContainer" />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
