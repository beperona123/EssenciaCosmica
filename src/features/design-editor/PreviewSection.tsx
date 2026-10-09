"use client";

import Link from "next/link";
import { Button } from "@/reusable/ui/button";
import { Input } from "@/reusable/ui/input";
import { Label } from "@/reusable/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/reusable/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/reusable/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/reusable/ui/accordion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/reusable/ui/select";
import { Separator } from "@/reusable/ui/separator";
import { Slider } from "@/reusable/ui/slider";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/reusable/ui/table";
import { Toggle } from "@/reusable/ui/toggle";
import { ReservationRing } from "@/reusable/ui/ReservationRing";
import { toast } from "sonner";
import { Toaster } from "@/reusable/ui/sonner";
import { Bold, Italic, Underline } from "lucide-react";
// Since chart requires specific setup with recharts, we'll provide a placeholder or a simple layout block for it to keep it clean.
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from "@/reusable/ui/chart";
import { LogoVertical } from "@/reusable/brand/LogoVertical";
import { LogoIcon } from "@/reusable/brand/LogoIcon";
import { LogoHorizontal } from "@/reusable/brand/LogoHorizontal";
import { Typography } from "@/reusable/ui/typography";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import { GoogleSignInButton } from "@/features/auth/components/GoogleSignInButton";
import { ProfileDetailsFields } from "@/features/profile/components/ProfileDetailsFields";
import { EditableSectionPreview } from "./EditableSectionPreview";
import { Form } from "@/reusable/ui/form";
import { useForm } from "react-hook-form";

const chartData = [
  { month: "January", desktop: 186, mobile: 80 },
  { month: "February", desktop: 305, mobile: 200 },
  { month: "March", desktop: 237, mobile: 120 },
];

const chartConfig = {
  desktop: {
    label: "Desktop",
    color: "var(--color-primary)",
  },
  mobile: {
    label: "Mobile",
    color: "var(--color-secondary)",
  },
} satisfies ChartConfig;


/** `/completar-perfil`'s building blocks on the auth card (complete-profile-page-redesign). */
function ProfileDetailsPreview() {
  const form = useForm({
    defaultValues: { cpf: "", phone: "", cep: "", street: "", number: "", complement: "", neighborhood: "", city: "", state: "" },
  });
  return (
    <div className="w-full flex flex-col gap-8">
      <GoogleSignInButton />
      <Form {...form}>
        <form className="w-full">
          <ProfileDetailsFields />
        </form>
      </Form>
    </div>
  );
}

export function PreviewSection() {
  return (
    <div className="max-w-5xl mx-auto space-y-12 pb-24">
      <Toaster />
      <div className="space-y-2">
        <h1 className="font-headline text-5xl">Live Preview</h1>
        <p className="font-body opacity-70 text-lg">
          Any changes you make in the sidebar will instantly reflect here and across the entire application.
        </p>
      </div>

      <Separator />

      <section className="space-y-6">
        <h2 className="font-headline text-3xl">Typography</h2>
        <div className="space-y-4 p-6 rounded-[var(--radius)] border border-outline/30">
          <div className="mb-6 p-6 border border-outline/30 rounded-[var(--radius)] text-center">
            <Typography variant="hero" as="h1">Ative o magnetismo que existe em você.</Typography>
            <Typography variant="subhero" as="p">Padrão de texto de subtítulo: Essências ardentes do universo prontas para um ritual.</Typography>
          </div>
          <Typography variant="h1" as="h1">Display Large</Typography>
          <Typography variant="h2" as="h2">Heading Medium</Typography>
          <Typography variant="body" as="p">
            This is a block of body text. It demonstrates the primary readable font family. The quick brown fox jumps over the lazy dog.
            <strong> Bold text </strong> and <em>italic text</em> are supported.
          </Typography>
          <Typography variant="label" as="span" className="block mt-4">Label / Eyebrow Text</Typography>
          <div className="mt-4 flex flex-col gap-1">
            <Typography variant="amount" as="span">R$ 187,40</Typography>
            <Typography variant="timer" as="span">Expira em 11:42</Typography>
            <ReservationRing status="reserved" secondsLeft={768} ttlSeconds={900} className="mt-2" />
            <ReservationRing status="ending" secondsLeft={105} ttlSeconds={900} />
          </div>
          <div className="mt-4 p-4 border border-outline/30 rounded">
            <Typography variant="footerLink" as="span" className="block mb-2 opacity-50 text-xs">Exemplo de Link do Rodapé:</Typography>
            <a href="/privacidade" className="hover:underline">
              <Typography variant="footerLink" as="span">Política de Privacidade</Typography>
            </a>
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="font-headline text-3xl">Navigation & Image Overlays</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4 p-6 rounded-[var(--radius)] border border-outline/30 flex flex-col items-center justify-center min-h-[200px]">
            <h3 className="font-headline text-xl mb-4 text-center">Brand Logos (SVG)</h3>
            <div className="flex flex-wrap items-center justify-center gap-8">
              <Link
                href="/"
                title="Go to Home"
                className="flex flex-col items-center gap-2 text-[color:var(--color-logo-color)] hover:text-[color:var(--navbar-hover-color)] transition-colors cursor-pointer"
                style={{ transitionDuration: 'var(--navbar-transition-duration)' }}
              >
                <LogoHorizontal className="w-40 h-auto" />
                <span className="text-xs opacity-60 font-mono">Horizontal</span>
              </Link>
              <Link
                href="/"
                title="Go to Home"
                className="flex flex-col items-center gap-2 text-[color:var(--color-logo-color)] hover:text-[color:var(--navbar-hover-color)] transition-colors cursor-pointer"
                style={{ transitionDuration: 'var(--navbar-transition-duration)' }}
              >
                <LogoVertical className="w-16 h-auto" />
                <span className="text-xs opacity-60 font-mono">Vertical</span>
              </Link>
              <Link
                href="/"
                title="Go to Home"
                className="flex flex-col items-center gap-2 text-[color:var(--color-logo-color)] hover:text-[color:var(--navbar-hover-color)] transition-colors cursor-pointer"
                style={{ transitionDuration: 'var(--navbar-transition-duration)' }}
              >
                <LogoIcon className="w-10 h-10" />
                <span className="text-xs opacity-60 font-mono">Icon</span>
              </Link>
            </div>
          </div>
          <div className="space-y-4 p-6 rounded-[var(--radius)] border border-outline/30 flex flex-col justify-center min-h-[200px] relative overflow-hidden">
            {/* Fake Dark Image Background */}
            <div className="absolute inset-0 bg-surface/80" />
            <div className="relative z-10 space-y-2">
              <h3 className="font-headline text-2xl text-[color:var(--color-text-on-image-dark)]">Dark Image Overlay</h3>
              <p className="font-body text-sm text-[color:var(--color-text-on-image-dark)] opacity-90">
                This text uses the &quot;Text on Dark Image&quot; color.
              </p>
            </div>
          </div>
          <div className="space-y-4 p-6 rounded-[var(--radius)] border border-outline/30 flex flex-col justify-center min-h-[200px] relative overflow-hidden md:col-span-2">
            {/* Fake Light Image Background */}
            <div className="absolute inset-0 bg-pureWhite" />
            <div className="relative z-10 space-y-2">
              <h3 className="font-headline text-2xl text-[color:var(--color-text-on-image-light)]">Light Image Overlay</h3>
              <p className="font-body text-sm text-[color:var(--color-text-on-image-light)] opacity-90">
                This text uses the &quot;Text on Light Image&quot; color.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="font-headline text-3xl">Buttons & Interactions</h2>
        <div className="flex flex-wrap gap-4 items-center mb-6 p-4 border border-outline/30 rounded-[var(--radius)] bg-surface">
          <span className="font-label text-sm uppercase tracking-widest w-full block">Hero Call to Action</span>
          <Button variant="main" size="main">Adquirir Desejo</Button>
        </div>
        <div className="flex flex-wrap gap-4 items-center">
          <Button>Primary Button</Button>
          <Button variant="secondary">Secondary Button</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link Style</Button>

          <div className="flex items-center gap-2 border p-1 rounded-[var(--radius)] border-outline/30">
            <Toggle aria-label="Toggle bold">
              <Bold className="h-4 w-4" />
            </Toggle>
            <Toggle aria-label="Toggle italic" variant="outline">
              <Italic className="h-4 w-4" />
            </Toggle>
            <Toggle aria-label="Toggle underline">
              <Underline className="h-4 w-4" />
            </Toggle>
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="font-headline text-3xl">Form Elements</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email address</Label>
              <Input id="email" type="email" placeholder="nome@exemplo.com" />
            </div>

            <div className="space-y-2">
              <Label>Favorite Element</Label>
              <Select>
                <SelectTrigger>
                  <SelectValue placeholder="Select an element" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fire">Fire</SelectItem>
                  <SelectItem value="water">Water</SelectItem>
                  <SelectItem value="earth">Earth</SelectItem>
                  <SelectItem value="air">Air</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Intensity</Label>
              <Slider defaultValue={[50]} max={100} step={1} />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-headline text-xl mb-4 text-center">Auth Layout & Login Form</h3>
            <div className="relative border border-outline/30 rounded-[var(--radius)] overflow-hidden min-h-[500px] flex items-center justify-center bg-surface-container">
              {/* Simulating a mini page for AuthLayout */}
              <div className="transform scale-[0.8] origin-top w-[120%] h-[600px] pointer-events-none">
                <AuthLayout>
                  <div className="flex flex-col items-center justify-center text-center space-y-6 w-full">
                    <Typography variant="h3" as="h1" className="mb-2">Entre em sua conta</Typography>
                    <LoginForm onSuccess={() => { }} />
                  </div>
                </AuthLayout>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-headline text-xl mb-4 text-center">Google Button & Profile Details Fields</h3>
            <div className="relative border border-outline/30 rounded-[var(--radius)] overflow-hidden min-h-[500px] flex items-center justify-center bg-surface-container">
              <div className="transform scale-[0.8] origin-top w-[120%] pointer-events-none">
                <AuthLayout>
                  <ProfileDetailsPreview />
                </AuthLayout>
              </div>
            </div>
          </div>

          <div className="space-y-4 md:col-span-2">
            <h3 className="font-headline text-xl mb-4 text-center">Editable Section (view / edit)</h3>
            <EditableSectionPreview />
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="font-headline text-3xl">Complex Components</h2>

        <Tabs defaultValue="account" className="w-full">
          <TabsList>
            <TabsTrigger value="account">Account</TabsTrigger>
            <TabsTrigger value="password">Password</TabsTrigger>
          </TabsList>
          <TabsContent value="account" className="p-4 border rounded-[var(--radius)] mt-2">
            Make changes to your account here.
          </TabsContent>
          <TabsContent value="password" className="p-4 border rounded-[var(--radius)] mt-2">
            Change your password here.
          </TabsContent>
        </Tabs>

        <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="item-1">
            <AccordionTrigger className="font-headline">Is it accessible?</AccordionTrigger>
            <AccordionContent className="font-body">
              Yes. It adheres to the WAI-ARIA design pattern.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-2">
            <AccordionTrigger className="font-headline">Is it styled?</AccordionTrigger>
            <AccordionContent className="font-body">
              Yes. It comes with default styles that matches the other components&apos; aesthetic.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </section>

      <section className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-3xl">Data & Feedback</h2>
          <Button onClick={() => toast("A mystical event occurred!", { description: "The stars have aligned perfectly." })}>
            Trigger Toast
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline">Recent Orders</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableCaption>A list of your recent invoices.</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[100px]">Invoice</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">INV001</TableCell>
                  <TableCell>Paid</TableCell>
                  <TableCell>Credit Card</TableCell>
                  <TableCell className="text-right">$250.00</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">INV002</TableCell>
                  <TableCell>Pending</TableCell>
                  <TableCell>PayPal</TableCell>
                  <TableCell className="text-right">$150.00</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline">Analytics</CardTitle>
            <CardDescription className="font-body">Traffic overview</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={chartConfig} className="min-h-[200px] w-full">
              <BarChart accessibilityLayer data={chartData}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="month"
                  tickLine={false}
                  tickMargin={10}
                  axisLine={false}
                  tickFormatter={(value) => value.slice(0, 3)}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="desktop" fill="var(--color-primary)" radius={4} />
                <Bar dataKey="mobile" fill="var(--color-secondary)" radius={4} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </section>

    </div>
  );
}
