// Modelo do time, importação (texto / Pokepaste / VRpaste) e cálculo de status
// para as team sheets (OTS / CTS).

export const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export const STAT_LABELS: Record<StatKey, string> = {
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};

export interface TeamMember {
  species: string;
  item: string;
  ability: string;
  nature: string;
  level: number;
  /** null = o paste não informou EVs (sem eles não dá para gerar a CTS). */
  evs: Partial<Stats> | null;
  ivs: Partial<Stats>;
  moves: string[];
}

export interface DexEntry {
  n: string; // nome
  s: number[]; // base stats na ordem de STAT_KEYS
  a: string[]; // habilidades
  b?: string; // espécie base (formas alternativas)
  f?: string; // nome da forma
  o?: string; // forma usada fora de batalha (Mega/Primal/Zen -> forma base)
}
export type Dex = Record<string, DexEntry>;

export const toID = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const emptyMember = (): TeamMember => ({
  species: '',
  item: '',
  ability: '',
  nature: '',
  level: 50,
  evs: null,
  ivs: {},
  moves: ['', '', '', ''],
});

// ---------------------------------------------------------------------------
// Naturezas
// ---------------------------------------------------------------------------

const NATURES: Record<string, [StatKey, StatKey] | null> = {
  adamant: ['atk', 'spa'], bashful: null, bold: ['def', 'atk'], brave: ['atk', 'spe'],
  calm: ['spd', 'atk'], careful: ['spd', 'spa'], docile: null, gentle: ['spd', 'def'],
  hardy: null, hasty: ['spe', 'def'], impish: ['def', 'spa'], jolly: ['spe', 'spa'],
  lax: ['def', 'spd'], lonely: ['atk', 'def'], mild: ['spa', 'def'], modest: ['spa', 'atk'],
  naive: ['spe', 'spd'], naughty: ['atk', 'spd'], quiet: ['spa', 'spe'], quirky: null,
  rash: ['spa', 'spd'], relaxed: ['def', 'spe'], sassy: ['spd', 'spe'], serious: null,
  timid: ['spe', 'atk'],
};

export const isValidNature = (n: string) => toID(n) in NATURES;

// ---------------------------------------------------------------------------
// Espécies
// ---------------------------------------------------------------------------

const REGIONAL_ADJ: Record<string, string> = {
  alolan: 'Alola', galarian: 'Galar', hisuian: 'Hisui', paldean: 'Paldea',
};

/** Procura a espécie na dex aceitando "Ninetales-Alola", "Alolan Ninetales", "Ninetales (Alola)"... */
export function findSpecies(dex: Dex, name: string): DexEntry | undefined {
  const raw = name.trim();
  if (!raw) return undefined;
  const direct = dex[toID(raw)];
  if (direct) return direct;
  const adj = raw.match(/^(alolan|galarian|hisuian|paldean)\s+(.+)$/i);
  if (adj) return dex[toID(`${adj[2]}${REGIONAL_ADJ[adj[1].toLowerCase()]}`)];
  const paren = raw.match(/^(.+?)\s*[([]\s*(.+?)(?:\s+form[ae]?)?\s*[)\]]$/i);
  if (paren) {
    let forme = paren[2];
    const a = forme.match(/^(alolan|galarian|hisuian|paldean)$/i);
    if (a) forme = REGIONAL_ADJ[a[1].toLowerCase()];
    return dex[toID(`${paren[1]}${forme}`)];
  }
  return undefined;
}

/** Nome como aparece na team sheet: "Ninetales-Alola" -> "Ninetales (Alola)". */
export function sheetSpeciesName(dex: Dex, species: string): string {
  const s = findSpecies(dex, species);
  if (!s) return species.trim();
  if (s.b && s.f) return `${s.b} (${s.f})`;
  return s.n;
}

/**
 * Formas que só existem em batalha (Mega, Primal...) viram a forma base, que é o
 * que está de fato no Battle Team. Se a forma base só tem uma habilidade, ela
 * substitui a habilidade da Mega (ex.: Gengar-Mega/Shadow Tag -> Gengar/Cursed Body).
 */
export function normalizeMember(dex: Dex, m: TeamMember): TeamMember {
  const s = findSpecies(dex, m.species);
  if (!s?.o) return m;
  const base = dex[toID(s.o)];
  if (!base) return m;
  let ability = m.ability;
  if (!base.a.some((a) => toID(a) === toID(ability)) && base.a.length === 1) ability = base.a[0];
  return { ...m, species: base.n, ability };
}

// ---------------------------------------------------------------------------
// Cálculo de status
// ---------------------------------------------------------------------------

/**
 * Pokémon Champions usa "stat points" (máx. 32 por status, 66 no total, IVs
 * sempre no máximo). Pastes no formato antigo usam EVs (0–252, total 510).
 */
export function isStatPoints(evs: Partial<Stats>): boolean {
  const values = Object.values(evs).filter((v): v is number => typeof v === 'number');
  return values.every((v) => v <= 32) && values.reduce((a, b) => a + b, 0) <= 66;
}

export type StatResult = { ok: true; stats: Stats } | { ok: false; reason: string };

export function calcStats(dex: Dex, m: TeamMember): StatResult {
  if (!m.species.trim()) return { ok: false, reason: 'Pokémon vazio' };
  const s = findSpecies(dex, m.species);
  if (!s) return { ok: false, reason: `Pokémon "${m.species}" não encontrado` };
  if (!m.evs) return { ok: false, reason: `${m.species} está sem EVs` };
  const natureMods = NATURES[toID(m.nature)];
  if (natureMods === undefined) return { ok: false, reason: `Natureza "${m.nature || '?'}" inválida em ${m.species}` };

  const level = m.level || 50;
  const sp = isStatPoints(m.evs);
  const stats = {} as Stats;
  STAT_KEYS.forEach((key, i) => {
    const base = s.s[i];
    const ev = m.evs?.[key] ?? 0;
    const iv = sp ? 31 : (m.ivs[key] ?? 31);
    if (key === 'hp') {
      if (base === 1) return void (stats.hp = 1); // Shedinja
      stats.hp = sp
        ? Math.floor(((2 * base + 31) * level) / 100) + level + 10 + ev
        : Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + level + 10;
      return;
    }
    let value = sp
      ? Math.floor(((2 * base + 31) * level) / 100) + 5 + ev
      : Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + 5;
    if (natureMods) {
      if (natureMods[0] === key) value = Math.floor(value * 1.1);
      if (natureMods[1] === key) value = Math.floor(value * 0.9);
    }
    stats[key] = value;
  });
  return { ok: true, stats };
}

// ---------------------------------------------------------------------------
// Parser do formato texto (Showdown / Pokepaste)
// ---------------------------------------------------------------------------

const STAT_ALIASES: Record<string, StatKey> = {
  hp: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def',
  spa: 'spa', spatk: 'spa', spattack: 'spa', specialattack: 'spa',
  spd: 'spd', spdef: 'spd', spdefense: 'spd', specialdefense: 'spd',
  spe: 'spe', speed: 'spe',
};

function parseStatLine(value: string): Partial<Stats> {
  const out: Partial<Stats> = {};
  for (const part of value.split('/')) {
    const m = part.trim().match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const key = STAT_ALIASES[toID(m[2])];
    if (key) out[key] = Number(m[1]);
  }
  return out;
}

const KEY_LINE = /^(Ability|Level|EVs|IVs|Stat Points|SPs?|Tera Type|Shiny|Happiness|Friendship|Gigantamax|Dynamax Level|Hidden Power|Pokeball|Ball|Nature)\s*:/i;
const NATURE_LINE = /^([A-Za-z]+)\s+Nature$/i;

function parseHeader(line: string): Pick<TeamMember, 'species' | 'item'> {
  let [left, ...rest] = line.split(' @ ');
  const item = rest.join(' @ ').trim();
  left = left.trim().replace(/\s+\((M|F)\)$/i, '');
  const nick = left.match(/^(.*)\s+\(([^()]+)\)$/);
  return { species: (nick ? nick[2] : left).trim(), item };
}

export function parseTeamText(text: string): TeamMember[] {
  const team: TeamMember[] = [];
  let cur: TeamMember | null = null;
  let moveIdx = 0;
  for (const rawLine of text.replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('===')) {
      if (!line) cur = null;
      continue;
    }
    if (/^[-~•]/.test(line)) {
      if (cur && moveIdx < 4) cur.moves[moveIdx++] = line.replace(/^[-~•]\s*/, '').trim();
      continue;
    }
    const natureMatch = line.match(NATURE_LINE);
    const keyMatch = line.match(KEY_LINE);
    if (cur && (natureMatch || keyMatch)) {
      if (natureMatch) {
        cur.nature = natureMatch[1];
        continue;
      }
      const key = keyMatch![1].toLowerCase();
      const value = line.slice(line.indexOf(':') + 1).trim();
      if (key === 'ability') cur.ability = value;
      else if (key === 'level') cur.level = Number(value) || 50;
      else if (key === 'nature') cur.nature = value.replace(/\s+nature$/i, '');
      else if (key === 'ivs') cur.ivs = parseStatLine(value);
      else if (['evs', 'stat points', 'sp', 'sps'].includes(key)) cur.evs = { ...(cur.evs ?? {}), ...parseStatLine(value) };
      continue;
    }
    // Qualquer outra linha inicia um novo Pokémon (aceita pastes sem linha em branco).
    cur = { ...emptyMember(), ...parseHeader(line) };
    moveIdx = 0;
    team.push(cur);
  }
  return team.filter((m) => m.species).slice(0, 6);
}

// ---------------------------------------------------------------------------
// Importação por link
// ---------------------------------------------------------------------------

interface VrPasteMon {
  species?: string;
  name?: string;
  item?: string | null;
  ability?: string | null;
  nature?: string | null;
  level?: number | null;
  evs?: Partial<Stats> | null;
  ivs?: Partial<Stats> | null;
  moves?: string[];
}

function fromVrPaste(mon: VrPasteMon): TeamMember {
  const moves = [...(mon.moves ?? [])].slice(0, 4);
  while (moves.length < 4) moves.push('');
  const evs = mon.evs && Object.keys(mon.evs).length ? mon.evs : null;
  return {
    species: mon.species || mon.name || '',
    item: mon.item ?? '',
    ability: mon.ability ?? '',
    nature: mon.nature ?? '',
    level: mon.level ?? 50,
    evs,
    ivs: mon.ivs ?? {},
    moves,
  };
}

export type ImportSource = 'texto' | 'Pokepaste' | 'VRpaste';

export async function importTeam(input: string): Promise<{ team: TeamMember[]; source: ImportSource }> {
  const trimmed = input.trim();
  let url: URL | null = null;
  if (/^(https?:\/\/)?(www\.)?(pokepast\.es|vrpastes?\.com)\//i.test(trimmed) && !trimmed.includes('\n')) {
    url = new URL(/^https?:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  }

  if (!url) return { team: parseTeamText(trimmed), source: 'texto' };

  const id = url.pathname.split('/').filter(Boolean)[0];
  if (!id) throw new Error('Link sem o código do paste.');

  if (url.hostname.endsWith('pokepast.es')) {
    const res = await fetch(`https://pokepast.es/${id}/json`);
    if (!res.ok) throw new Error('Não foi possível abrir esse Pokepaste. Confira o link.');
    const data = (await res.json()) as { paste?: string };
    return { team: parseTeamText(data.paste ?? ''), source: 'Pokepaste' };
  }

  const res = await fetch(`https://vrpaste-backend.vercel.app/api/paste/${id}?lang=english`);
  if (!res.ok) throw new Error('Não foi possível abrir esse VRpaste. Confira o link.');
  const data = (await res.json()) as { teams?: VrPasteMon[]; hasPassword?: boolean; is_encrypted?: boolean };
  if (!data.teams?.length) {
    throw new Error(
      data.hasPassword || data.is_encrypted
        ? 'Esse VRpaste é protegido por senha. Cole o texto do time.'
        : 'Esse VRpaste não tem Pokémon.',
    );
  }
  return { team: data.teams.slice(0, 6).map(fromVrPaste), source: 'VRpaste' };
}

// ---------------------------------------------------------------------------
// Utilidades de exibição
// ---------------------------------------------------------------------------

export function formatEvs(evs: Partial<Stats> | null): string {
  if (!evs) return '';
  const short: Record<StatKey, string> = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
  return STAT_KEYS.filter((k) => evs[k]).map((k) => `${evs[k]} ${short[k]}`).join(' / ');
}

export function parseEvsInput(value: string): Partial<Stats> | null {
  if (!value.trim()) return null;
  return parseStatLine(value.replace(/^EVs:\s*/i, ''));
}
