/**
 * Dev database seed.
 *
 *   npm run seed            # seeds the database in .env       (dev: "mydb")
 *   npm run seed:test       # seeds the database in .env.test  (test: "testdb")
 *
 * Wipes every application table it owns and repopulates a small, deliberately
 * curated catalogue an admin can meaningfully click through
 * (`product-categories`):
 *
 *   - 3 categories, 3 products (one per category, with media and one ACTIVE
 *     batch each, so the storefront can actually sell them), and 3 packaging
 *     boxes sized to fit them;
 *   - the sample customers, their addresses, and one shipping rule per state.
 *
 * No promotions or orders — create those through the admin / storefront when
 * a scenario needs them. `StoreConfig` is seeded separately
 * (`npm run seed:store-config`).
 *
 * Re-runnable: it TRUNCATEs first, so running it again gives a fresh dataset.
 *
 * Does NOT create an admin account — every admin's credentials should be
 * chosen by whoever needs them, not hardcoded here. Use `npm run admin:create`
 * (see DEVENVIRONMENT.md) after seeding.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { subDays } from 'date-fns';
import { db } from '../src/prisma/db';
import { prisma, pool } from '../src/lib/prisma';
import { hashPassword } from '../src/lib/auth/password';

const uid = () => crypto.randomUUID();
const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = <T,>(arr: readonly T[]): T => arr[rand(0, arr.length - 1)]!;
const money = (n: number) => n.toFixed(2);
const chance = (p: number) => Math.random() < p;

const BR_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

/** Admin-managed categories (`product-categories`), in display order. */
const CATEGORIES = ['Óleo', 'Blend', 'Essência'] as const;

/**
 * Real animated-gif sources (Giphy), matching `mockProducts.ts`'s
 * `cardHoverGif` pattern — design D6 requires the catalog card's hover-swap
 * gif to be genuinely animated, not a static photo reused with a different label.
 */
const CATALOG_GIFS = [
  'https://media.giphy.com/media/xT0xezQGU5xCDJuCPe/giphy.gif',
  'https://media.giphy.com/media/3o7TKsQ8gE0bO2p7iM/giphy.gif',
  'https://media.giphy.com/media/l0HlQXlQ3nHyLMvte/giphy.gif',
  'https://media.giphy.com/media/3o6ZtpxSZbQRRnwCKQ/giphy.gif',
  'https://media.giphy.com/media/xUOxf6DFDvVjfIWvqA/giphy.gif',
  'https://media.giphy.com/media/l0HlNQ03J5JxX6lva/giphy.gif',
  'https://media.giphy.com/media/3ohhwLYVQNbeVowGuI/giphy.gif',
  'https://media.giphy.com/media/l0HlNaQ6gWfllcjDO/giphy.gif',
];

/**
 * Safety/storage copy shared across the catalogue (design D5) — real
 * brand-standard safety language is realistically near-identical across a
 * single product line.
 */
const SHARED_PRECAUTIONS =
  'Uso externo. Manter fora do alcance de crianças e animais domésticos. Evitar contato com os olhos e mucosas. Em caso de sensibilidade, suspenda o uso e procure orientação médica. Conservar em local fresco, seco e ao abrigo da luz solar direta.';

const CUSTOMER_NAMES = [
  'Ana Beatriz Souza', 'Carlos Henrique Lima', 'Mariana Oliveira Costa',
  'Rafael Almeida Santos', 'Juliana Ferreira Rocha', 'Bruno Carvalho Dias',
  'Larissa Martins Nunes', 'Felipe Ribeiro Gomes', 'Camila Barbosa Pinto',
  'Thiago Moreira Azevedo',
];

// Physical footprint (grams / mm) + fiscal classification (NCM, CFOP for a
// same-state resale, SEFAZ ICMS origem, commercial unit). Representative values
// so a seeded catalogue is complete and exercises the shipping/fiscal paths;
// `product-physical-and-fiscal-attributes`.
const PRODUCTS = [
  {
    name: 'Óleo Essencial de Lavanda', category: 'Óleo', tarotCard: 'A Estrela', fragrance: 'Lavanda', volume: '10ml', netWeight: '10g',
    weightGrams: 60, heightMm: 95, widthMm: 30, lengthMm: 30, ncm: '33030010', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Amêndoa Doce, Óleo Essencial de Lavanda, Óleo de Camomila.',
    compositionInci: 'Prunus Amygdalus Dulcis Oil, Lavandula Angustifolia Oil, Chamomilla Recutita Flower Oil',
    ritualGuidance: 'Uso externo. Aplique algumas gotas nos pulsos e na nuca antes de dormir, respirando fundo.',
    aromaNotesJson: [
      { name: 'Lavanda', description: 'fragrância suave e equilibrada, convite ao relaxamento.' },
      { name: 'Camomila', description: 'aroma doce e aconchegante, acalma a mente.' },
      { name: 'Amêndoa Doce', description: 'fundo suave que ancora as demais notas.' },
    ],
    ritualPrePhrase: 'Antes de dormir, aplique o óleo e respire profundamente três vezes, repetindo em silêncio:',
    ritualPhrase: '"Eu solto o dia e acolho o descanso."',
    ritualComplementaryText: 'A calma é uma escolha renovada a cada respiração. Reserve este momento só para você, sem pressa, sem cobrança — apenas presença.',
  },
  {
    name: 'Blend Proteção Áurica', category: 'Blend', tarotCard: 'O Sol', fragrance: 'Sândalo e Alecrim', volume: '30ml', netWeight: '28g',
    weightGrams: 120, heightMm: 110, widthMm: 40, lengthMm: 40, ncm: '33030010', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Jojoba, Óleo Essencial de Sândalo, Óleo Essencial de Alecrim, Óleo de Cedro.',
    compositionInci: 'Simmondsia Chinensis Seed Oil, Santalum Album Oil, Rosmarinus Officinalis Leaf Oil, Cedrus Atlantica Bark Oil',
    ritualGuidance: 'Uso externo. Aplique ao redor do corpo e nos punhos antes de sair de casa, visualizando uma barreira de luz.',
    aromaNotesJson: [
      { name: 'Sândalo', description: 'fundo amadeirado, quente e protetor.' },
      { name: 'Alecrim', description: 'nota herbácea vibrante, desperta a clareza.' },
      { name: 'Cedro', description: 'firmeza terrosa que estabiliza o campo energético.' },
    ],
    ritualPrePhrase: 'Ao aplicar o blend, imagine uma luz dourada envolvendo todo o seu corpo e declare:',
    ritualPhrase: '"Estou protegida em corpo, mente e espírito."',
    ritualComplementaryText: 'A proteção começa na intenção. Use este ritual sempre que precisar reforçar seus limites e caminhar com segurança pelo seu dia.',
  },
  {
    name: 'Essência Lua Cheia', category: 'Essência', tarotCard: 'A Lua', fragrance: 'Jasmim', volume: '15ml', netWeight: '14g',
    weightGrams: 75, heightMm: 100, widthMm: 35, lengthMm: 35, ncm: '33030010', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Semente de Uva, Óleo Essencial de Jasmim, Óleo de Flor de Laranjeira.',
    compositionInci: 'Vitis Vinifera Seed Oil, Jasminum Officinale Oil, Citrus Aurantium Amara Flower Oil',
    ritualGuidance: 'Uso externo. Aplique nos pulsos e no peito em noites de lua cheia ou sempre que desejar se reconectar com a intuição.',
    aromaNotesJson: [
      { name: 'Jasmim', description: 'floral intenso e envolvente, amplia a intuição.' },
      { name: 'Flor de Laranjeira', description: 'doçura luminosa que acalma a mente.' },
      { name: 'Semente de Uva', description: 'base leve que não sobrecarrega o aroma.' },
    ],
    ritualPrePhrase: 'Sob a luz da lua, aplique a essência e feche os olhos, sussurrando:',
    ritualPhrase: '"Eu confio nos ciclos da vida e na minha intuição."',
    ritualComplementaryText: 'A Lua nos lembra que tudo se transforma. Use este ritual para honrar seus próprios ciclos de descanso e renovação.',
  },
] as const;

/** Regular price per product, in the same order as `PRODUCTS`. */
const REGULAR_PRICES = [89.9, 129.9, 109.9] as const;

/**
 * Packaging catalogue (`packaging-catalog`): inner dimensions in mm, weights in
 * grams. Sized so the solver has a real choice — the small box fits one 10ml
 * or 15ml bottle, the medium fits a 30ml bottle or a few small ones, the large
 * covers mixed multi-item orders.
 */
const PACKAGING_OPTIONS = [
  { name: 'Caixa P', innerHeightMm: 110, innerWidthMm: 60, innerLengthMm: 60, maxWeightGrams: 500, emptyWeightGrams: 40 },
  { name: 'Caixa M', innerHeightMm: 130, innerWidthMm: 120, innerLengthMm: 120, maxWeightGrams: 2000, emptyWeightGrams: 90 },
  { name: 'Caixa G', innerHeightMm: 200, innerWidthMm: 200, innerLengthMm: 250, maxWeightGrams: 5000, emptyWeightGrams: 180 },
] as const;

async function main() {
  console.log('Seeding database…');

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE
    "PromotionRedemption", "OrderPromotion",
    "OrderStatusHistory", "OrderItem", "Order", "ProductMedia", "Batch",
    "Promotion", "PackagingOptionProduct", "PackagingOption",
    "Product", "Category", "ShippingRule", "Address",
    "Session", "User"
    RESTART IDENTITY CASCADE;`);

  // --- Users ---------------------------------------------------------------
  const customerHash = await hashPassword('Cliente123!');
  const customers = [];
  for (const [i, name] of CUSTOMER_NAMES.entries()) {
    customers.push(
      await db.orm.public.User.create({
        id: uid(),
        name,
        email: `cliente${i + 1}@exemplo.com`,
        passwordHash: customerHash,
        role: 'CUSTOMER',
        authProvider: 'local',
        phone: `1198${String(7000000 + i).padStart(7, '0')}`,
        cpf: String(10000000000 + i * 111_111_111),
        createdAt: subDays(new Date(), rand(1, 85)),
        updatedAt: new Date(),
      }),
    );
  }

  // --- Addresses ---------------------------------------------------------
  for (const c of customers) {
    await db.orm.public.Address.create({
      id: uid(),
      userId: c.id,
      cep: `${rand(10_000, 99_999)}-${String(rand(0, 999)).padStart(3, '0')}`,
      street: pick(['Rua das Flores', 'Av. das Nações', 'Rua do Sol', 'Travessa da Lua']),
      number: String(rand(1, 1999)),
      complement: chance(0.4) ? `Apto ${rand(11, 154)}` : null,
      district: pick(['Centro', 'Jardim América', 'Vila Nova', 'Boa Vista']),
      city: pick(['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Recife']),
      state: pick(BR_STATES),
      isMain: true,
    });
  }

  // --- Shipping rules (one per state) ----------------------------------
  for (const state of BR_STATES) {
    await db.orm.public.ShippingRule.create({
      id: uid(),
      state,
      price: money(rand(1500, 4900) / 100),
      isActive: true,
    });
  }

  // --- Categories --------------------------------------------------------
  const categoryIdByName = new Map<string, string>();
  for (const [sortOrder, name] of CATEGORIES.entries()) {
    const category = await db.orm.public.Category.create({
      id: uid(),
      name,
      isActive: true,
      sortOrder,
      updatedAt: new Date(),
    });
    categoryIdByName.set(name, category.id);
  }

  // --- Products + media + one ACTIVE batch each -------------------------
  const products = [];
  for (const [productIndex, p] of PRODUCTS.entries()) {
    const prod = await db.orm.public.Product.create({
      id: uid(),
      name: p.name,
      categoryId: categoryIdByName.get(p.category)!,
      tarotCard: p.tarotCard,
      description: `${p.name}: um ritual de cuidado guiado pela carta ${p.tarotCard}.`,
      subtitle: 'Linha Essência Cósmica',
      ingredients: p.ingredients,
      size: null,
      volume: p.volume,
      netWeight: p.netWeight,
      fragrance: p.fragrance,
      ritualGuidance: p.ritualGuidance,
      aromaNotesJson: [...p.aromaNotesJson],
      ritualPrePhrase: p.ritualPrePhrase,
      ritualPhrase: p.ritualPhrase,
      ritualComplementaryText: p.ritualComplementaryText,
      precautions: SHARED_PRECAUTIONS,
      compositionInci: p.compositionInci,
      weightGrams: p.weightGrams,
      heightMm: p.heightMm,
      widthMm: p.widthMm,
      lengthMm: p.lengthMm,
      ncm: p.ncm,
      cfop: p.cfop,
      originCode: p.originCode,
      unidadeComercial: p.unidadeComercial,
      price: '0',
      stock: 0,
      createdAt: subDays(new Date(), 30 - productIndex),
      updatedAt: new Date(),
    });
    products.push(prod);

    // Deterministic 8-row media set (design D6): 1 main photo + 1 main gif
    // (real animated content, not a static photo) + 6 gallery photos in order.
    const idPrefix = prod.id.slice(0, 8);
    await db.orm.public.ProductMedia.create({
      id: uid(),
      productId: prod.id,
      url: `https://picsum.photos/seed/${idPrefix}-catalog/900/900`,
      mediaType: 'CATALOG_PHOTO',
      displayOrder: 0,
    });
    await db.orm.public.ProductMedia.create({
      id: uid(),
      productId: prod.id,
      url: CATALOG_GIFS[productIndex % CATALOG_GIFS.length]!,
      mediaType: 'CATALOG_GIF',
      displayOrder: 0,
    });
    for (let m = 1; m <= 6; m++) {
      await db.orm.public.ProductMedia.create({
        id: uid(),
        productId: prod.id,
        url: `https://picsum.photos/seed/${idPrefix}-${m}/900/900`,
        mediaType: 'CAROUSEL_PHOTO',
        displayOrder: m,
      });
    }

    // Price + stock live on the batch (`admin-batches`).
    await db.orm.public.Batch.create({
      id: uid(),
      productId: prod.id,
      status: 'ACTIVE',
      totalQuantity: 50,
      availableQuantity: 50,
      regularPrice: money(REGULAR_PRICES[productIndex]!),
      preSalePrice: null,
      launchDate: subDays(new Date(), 7),
    });
  }

  // --- Packaging options -------------------------------------------------
  for (const [sortOrder, box] of PACKAGING_OPTIONS.entries()) {
    await db.orm.public.PackagingOption.create({
      id: uid(),
      ...box,
      isActive: true,
      isPlaceholder: false,
      sortOrder,
      updatedAt: new Date(),
    });
  }

  console.log('\nSeed complete:');
  console.log(`  categories: ${CATEGORIES.length}  (${CATEGORIES.join(', ')})`);
  console.log(`  products:   ${products.length}  (with media + 1 ACTIVE batch each)`);
  console.log(`  packaging:  ${PACKAGING_OPTIONS.length}  (${PACKAGING_OPTIONS.map((b) => b.name).join(', ')})`);
  console.log(`  users:      ${customers.length} customers`);
  console.log(`  shipping:   ${BR_STATES.length} states`);
  console.log('\n  customer login: cliente1@exemplo.com … / Cliente123!');
  console.log('  no admin account seeded — run `npm run admin:create` to create one.');
}

main()
  .catch((err) => {
    console.error('\nSeed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
    await db.close();
  });
