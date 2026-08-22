export type ProductStatus = 'AVAILABLE' | 'PRE_ORDER' | 'OUT_OF_STOCK';

export interface Pricing {
  basePrice: number;
  isDiscounted: boolean;
  discountType?: 'PRE_ORDER_DISCOUNT' | 'SALE_DISCOUNT';
  discountPercentage?: number;
  finalPrice: number;
}

export interface ProductMedia {
  cardImage: string;
  cardHoverGif: string;
  galleryImages: string[];
}

export interface ProductAttributes {
  aromas: string[];
}

export interface SensoryExperience {
  [key: string]: string;
}

export interface RitualInfo {
  prePhrase: string;
  phrase: string;
  complementaryText: string;
}

export interface ProductInformation {
  description: string;
  usage: string;
  sensoryExperience: SensoryExperience;
  compositionINCI: string;
  compositionPT: string;
  ritual: RitualInfo;
  volume: string;
  precautions: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  status: ProductStatus;
  stock: number;
  pricing: Pricing;
  media: ProductMedia;
  attributes: ProductAttributes;
  information: ProductInformation;
}

export const mockProducts: Product[] = [
  {
    id: "prod_001_desejo",
    name: "Desejo",
    category: "Blend de Óleos Essenciais",
    status: "PRE_ORDER",
    stock: 15,
    pricing: {
      basePrice: 120.00,
      isDiscounted: true,
      discountType: "PRE_ORDER_DISCOUNT",
      discountPercentage: 15,
      finalPrice: 102.00
    },
    media: {
      cardImage: "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=600&q=80",
      cardHoverGif: "https://media.giphy.com/media/xT0xezQGU5xCDJuCPe/giphy.gif",
      galleryImages: [
        "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1615397323605-2b4742e5bc01?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1611078512166-419b4b0e5040?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1595981267035-7b04d9b62fb9?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=800&q=80"
      ]
    },
    attributes: {
      aromas: ["Baunilha", "Rosa", "Lavanda", "Sândalo"]
    },
    information: {
      description: "Desejo é um blend de óleos essenciais criado para transformar alguns minutos do seu dia em um ritual de atração, amor e autocuidado. Seu aroma combina notas florais, amadeiradas e adocicadas para proporcionar uma experiência sensorial que fortalece seu magnetismo pessoal.",
      usage: "Uso externo. Aplique pequenas quantidades sobre o pescoço, pulsos e braços e esfregue para espalhar o aroma.",
      sensoryExperience: {
        "Baunilha": "aroma doce e aconchegante.",
        "Rosa": "notas florais delicadas e envolventes.",
        "Lavanda": "fragrância suave e equilibrada.",
        "Sândalo": "fundo amadeirado, quente e sofisticado."
      },
      compositionINCI: "Prunus Amygdalus Dulcis Oil, Lavandula Angustifolia Oil, Amyris Balsamifera Bark Oil, Vanilla Planifolia Fruit Oil, Rosa Damascena Flower Oil",
      compositionPT: "Óleo de Amêndoa Doce, Óleo de Lavanda, Óleo da Casca de Amyris (Sândalo Amyris), Óleo do Fruto de Baunilha, Óleo da Flor de Rosa Damascena",
      ritual: {
        prePhrase: "Ao passar o óleo, respire profundamente, mentalize os momentos em que você se sentiu mais amada e diga em voz alta a seguinte frase:",
        phrase: '"O amor encontra em mim um espaço para florescer."',
        complementaryText: "A intenção é o primeiro passo de toda transformação. Ao reservar alguns minutos para si todos os dias, você cria um espaço de presença, clareza e conexão consigo mesmo.\n\nDesejo foi desenvolvido para acompanhar esse momento, tornando o ritual uma prática simples, sensorial e significativa."
      },
      volume: "10ml",
      precautions: "Uso externo. Manter fora do alcance de crianças e animais domésticos. Evitar contato com os olhos e mucosas. Em caso de sensibilidade, suspenda o uso e procure orientação médica. Conservar em local fresco, seco e ao abrigo da luz solar direta."
    }
  },
  {
    id: "prod_002_calma",
    name: "Calma",
    category: "Blend de Óleos Essenciais",
    status: "AVAILABLE",
    stock: 0,
    pricing: {
      basePrice: 90.00,
      isDiscounted: false,
      finalPrice: 90.00
    },
    media: {
      cardImage: "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=600&q=80",
      cardHoverGif: "https://media.giphy.com/media/3o7TKsQ8gE0bO2p7iM/giphy.gif",
      galleryImages: [
        "https://images.unsplash.com/photo-1615397323605-2b4742e5bc01?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1611078512166-419b4b0e5040?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1595981267035-7b04d9b62fb9?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80"
      ]
    },
    attributes: {
      aromas: ["Camomila", "Lavanda", "Laranja Doce"]
    },
    information: {
      description: "Calma é um blend criado para descompressão...",
      usage: "Aplique antes de dormir.",
      sensoryExperience: {
        "Camomila": "relaxante profundo.",
        "Lavanda": "paz interior."
      },
      compositionINCI: "Camomila Oil...",
      compositionPT: "Óleo de Camomila...",
      ritual: {
        prePhrase: "Sente-se em um lugar tranquilo, feche os olhos e prepare-se:",
        phrase: '"Eu libero a tensão e abraço a paz interior."',
        complementaryText: "A calma é uma escolha que fazemos a cada respiração. Permita-se soltar as amarras do dia a dia."
      },
      volume: "10ml",
      precautions: "Uso externo. Manter fora do alcance de crianças e animais domésticos. Evitar contato com os olhos e mucosas."
    }
  }
];
