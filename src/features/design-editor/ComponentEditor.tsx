"use client";

import { useDesignSystem, DesignConfig } from "@/components/providers/DesignSystemProvider";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";

export function ComponentEditor() {
  const { config, updateConfig } = useDesignSystem();

  const handleSpacingChange = (key: keyof DesignConfig["spacing"], value: string) => {
    updateConfig({ spacing: { [key]: value } as any });
  };

  const handleComponentChange = (key: keyof DesignConfig["components"], value: string) => {
    updateConfig({ components: { [key]: value } as any });
  };

  // Helper to convert rem string to number for slider, assuming base 16px
  const parseRem = (val: string) => {
    const num = parseFloat(val.replace("rem", ""));
    return isNaN(num) ? 0.5 : num;
  };

  const parseVw = (val: string) => {
    const num = parseFloat(val.replace("vw", ""));
    return isNaN(num) ? 5 : num;
  };

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <Label htmlFor="radius">Global Border Radius</Label>
          <span className="text-xs font-mono">{config.spacing.radius}</span>
        </div>
        <Slider 
          id="radius"
          min={0} 
          max={3} 
          step={0.125} 
          value={[parseRem(config.spacing.radius)]} 
          onValueChange={(vals) => handleSpacingChange("radius", `${vals[0]}rem`)}
        />
        <p className="text-xs text-on-surface/60">
          Controls the roundness of cards, buttons, and inputs.
        </p>
      </div>

      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <Label htmlFor="pageMargin">Page Margin (Gutter)</Label>
          <span className="text-xs font-mono">{config.spacing.pageMargin}</span>
        </div>
        <Slider 
          id="pageMargin"
          min={0} 
          max={20} 
          step={1} 
          value={[parseVw(config.spacing.pageMargin)]} 
          onValueChange={(vals) => handleSpacingChange("pageMargin", `${vals[0]}vw`)}
        />
        <p className="text-xs text-on-surface/60">
          Controls the horizontal padding of the main layout.
        </p>
      </div>

      <hr className="border-outline/30" />

      <h3 className="font-headline text-lg">Buttons</h3>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="buttonGradient">Background (Gradient / Color)</Label>
          <Input 
            id="buttonGradient"
            value={config.components?.buttonGradient || ""}
            onChange={(e) => handleComponentChange("buttonGradient", e.target.value)}
            placeholder="linear-gradient(to right, #167FCC, #3C95E4)"
            className="bg-surfaceContainer"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="buttonShadow">Box Shadow</Label>
          <Input 
            id="buttonShadow"
            value={config.components?.buttonShadow || ""}
            onChange={(e) => handleComponentChange("buttonShadow", e.target.value)}
            placeholder="0 0 20px rgba(22, 127, 204, 0.3)"
            className="bg-surfaceContainer"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="buttonTextColor">Text Color</Label>
          <Input 
            id="buttonTextColor"
            value={config.components?.buttonTextColor || ""}
            onChange={(e) => handleComponentChange("buttonTextColor", e.target.value)}
            placeholder="#FFFFFF"
            className="bg-surfaceContainer"
          />
        </div>
      </div>

      <hr className="border-outline/30" />

      <h3 className="font-headline text-lg">Navigation</h3>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="navbarHoverColor">Hover Text Color</Label>
          <div className="flex gap-2">
            <Input 
              type="color"
              id="navbarHoverColorColorPicker"
              value={config.components?.navbarHoverColor || "#9342B3"}
              onChange={(e) => handleComponentChange("navbarHoverColor", e.target.value)}
              className="w-12 h-10 p-1 cursor-pointer rounded"
            />
            <Input 
              id="navbarHoverColor"
              value={config.components?.navbarHoverColor || ""}
              onChange={(e) => handleComponentChange("navbarHoverColor", e.target.value)}
              placeholder="var(--color-secondary) or #9342B3"
              className="bg-surfaceContainer flex-1"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="navbarTransitionDuration">Transition Duration</Label>
          <Input 
            id="navbarTransitionDuration"
            value={config.components?.navbarTransitionDuration || ""}
            onChange={(e) => handleComponentChange("navbarTransitionDuration", e.target.value)}
            placeholder="0.3s"
            className="bg-surfaceContainer"
          />
          <p className="text-xs text-on-surface/60">
            Time it takes for the color to transition on hover (e.g. 0.3s or 300ms).
          </p>
        </div>
      </div>
    </div>
  );
}
