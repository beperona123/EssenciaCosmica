/**
 * Dev database seed.
 *
 *   npm run seed            # seeds the database in .env  (dev: "mydb")
 *
 * Wipes every application table and repopulates all entities with realistic
 * pt-BR sample data so the admin panel (dashboard, orders, batches, promotions,
 * customers, shipping) shows meaningful content without manual data entry.
 *
 * Re-runnable: it TRUNCATEs first, so running it again gives a fresh dataset.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { addDays, subDays } from 'date-fns';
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

const BATCH_STATUSES = ['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT'] as const;
const ORDER_FLOW = ['AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED'] as const;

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
  {
    name: 'Hidratante Corporal Cristais', category: 'Hidratante', tarotCard: 'A Imperatriz', fragrance: 'Baunilha', volume: '200ml', netWeight: '220g',
    weightGrams: 260, heightMm: 160, widthMm: 60, lengthMm: 60, ncm: '33049900', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Água, Manteiga de Karité, Óleo de Baunilha, Extrato de Quartzo Rosa.',
    compositionInci: 'Aqua, Butyrospermum Parkii Butter, Vanilla Planifolia Fruit Oil, Rosa Damascena Flower Extract',
    ritualGuidance: 'Aplique generosamente sobre a pele limpa, massageando em movimentos circulares até completa absorção.',
    aromaNotesJson: [
      { name: 'Baunilha', description: 'aroma doce e aconchegante, nutre a pele e os sentidos.' },
      { name: 'Karité', description: 'nota amanteigada que reforça a sensação de cuidado.' },
      { name: 'Quartzo Rosa', description: 'sutileza floral associada ao amor-próprio.' },
    ],
    ritualPrePhrase: 'Enquanto massageia o hidratante pela pele, dedique este momento a você e repita:',
    ritualPhrase: '"Eu mereço cuidado, beleza e abundância."',
    ritualComplementaryText: 'A Imperatriz nos ensina o valor do autocuidado como forma de nutrição. Deixe este ritual ser um lembrete diário do seu próprio valor.',
  },
  {
    name: 'Sérum Facial Renovação', category: 'Sérum', tarotCard: 'A Roda da Fortuna', fragrance: 'Rosa Mosqueta', volume: '30ml', netWeight: '30g',
    weightGrams: 120, heightMm: 110, widthMm: 40, lengthMm: 40, ncm: '33049900', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Rosa Mosqueta, Óleo de Jojoba, Vitamina E.',
    compositionInci: 'Rosa Canina Fruit Oil, Simmondsia Chinensis Seed Oil, Tocopherol',
    ritualGuidance: 'Aplique 2 a 3 gotas no rosto limpo, à noite, massageando suavemente de dentro para fora.',
    aromaNotesJson: [
      { name: 'Rosa Mosqueta', description: 'aroma sutilmente frutado, associado à renovação da pele.' },
      { name: 'Jojoba', description: 'nota leve e equilibrada, quase imperceptível.' },
    ],
    ritualPrePhrase: 'Ao aplicar o sérum, observe seu reflexo e agradeça por cada ciclo já vivido, dizendo:',
    ritualPhrase: '"Eu me renovo a cada volta da roda da vida."',
    ritualComplementaryText: 'A Roda da Fortuna nos lembra que tudo é movimento. Que este ritual seja um convite diário à sua própria renovação.',
  },
  {
    name: 'Kit Ritual de Ano Novo', category: 'Kit', tarotCard: 'O Mundo', fragrance: 'Mix cítrico', volume: 'Kit com 3 itens de 30ml cada', netWeight: 'Kit com 3 itens de 28g cada (84g no total)',
    weightGrams: 450, heightMm: 200, widthMm: 150, lengthMm: 80, ncm: '33073000', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Laranja Doce, Óleo de Limão Siciliano, Óleo de Gengibre, Óleo de Amêndoa Doce.',
    compositionInci: 'Citrus Sinensis Peel Oil, Citrus Limon Peel Oil, Zingiber Officinale Root Oil, Prunus Amygdalus Dulcis Oil',
    ritualGuidance: 'Uso externo. Use os três óleos do kit em sequência — corpo, ambiente e velas — na noite de virada do ano.',
    aromaNotesJson: [
      { name: 'Laranja Doce', description: 'nota cítrica vibrante, símbolo de renovação.' },
      { name: 'Limão Siciliano', description: 'frescor que limpa e revigora o ambiente.' },
      { name: 'Gengibre', description: 'toque quente e picante, energia para recomeçar.' },
    ],
    ritualPrePhrase: 'Na virada do ano, acenda as velas do kit, aplique os óleos e declare em voz alta:',
    ritualPhrase: '"Eu encerro este ciclo com gratidão e abro espaço para o novo."',
    ritualComplementaryText: 'O Mundo representa a totalidade de um ciclo completo. Use este kit para celebrar o que passou e preparar o terreno para o que está por vir.',
  },
  {
    name: 'Óleo de Sândalo Sagrado', category: 'Óleo', tarotCard: 'O Sumo Sacerdote', fragrance: 'Sândalo', volume: '10ml', netWeight: '10g',
    weightGrams: 60, heightMm: 95, widthMm: 30, lengthMm: 30, ncm: '33030010', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Amêndoa Doce, Óleo Essencial de Sândalo, Óleo de Mirra.',
    compositionInci: 'Prunus Amygdalus Dulcis Oil, Santalum Album Oil, Commiphora Myrrha Oil',
    ritualGuidance: 'Uso externo. Aplique no terceiro-olho e nos pulsos antes de meditar ou estudar, respirando fundo três vezes.',
    aromaNotesJson: [
      { name: 'Sândalo', description: 'fundo amadeirado, quente e envolvente, favorece o foco.' },
      { name: 'Mirra', description: 'nota resinosa e sagrada, aprofunda a introspecção.' },
      { name: 'Amêndoa Doce', description: 'base suave que sustenta o aroma sem competir.' },
    ],
    ritualPrePhrase: 'Ao aplicar o óleo, sente-se em silêncio, feche os olhos e repita mentalmente:',
    ritualPhrase: '"Eu acesso minha sabedoria interior com clareza e calma."',
    ritualComplementaryText: 'O Sumo Sacerdote representa a tradição e o conhecimento interior. Use este ritual como uma ponte entre o estudo racional e a intuição.',
  },
  {
    name: 'Blend Foco e Clareza', category: 'Blend', tarotCard: 'O Mago', fragrance: 'Hortelã e Limão', volume: '30ml', netWeight: '28g',
    weightGrams: 120, heightMm: 110, widthMm: 40, lengthMm: 40, ncm: '33030010', cfop: '5102', originCode: 0, unidadeComercial: 'UN',
    ingredients: 'Óleo de Jojoba, Óleo Essencial de Hortelã-pimenta, Óleo Essencial de Limão, Óleo de Alecrim.',
    compositionInci: 'Simmondsia Chinensis Seed Oil, Mentha Piperita Oil, Citrus Limon Peel Oil, Rosmarinus Officinalis Leaf Oil',
    ritualGuidance: 'Uso externo. Aplique nas têmporas e nos punhos antes de iniciar uma tarefa que exija concentração.',
    aromaNotesJson: [
      { name: 'Hortelã-pimenta', description: 'frescor estimulante, desperta a mente.' },
      { name: 'Limão', description: 'nota cítrica vibrante, energiza e clareia.' },
      { name: 'Alecrim', description: 'toque herbáceo que sustenta o foco por mais tempo.' },
    ],
    ritualPrePhrase: 'Antes de começar seu trabalho, aplique o blend e respire fundo, afirmando:',
    ritualPhrase: '"Minha mente está clara e minha vontade é meu instrumento."',
    ritualComplementaryText: 'O Mago nos lembra que temos todas as ferramentas necessárias dentro de nós. Use este ritual para transformar intenção em ação.',
  },
];

async function main() {
  console.log('Seeding database…');

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE
    "PromotionRedemption", "OrderPromotion",
    "OrderStatusHistory", "OrderItem", "Order", "ProductMedia", "Batch",
    "Promotion", "Product", "ShippingRule", "Address",
    "Session", "User"
    RESTART IDENTITY CASCADE;`);

  // --- Users ---------------------------------------------------------------
  const adminPassword = 'Admin123!';
  const admin = await db.orm.public.User.create({
    id: uid(),
    name: 'Administrador',
    email: 'admin@essenciacosmica.com.br',
    passwordHash: await hashPassword(adminPassword),
    role: 'ADMIN',
    authProvider: 'local',
    phone: '11999990000',
    cpf: '00000000000',
    createdAt: subDays(new Date(), 130),
    updatedAt: new Date(),
  });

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

  // Coupons are now `Promotion` rows with a `code` (see the promotions block
  // below); the legacy `DiscountCode` model was removed by
  // `promotions-engine-and-admin`.

  // --- Products + media --------------------------------------------------
  const products = [];
  for (const [productIndex, p] of PRODUCTS.entries()) {
    const prod = await db.orm.public.Product.create({
      id: uid(),
      name: p.name,
      category: p.category,
      tarotCard: p.tarotCard,
      description: `${p.name}: um ritual de cuidado guiado pela carta ${p.tarotCard}.`,
      subtitle: chance(0.6) ? 'Linha Essência Cósmica' : null,
      ingredients: p.ingredients,
      size: null,
      volume: p.volume,
      netWeight: p.netWeight,
      fragrance: p.fragrance,
      ritualGuidance: p.ritualGuidance,
      aromaNotesJson: p.aromaNotesJson,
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
      createdAt: subDays(new Date(), rand(30, 115)),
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
  }

  // --- Batches (price + stock live here) -------------------------------
  // At most one ACTIVE-or-PRE_SALE batch per product (DB-enforced, see
  // presale-batch-pricing-and-display design D2) — once a product has one,
  // every further batch for it is forced to DRAFT/SOLD_OUT.
  const batches = [];
  for (const prod of products) {
    let hasSellable = false;
    for (let b = 0; b < rand(1, 3); b++) {
      const status = hasSellable
        ? pick(['DRAFT', 'SOLD_OUT'] as const)
        : pick(BATCH_STATUSES);
      if (status === 'ACTIVE' || status === 'PRE_SALE') hasSellable = true;
      const total = rand(20, 200);
      const available =
        status === 'SOLD_OUT'
          ? 0
          : status === 'ACTIVE' && chance(0.4)
            ? rand(0, 5) // deliberate low-stock rows for the dashboard
            : rand(6, total);
      const regular = rand(4900, 18_900) / 100;
      batches.push(
        await db.orm.public.Batch.create({
          id: uid(),
          productId: prod.id,
          status,
          totalQuantity: total,
          availableQuantity: available,
          regularPrice: money(regular),
          preSalePrice: chance(0.5) ? money(regular * 0.85) : null,
          launchDate: chance(0.6) ? subDays(new Date(), rand(-14, 45)) : null,
        }),
      );
    }
  }

  // --- Promotions (some expiring within 7 days) -----------------------
  // Coupons are just `Promotion` rows with a `code`; a couple carry per-user /
  // global usage limits, a non-stackable flag, and a product-quantity threshold.
  const promoDefs = [
    { name: 'Boas-vindas 10%', code: 'BEMVINDO10', isAutomatic: false, discountType: 'PERCENTAGE', value: '10', targetType: 'CART_TOTAL', isActive: true, expiresInDays: 30, usageLimit: null, usageLimitPerUser: 1, stackable: true, minimumQuantity: null },
    { name: 'Frete fixo fim de semana', code: null, isAutomatic: true, discountType: 'FIXED', value: '25.00', targetType: 'CART_TOTAL', isActive: true, expiresInDays: 3, usageLimit: null, usageLimitPerUser: null, stackable: true, minimumQuantity: null },
    { name: 'Lançamento -15%', code: 'LANCA15', isAutomatic: false, discountType: 'PERCENTAGE', value: '15', targetType: 'SPECIFIC_PRODUCT', isActive: true, expiresInDays: 5, usageLimit: null, usageLimitPerUser: null, stackable: true, minimumQuantity: null },
    { name: 'Black Friday 30%', code: 'BLACK30', isAutomatic: false, discountType: 'PERCENTAGE', value: '30', targetType: 'CART_TOTAL', isActive: false, expiresInDays: 90, usageLimit: null, usageLimitPerUser: null, stackable: false, minimumQuantity: null },
    { name: 'Clube Cósmico 5%', code: null, isAutomatic: true, discountType: 'PERCENTAGE', value: '5', targetType: 'CART_TOTAL', isActive: true, expiresInDays: null, usageLimit: null, usageLimitPerUser: null, stackable: true, minimumQuantity: null },
    { name: 'Cupom Exclusivo R$40', code: 'SO40', isAutomatic: false, discountType: 'FIXED', value: '40.00', targetType: 'CART_TOTAL', isActive: true, expiresInDays: 20, usageLimit: 200, usageLimitPerUser: 1, stackable: false, minimumQuantity: null },
    { name: 'Leve 3 do produto -20%', code: 'TRIO20', isAutomatic: false, discountType: 'PERCENTAGE', value: '20', targetType: 'SPECIFIC_PRODUCT', isActive: true, expiresInDays: 15, usageLimit: null, usageLimitPerUser: 2, stackable: true, minimumQuantity: 3 },
  ] as const;

  const promotions: Array<{
    id: string;
    name: string;
    code: string | null;
    discountType: (typeof promoDefs)[number]['discountType'];
    value: string;
    targetType: (typeof promoDefs)[number]['targetType'];
    limited: boolean;
  }> = [];

  for (const d of promoDefs) {
    const id = uid();
    await db.orm.public.Promotion.create({
      id,
      name: d.name,
      code: d.code,
      isAutomatic: d.isAutomatic,
      discountType: d.discountType,
      value: d.value,
      targetType: d.targetType,
      targetProductId: d.targetType === 'SPECIFIC_PRODUCT' ? pick(products).id : null,
      minimumSubtotal: d.discountType === 'FIXED' ? '150.00' : null,
      minimumQuantity: d.minimumQuantity,
      usageLimit: d.usageLimit,
      usageLimitPerUser: d.usageLimitPerUser,
      stackable: d.stackable,
      isActive: d.isActive,
      expirationDate: d.expiresInDays == null ? null : addDays(new Date(), d.expiresInDays),
      createdAt: subDays(new Date(), rand(10, 60)),
      updatedAt: new Date(),
    });
    promotions.push({
      id,
      name: d.name,
      code: d.code,
      discountType: d.discountType,
      value: d.value,
      targetType: d.targetType,
      limited: d.usageLimit != null || d.usageLimitPerUser != null,
    });
  }

  // --- Orders + items + status history --------------------------------
  const sellable = batches.filter((b) => b.status !== 'DRAFT');
  const pool_ = sellable.length ? sellable : batches;
  const ORDER_COUNT = 48;
  const statusCounts: Record<string, number> = {};

  for (let i = 0; i < ORDER_COUNT; i++) {
    const createdAt = subDays(new Date(), rand(0, 60));
    const ageDays = (Date.now() - createdAt.getTime()) / 86_400_000;
    // Older orders have moved further down the fulfilment flow.
    const maxStage = ageDays > 40 ? 4 : ageDays > 20 ? 3 : ageDays > 7 ? 2 : 1;
    const status = ORDER_FLOW[rand(0, maxStage)]!;
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;

    const buyer = pick(customers);
    const itemCount = rand(1, 4);
    let subtotal = 0;
    const items: { productId: string; batchId: string; quantity: number; price: string }[] = [];
    for (let k = 0; k < itemCount; k++) {
      const batch = pick(pool_);
      const qty = rand(1, 3);
      const unit = Number(batch.preSalePrice ?? batch.regularPrice);
      subtotal += unit * qty;
      items.push({ productId: batch.productId, batchId: batch.id, quantity: qty, price: money(unit) });
    }
    const shipping = rand(1500, 3500) / 100;
    const discount = chance(0.3) ? Math.round(subtotal * 10) / 100 : 0;
    const total = subtotal + shipping - discount;

    const order = await db.orm.public.Order.create({
      id: uid(),
      userId: buyer.id,
      status,
      subtotal: money(subtotal),
      shipping: money(shipping),
      discount: money(discount),
      total: money(total),
      createdAt,
      updatedAt: createdAt,
    });

    for (const it of items) {
      await db.orm.public.OrderItem.create({ id: uid(), orderId: order.id, ...it });
    }

    const stageIdx = ORDER_FLOW.indexOf(status);
    for (let s = 0; s <= stageIdx; s++) {
      await db.orm.public.OrderStatusHistory.create({
        id: uid(),
        orderId: order.id,
        status: ORDER_FLOW[s]!,
        createdAt: addDays(createdAt, s),
      });
    }

    // Attribute every non-zero discount to real promotions: 1–2 immutable
    // `OrderPromotion` snapshots whose amounts sum exactly to `Order.discount`,
    // plus a `PromotionRedemption` for any promotion that carries a usage limit.
    if (discount > 0) {
      const applied = chance(0.4) && promotions.length > 1
        ? [pick(promotions), pick(promotions)].filter((p, i, a) => a.indexOf(p) === i)
        : [pick(promotions)];
      const amounts = applied.length === 2
        ? [Math.round(discount * 60) / 100, money(discount - Math.round(discount * 60) / 100)].map(Number)
        : [discount];
      for (let p = 0; p < applied.length; p++) {
        const promo = applied[p]!;
        await db.orm.public.OrderPromotion.create({
          id: uid(),
          orderId: order.id,
          promotionId: promo.id,
          code: promo.code,
          name: promo.name,
          discountType: promo.discountType,
          value: promo.value,
          targetType: promo.targetType,
          appliedAmount: money(amounts[p]!),
          createdAt,
        });
        if (promo.limited) {
          await db.orm.public.PromotionRedemption.create({
            id: uid(),
            promotionId: promo.id,
            userId: buyer.id,
            orderId: order.id,
            createdAt,
          });
        }
      }
    }
  }

  console.log('\nSeed complete:');
  console.log(`  users:      1 admin + ${customers.length} customers`);
  console.log(`  products:   ${products.length}  (with media)`);
  console.log(`  batches:    ${batches.length}  (statuses: ${BATCH_STATUSES.join('/')})`);
  console.log(`  promotions: ${promoDefs.length}  (2 expiring within 7 days)`);
  console.log(`  orders:     ${ORDER_COUNT}  ${JSON.stringify(statusCounts)}`);
  console.log(`  shipping:   ${BR_STATES.length} states`);
  console.log(`\n  admin login: ${admin.email} / ${adminPassword}`);
  console.log('  customer login: cliente1@exemplo.com … / Cliente123!');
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
