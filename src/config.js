import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(__dirname, '..');
export const dataDir = path.join(root, 'data');

export const TOKEN = process.env.DISCORD_TOKEN;
export const CLIENT_ID = process.env.CLIENT_ID;
export const GUILD_ID = process.env.GUILD_ID || '1579028723783434241';

export const COLORS = { brand: 0x6c5ce7, accent: 0x00d1b2, mute: 0x4f566b };

// ============================================================
//  Áreas do catálogo — 16 áreas reais da ENAP, SEM "Outros".
//  Cada curso cai na sua. Casam com os fóruns criados no setup.
// ============================================================
export const AREAS = [
  { key: 'gestao', label: 'Gestão & Governança', slug: 'gestao-e-governanca', emoji: '🏛️' },
  { key: 'financas', label: 'Orçamento & Finanças', slug: 'orcamento-e-financas', emoji: '💰' },
  { key: 'compras', label: 'Compras & Logística', slug: 'compras-e-logistica', emoji: '🛒' },
  { key: 'dados', label: 'Dados & IA', slug: 'dados-e-ia', emoji: '💻' },
  { key: 'digital', label: 'Transformação Digital', slug: 'transformacao-digital', emoji: '🌐' },
  { key: 'informacao', label: 'Gestão da Informação', slug: 'gestao-da-informacao', emoji: '🗄️' },
  { key: 'planejamento', label: 'Planejamento & Estratégia', slug: 'planejamento-e-estrategia', emoji: '🧭' },
  { key: 'inovacao', label: 'Inovação', slug: 'inovacao', emoji: '💡' },
  { key: 'pessoas', label: 'Pessoas & Liderança', slug: 'pessoas-e-lideranca', emoji: '👥' },
  { key: 'direito', label: 'Direito, Ética & Controle', slug: 'direito-etica-e-controle', emoji: '⚖️' },
  { key: 'sustentabilidade', label: 'Sustentabilidade & Infraestrutura', slug: 'sustentabilidade-e-infraestrutura', emoji: '🌱' },
  { key: 'seguranca', label: 'Segurança & Defesa', slug: 'seguranca-e-defesa', emoji: '🛡️' },
  { key: 'saude', label: 'Saúde & Assistência Social', slug: 'saude-e-assistencia-social', emoji: '❤️' },
  { key: 'educacao', label: 'Educação', slug: 'educacao', emoji: '📚' },
  { key: 'direitos', label: 'Direitos Humanos & Cidadania', slug: 'direitos-humanos-e-cidadania', emoji: '🤝' },
  { key: 'comunicacao', label: 'Comunicação', slug: 'comunicacao', emoji: '📣' },

  // Cursos livres / profissionalizantes (GINEAD) — grupo próprio no servidor.
  { key: 'administracao', label: 'Administração & Negócios', slug: 'administracao-e-negocios', emoji: '💼', group: 'livres' },
  { key: 'informatica', label: 'Informática & Programação', slug: 'informatica-e-programacao', emoji: '💻', group: 'livres' },
  { key: 'idiomas', label: 'Idiomas', slug: 'idiomas', emoji: '🗣️', group: 'livres' },
  { key: 'design', label: 'Design & Criatividade', slug: 'design-e-criatividade', emoji: '🎨', group: 'livres' },
  { key: 'gastronomia', label: 'Gastronomia', slug: 'gastronomia', emoji: '🍳', group: 'livres' },
  { key: 'eletrica', label: 'Elétrica & Mecânica', slug: 'eletrica-e-mecanica', emoji: '🔧', group: 'livres' },
  { key: 'construcao', label: 'Construção Civil', slug: 'construcao-civil', emoji: '🏗️', group: 'livres' },
  { key: 'seguranca-trabalho', label: 'Segurança do Trabalho', slug: 'seguranca-do-trabalho', emoji: '🦺', group: 'livres' },
  { key: 'turismo', label: 'Turismo & Hotelaria', slug: 'turismo-e-hotelaria', emoji: '🛎️', group: 'livres' },
  { key: 'profissoes', label: 'Profissões & Serviços', slug: 'profissoes-e-servicos', emoji: '🧰', group: 'livres' },
];

const AREA_BY_KEY = new Map(AREAS.map((a) => [a.key, a]));
export function areaByKey(key) {
  return AREA_BY_KEY.get(key) || AREA_BY_KEY.get('gestao');
}

// Temática da ENAP (texto exato) -> área. Cobre TODAS as temáticas da conta.
const THEMATICA = {
  'Gestão Pública': 'gestao',
  'Gestão de Políticas Públicas': 'gestao',
  'Governança': 'gestao',
  'Políticas Públicas': 'gestao',
  'Orçamento e Finanças': 'financas',
  'Política Fiscal e Tributária': 'financas',
  'Aposentadoria e Previdência': 'financas',
  'Logística e Compras Públicas': 'compras',
  'Transferências Voluntárias': 'compras',
  'Análise e Ciência de Dados': 'dados',
  'Inteligência Artificial': 'dados',
  'Transformação e Governo Digital': 'digital',
  'Governo e Transformação Digital': 'digital',
  'Gestão da Informação e do Conhecimento': 'informacao',
  'Estratégia e Planejamento': 'planejamento',
  'Gestão Federativa': 'planejamento',
  'Políticas de Desenvolvimento': 'planejamento',
  'Gestão da Qualidade de Serviços Públicos': 'planejamento',
  'Excelência na Entrega de Serviços': 'planejamento',
  'Inovação': 'inovacao',
  'Gestão de Pessoas': 'pessoas',
  'Liderança': 'pessoas',
  'Desenvolvimento Pessoal': 'pessoas',
  'Direito e Legislação': 'direito',
  'Ética e Integridade': 'direito',
  'Transparência e Controle': 'direito',
  'Transparência, Controle e Participação': 'direito',
  'Políticas de Regulação': 'direito',
  'Políticas de Sustentabilidade e Clima': 'sustentabilidade',
  'Políticas de Infraestrutura': 'sustentabilidade',
  'Políticas de Transportes e Mobilidade Urbana': 'sustentabilidade',
  'Infraestrutura': 'sustentabilidade',
  'Políticas de Segurança e Defesa': 'seguranca',
  'Políticas de Saúde': 'saude',
  'Políticas de Assistência Social': 'saude',
  'Políticas Sociais': 'saude',
  'Educação e Docência': 'educacao',
  'Políticas de Educação': 'educacao',
  'Direitos Humanos': 'direitos',
  'Direitos Humanos e Cidadania': 'direitos',
  'Diversidade, Inclusão e Equidade': 'direitos',
  'Participação e Cidadania': 'direitos',
  'Comunicação Institucional': 'comunicacao',
  'Comunicação': 'comunicacao',
};

// Reserva por palavra-chave (para temáticas novas que apareçam depois).
const RULES = [
  [/compras|log[íi]stica|licita|contrata|transfer[êe]ncias/i, 'compras'],
  [/finan[çc]|or[çc]ament|fiscal|tribut|previd[êe]ncia|aposentadoria|contab|econ[ôo]m/i, 'financas'],
  [/dados|intelig[êe]ncia artificial|\bia\b|anal[íi]tica/i, 'dados'],
  [/digital|tecnolog|sistemas|software|computa/i, 'digital'],
  [/informa[çc][ãa]o|conhecimento|document|arquivo/i, 'informacao'],
  [/seguran[çc]a|defesa|militar/i, 'seguranca'],
  [/sustentab|clima|ambient|infraestrutura|transport|mobilidade|[áa]gua|energia/i, 'sustentabilidade'],
  [/sa[úu]de|assist[êe]ncia social|social/i, 'saude'],
  [/educa|doc[êe]ncia|escola/i, 'educacao'],
  [/direitos|diversidade|inclus|equidade|cidadania|g[êe]nero|ra[çc]a|lgbt|ind[íi]gena/i, 'direitos'],
  [/direito|legisla|jurídi|ética|integridade|transpar|controle|regula|ouvidoria|corregedoria/i, 'direito'],
  [/inov|empreend|startup/i, 'inovacao'],
  [/pessoas|lideran|gest[ãa]o de pessoas|recursos humanos|carreira/i, 'pessoas'],
  [/planejamento|estrat[ée]gia|federativ|desenvolvimento|projetos|qualidade/i, 'planejamento'],
  [/comunica|imprensa|jornal|marketing/i, 'comunicacao'],
  [/gest[ãa]o|governan[çc]a|pol[íi]ticas p[úu]blicas|adminis/i, 'gestao'],
];

export function areaFor(tematica = '', title = '') {
  if (tematica && THEMATICA[tematica]) return THEMATICA[tematica];
  const hay = `${tematica} ${title}`;
  for (const [re, key] of RULES) if (re.test(hay)) return key;
  return 'gestao'; // nunca "outros"
}

// ============================================================
//  GINEAD — categorias do site -> áreas do servidor.
//  Não força curso em área errada: cada categoria tem a sua.
//  "outras-areas" é resolvida curso a curso (nunca vira "Outros").
// ============================================================
const GINEAD_CATEGORY_AREA = {
  'administracao': 'administracao',
  'comunicacao-e-marketing': 'comunicacao',
  'construcao-civil': 'construcao',
  'contabilidade-e-economia': 'financas',
  'design': 'design',
  'direito': 'direito',
  'educacao': 'educacao',
  'eletricidade-e-eletronica': 'eletrica',
  'gastronomia': 'gastronomia',
  'idiomas': 'idiomas',
  'inclusao-social': 'direitos',
  'informatica': 'informatica',
  'mecanica-e-industria': 'eletrica',
  'meio-ambiente': 'sustentabilidade',
  'profissoes': 'profissoes',
  'recursos-humanos': 'pessoas',
  'saude-e-bem-estar': 'saude',
  'seguranca-no-trabalho': 'seguranca-trabalho',
  'turismo-e-hotelaria': 'turismo',
};

const GINEAD_OTHERS = {
  'curso-basico-de-desenho-e-pintura-gratis': 'design',
  'curso-cftv': 'eletrica',
  'curso-online-gratis-adestramento-de-caes': 'profissoes',
};

export function areaForGinead(slug = '', category = '') {
  if (category === 'outras-areas') return GINEAD_OTHERS[slug] || 'profissoes';
  return GINEAD_CATEGORY_AREA[category] || 'profissoes';
}

export function loadServerState() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'server-state.json'), 'utf8'));
  } catch {
    return {};
  }
}

// área.key -> id do fórum (gravado pelo setup).
export function resolveForumIds() {
  return loadServerState().forums || {};
}
