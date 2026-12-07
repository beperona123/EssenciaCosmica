import fs from 'node:fs';
import path from 'node:path';

/**
 * "Admin UI foundations" check — shared by every admin OpenSpec capability
 * (`add-admin-dashboard`, `add-admin-orders`, `add-admin-products`, …).
 *
 * Every admin surface MUST obey `.agents/rules/design-system.md` and the
 * "Admin UI foundations" requirement:
 *   - text is rendered only through the shared <Typography> component
 *     (`src/reusable/ui/typography.tsx`) with `color="light-bg"` — never a raw
 *     `<p>` / `<span>` / `<h1>`–`<h6>` text tag;
 *   - no hardcoded Tailwind palette colours or hex literals — styling goes
 *     through the semantic design-system tokens;
 *   - borders / graph strokes / important-information emphasis use the
 *     near-black `umber` token (`border-umber` / `text-umber` / `stroke-umber`),
 *     EXCEPT order-status badges, which are exempt from the monochrome-`umber`
 *     rule and carry the semantic severity palette (`success` / `error` /
 *     `warning` / `info` tokens, per `admin-ui-consistency`) — still
 *     design-system tokens, still no palette colours or hex, so the checks
 *     below already permit them;
 *   - standard elements (tables, selects, dialogs) come from `src/reusable/ui`,
 *     not re-implemented from raw HTML.
 *
 * This runs repo-wide over `src/app/admin/**` and `src/features/admin/**`:
 *   - files in AUDITED must pass every rule;
 *   - files in PENDING_AUDIT are the pre-foundations screens owned by sibling
 *     changes — allowed to fail for now, but they must still exist;
 *   - any other file under those trees fails the completeness guard, so a new
 *     admin screen cannot land without either being compliant or being
 *     explicitly parked in PENDING_AUDIT.
 */

const ADMIN_ROOTS = ['src/app/admin', 'src/features/admin'];

/** Audited & compliant. Each admin change appends its pages/components here. */
const AUDITED = [
  // add-admin-dashboard
  'src/app/admin/(dashboard)/page.tsx',
  'src/reusable/ui/date-range-picker.tsx',
  'src/reusable/ui/calendar.tsx',
  // add-admin-orders
  'src/app/admin/(dashboard)/orders/page.tsx',
  'src/app/admin/(dashboard)/orders/[id]/page.tsx',
  'src/features/admin/components/AdminFormActions.tsx',
  'src/features/admin/components/AdminPageHeader.tsx',
  'src/features/admin/components/AdminTable.tsx',
  'src/features/admin/components/AdminListCard.tsx',
  'src/features/admin/components/StatusBadge.tsx',
  'src/features/admin/components/ConfirmDialog.tsx',
  // promotions-engine-and-admin
  'src/features/admin/components/OrderPromotionBreakdown.tsx',
  'src/features/admin/components/PromotionForm.tsx',
  // add-admin-promotions
  'src/app/admin/(dashboard)/promotions/page.tsx',
  'src/app/admin/(dashboard)/promotions/new/page.tsx',
  'src/app/admin/(dashboard)/promotions/[id]/page.tsx',
  // add-admin-batches
  'src/app/admin/(dashboard)/batches/page.tsx',
  'src/app/admin/(dashboard)/batches/new/page.tsx',
  'src/app/admin/(dashboard)/batches/[id]/page.tsx',
  'src/features/admin/components/BatchForm.tsx',
  // add-admin-products
  'src/app/admin/(dashboard)/products/page.tsx',
  'src/app/admin/(dashboard)/products/new/page.tsx',
  'src/app/admin/(dashboard)/products/[id]/page.tsx',
  'src/features/admin/components/ProductForm.tsx',
  'src/features/admin/components/ProductMediaSection.tsx',
  // add-admin-customers
  'src/app/admin/(dashboard)/users/page.tsx',
  'src/app/admin/(dashboard)/users/[id]/page.tsx',
  // packaging-catalog-and-packing-solver
  'src/app/admin/(dashboard)/packaging/page.tsx',
  'src/app/admin/(dashboard)/packaging/new/page.tsx',
  'src/app/admin/(dashboard)/packaging/[id]/page.tsx',
  'src/features/admin/components/PackagingForm.tsx',
  'src/features/admin/components/PackagingOverridesSection.tsx',
  // store-fiscal-and-carrier-config
  'src/app/admin/(dashboard)/config/page.tsx',
  'src/features/admin/components/StoreConfigForm.tsx',
  // page-view-transitions-and-skeletons
  'src/app/admin/template.tsx',
  'src/app/admin/(dashboard)/orders/loading.tsx',
  'src/app/admin/(dashboard)/products/loading.tsx',
  'src/app/admin/(dashboard)/promotions/loading.tsx',
  'src/app/admin/(dashboard)/users/loading.tsx',
  // superfrete-shipment-dispatch
  'src/app/admin/(dashboard)/tarefas/page.tsx',
  'src/features/admin/components/ShipmentEnvioCard.tsx',
  // admin-nfe
  'src/app/admin/(dashboard)/nfe/page.tsx',
  // product-categories
  'src/app/admin/(dashboard)/categories/page.tsx',
  'src/features/admin/components/CategoryForm.tsx',
  'src/features/admin/components/ActiveCategoryGuard.tsx',
  // address-cep-autofill
  'src/features/admin/components/CorrectedAddressFields.tsx',
  // manual-fulfilment
  'src/features/admin/components/ManualNfeAttach.tsx',
  'src/features/admin/components/ExternalDispatchForm.tsx',
  // storefront-launch-checklist-and-e2e
  'src/app/admin/(dashboard)/lancamento/page.tsx',
  // sentry-sourcemaps-and-alerts
  'src/app/admin/(dashboard)/monitoring/page.tsx',
  // admin-layout-legibility
  'src/app/admin/(dashboard)/layout.tsx',
  'src/app/admin/login/page.tsx',
  'src/features/admin/components/CustomerAddress.tsx',
  'src/features/admin/components/AdminLoading.tsx',
  'src/features/admin/components/AdminLinkPending.tsx',
  'src/app/admin/(dashboard)/loading.tsx',
  'src/app/admin/(dashboard)/products/new/loading.tsx',
  'src/app/admin/(dashboard)/products/[id]/loading.tsx',
  'src/app/admin/(dashboard)/orders/[id]/loading.tsx',
];

/**
 * Pre-foundations admin UI, owned by other in-flight OpenSpec changes. Each of
 * those changes migrates its files and moves them from here into AUDITED as it
 * lands its own UI-foundations task. New files may NOT be parked here.
 */
const PENDING_AUDIT = [
  'src/app/admin/(dashboard)/shipping/page.tsx',
  'src/features/admin/components/AdminSidebar.tsx',
];

const PALETTE_COLOR =
  /\b(?:bg|text|border|ring|divide|from|via|to|fill|stroke|outline|shadow|accent|caret|decoration|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
const HEX_LITERAL = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/;
// `<p>` / `<h1..6>` are text elements: any content in them is a violation.
// `<span>` is only a violation when it wraps literal text or a string expression
// (a `{icon}`-style ReactNode expression is legitimate and is not flagged).
const RAW_TEXT_TAG =
  /<(?:p|h[1-6])(?:\s[^>]*)?>\s*(?:\{[^}]*\}|[^<\s{])|<span(?:\s[^>]*)?>\s*(?:\{\s*['"]|[^<\s{])/;
// Standard elements that must come from `src/reusable/ui`, never raw HTML.
const RAW_PRIMITIVE_TAG = /<(?:table|thead|tbody|tfoot|select|dialog)\b/;
const TYPOGRAPHY_COLOR = /<Typography\b[^>]*\scolor=(?:"([^"]*)"|\{\s*'([^']*)'\s*\})/g;

function walk(dir: string): string[] {
  const abs = path.join(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(rel));
    else if (/\.tsx$/.test(entry.name) && !/\.(spec|test)\.tsx$/.test(entry.name)) out.push(rel);
  }
  return out;
}

const discovered = ADMIN_ROOTS.flatMap(walk).map((p) => p.split(path.sep).join('/'));

describe('Admin UI foundations', () => {
  describe('completeness guard (src/app/admin, src/features/admin)', () => {
    it('every admin .tsx is either AUDITED or explicitly PENDING_AUDIT', () => {
      const known = new Set([...AUDITED, ...PENDING_AUDIT]);
      const unclassified = discovered.filter((f) => !known.has(f));
      expect(unclassified).toEqual([]);
    });

    it('no stale PENDING_AUDIT entries', () => {
      const present = new Set(discovered);
      expect(PENDING_AUDIT.filter((f) => !present.has(f))).toEqual([]);
    });

    it('no PENDING_AUDIT entry has quietly also been marked AUDITED', () => {
      const audited = new Set(AUDITED);
      expect(PENDING_AUDIT.filter((f) => audited.has(f))).toEqual([]);
    });
  });

  for (const rel of AUDITED) {
    describe(rel, () => {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

      it('renders text only through <Typography> (no raw <p>/<span>/<h*> text)', () => {
        expect(src).not.toMatch(RAW_TEXT_TAG);
      });

      it('uses reusable/ui primitives, not raw table/select/dialog HTML', () => {
        expect(src).not.toMatch(RAW_PRIMITIVE_TAG);
      });

      it('uses no hardcoded Tailwind palette colours', () => {
        expect(src).not.toMatch(PALETTE_COLOR);
      });

      it('uses no hardcoded hex colours', () => {
        expect(src).not.toMatch(HEX_LITERAL);
      });

      it('sets every <Typography color=…> to the light-bg variant', () => {
        const found = [...src.matchAll(TYPOGRAPHY_COLOR)].map((m) => m[1] ?? m[2]);
        for (const value of found) {
          expect(value).toBe('light-bg');
        }
      });
    });
  }
});
