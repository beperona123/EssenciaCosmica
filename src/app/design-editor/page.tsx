"use client";

import { useState, useRef } from "react";
import { useDesignSystem } from "@/components/providers/DesignSystemProvider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Download, Upload } from "lucide-react";
import { ColorEditor } from "@/features/design-editor/ColorEditor";
import { TypographyEditor } from "@/features/design-editor/TypographyEditor";
import { ComponentEditor } from "@/features/design-editor/ComponentEditor";
import { PreviewSection } from "@/features/design-editor/PreviewSection";

export default function DesignEditorPage() {
  const { exportConfig, importConfig, resetConfig } = useDesignSystem();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          if (event.target?.result) {
            importConfig(event.target.result as string);
          }
        } catch (error) {
          console.error("Invalid config file", error);
        }
      };
      reader.readAsText(file);
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-surfaceContainer text-on-surface">
      {/* Sidebar Controls */}
      <div className="w-[400px] flex-shrink-0 border-r border-outline flex flex-col h-full bg-surface">
        <div className="p-4 border-b border-outline flex justify-between items-center">
          <h1 className="font-headline text-xl text-primary">Design Editor</h1>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" onClick={exportConfig} title="Export JSON">
              <Download className="w-4 h-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={() => fileInputRef.current?.click()} title="Import JSON">
              <Upload className="w-4 h-4" />
            </Button>
            <input 
              type="file" 
              accept=".json" 
              className="hidden" 
              ref={fileInputRef} 
              onChange={handleFileUpload} 
            />
          </div>
        </div>
        
        <Tabs defaultValue="colors" className="flex-1 flex flex-col overflow-hidden">
          <TabsList className="w-full rounded-none border-b border-outline justify-start px-4 h-12">
            <TabsTrigger value="colors">Colors</TabsTrigger>
            <TabsTrigger value="typography">Typography</TabsTrigger>
            <TabsTrigger value="components">UI & Spacing</TabsTrigger>
          </TabsList>
          
          <div className="flex-1 overflow-y-auto p-4 space-y-6">
            <TabsContent value="colors" className="mt-0 border-none outline-none">
              <ColorEditor />
            </TabsContent>
            <TabsContent value="typography" className="mt-0 border-none outline-none">
              <TypographyEditor />
            </TabsContent>
            <TabsContent value="components" className="mt-0 border-none outline-none">
              <ComponentEditor />
            </TabsContent>
          </div>
        </Tabs>

        <div className="p-4 border-t border-outline">
          <Button variant="destructive" className="w-full" onClick={resetConfig}>
            Reset to Default
          </Button>
        </div>
      </div>

      {/* Live Preview Area */}
      <div className="flex-1 overflow-y-auto p-8 relative bg-surface" style={{ padding: "var(--page-margin)" }}>
        <PreviewSection />
      </div>
    </div>
  );
}
