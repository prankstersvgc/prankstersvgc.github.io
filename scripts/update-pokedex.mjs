// Gera public/data/pokedex.json a partir da Pokédex do Pokémon Showdown,
// mantendo só o que o gerador de team sheets precisa (nome, base stats,
// habilidades e forma base). Rode com: npm run update-pokedex
import { writeFile, mkdir } from 'node:fs/promises';

const SOURCE = 'https://play.pokemonshowdown.com/data/pokedex.json';
const OUT = new URL('../public/data/pokedex.json', import.meta.url);

const res = await fetch(SOURCE);
if (!res.ok) throw new Error(`Falha ao baixar ${SOURCE}: ${res.status}`);
const dex = await res.json();

const out = {};
for (const [id, s] of Object.entries(dex)) {
  if (!s.baseStats || s.num <= 0) continue; // ignora CAP / placeholders
  const b = s.baseStats;
  const entry = {
    n: s.name,
    s: [b.hp, b.atk, b.def, b.spa, b.spd, b.spe],
    a: Object.values(s.abilities ?? {}),
  };
  if (s.baseSpecies && s.baseSpecies !== s.name) {
    entry.b = s.baseSpecies;
    entry.f = s.forme;
  }
  // Formas que só existem em batalha (Mega, Primal, Zen...): na team sheet vai a forma base.
  const battleOnly = s.battleOnly ?? (/^(Mega|Primal)/.test(s.forme ?? '') ? s.baseSpecies : undefined);
  if (battleOnly) entry.o = Array.isArray(battleOnly) ? battleOnly[0] : battleOnly;
  out[id] = entry;
}

await mkdir(new URL('.', OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(out));
console.log(`pokedex.json: ${Object.keys(out).length} espécies`);
