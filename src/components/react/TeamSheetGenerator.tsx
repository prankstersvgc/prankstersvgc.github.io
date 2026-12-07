import { useEffect, useMemo, useState } from 'react';
import { base } from '../../lib/base';
import {
  STAT_KEYS,
  STAT_LABELS,
  calcStats,
  emptyMember,
  findSpecies,
  formatEvs,
  importTeam,
  normalizeMember,
  parseEvsInput,
  sheetSpeciesName,
  type Dex,
  type TeamMember,
} from '../../lib/teamsheet/team';
import { buildTeamSheetPdf, type AgeDivision, type PlayerInfo, type SheetKind, type SheetMember } from '../../lib/teamsheet/pdf';

const STORAGE_KEY = 'pranksters:teamsheet-player';

const emptyInfo: PlayerInfo = {
  playerName: '',
  trainerName: '',
  teamName: '',
  switchProfile: '',
  playerId: '',
  supportId: '',
  birthDate: '',
  division: '',
};

const inputClass =
  'w-full rounded-md border border-prank-border bg-prank-bg px-3 py-2 text-sm text-white placeholder:text-white/25 focus:border-prank-gold focus:outline-none';
const smallInputClass =
  'w-full rounded border border-prank-border bg-prank-bg px-2 py-1 text-sm text-white placeholder:text-white/25 focus:border-prank-gold focus:outline-none';

type DownloadKey = 'OTS' | 'CTS' | 'BOTH';

export default function TeamSheetGenerator() {
  const [dex, setDex] = useState<Dex | null>(null);
  const [dexError, setDexError] = useState(false);
  const [info, setInfo] = useState<PlayerInfo>(emptyInfo);
  const [pasteInput, setPasteInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [team, setTeam] = useState<TeamMember[]>(() => Array.from({ length: 6 }, emptyMember));
  const [evsText, setEvsText] = useState<string[]>(() => Array(6).fill(''));
  const [downloadError, setDownloadError] = useState<Partial<Record<DownloadKey, string>>>({});
  const [busy, setBusy] = useState<DownloadKey | null>(null);

  useEffect(() => {
    fetch(`${base}data/pokedex.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setDex)
      .catch(() => setDexError(true));
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setInfo({ ...emptyInfo, ...JSON.parse(saved) });
    } catch {
      /* ignora */
    }
  }, []);

  const updateInfo = (patch: Partial<PlayerInfo>) => {
    setInfo((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignora */
      }
      return next;
    });
  };

  const updateMember = (index: number, patch: Partial<TeamMember>) => {
    setTeam((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
    setDownloadError({});
  };

  const statResults = useMemo(() => (dex ? team.map((m) => calcStats(dex, m)) : []), [dex, team]);
  const filled = team.filter((m) => m.species.trim());

  async function handleImport() {
    if (!pasteInput.trim() || !dex) return;
    setImporting(true);
    setImportMsg(null);
    setDownloadError({});
    try {
      const { team: imported, source } = await importTeam(pasteInput);
      if (!imported.length) throw new Error('Não encontrei nenhum Pokémon nesse paste.');
      const notes: string[] = [];
      const normalized = imported.map((m) => {
        const n = normalizeMember(dex, m);
        if (n.species !== m.species) notes.push(`${m.species} → ${n.species}${n.ability !== m.ability ? ` (${n.ability})` : ''}`);
        return n;
      });
      const unknown = normalized.filter((m) => !findSpecies(dex, m.species)).map((m) => m.species);
      const padded = [...normalized, ...Array.from({ length: 6 - normalized.length }, emptyMember)].slice(0, 6);
      setTeam(padded);
      setEvsText(padded.map((m) => formatEvs(m.evs)));

      let text = `${normalized.length} Pokémon importados via ${source}.`;
      if (notes.length) text += ` Formas de batalha trocadas pela forma do Battle Team: ${notes.join(', ')}.`;
      if (unknown.length) text += ` Não reconheci: ${unknown.join(', ')} — confira o nome.`;
      if (normalized.some((m) => !m.evs)) text += ' O paste não tem EVs: dá para gerar só a OTS.';
      setImportMsg({ kind: 'ok', text });
    } catch (err) {
      setImportMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível importar o time.',
      });
    } finally {
      setImporting(false);
    }
  }

  function ctsProblem(): string | null {
    if (!dex) return 'Carregando dados dos Pokémon...';
    if (!filled.length) return 'Importe um time primeiro.';
    if (filled.some((m) => !m.evs)) {
      return 'Para gerar a CTS o time precisa ter os EVs. Importe um paste com os EVs (ou preencha nos cards abaixo).';
    }
    for (let i = 0; i < team.length; i++) {
      if (!team[i].species.trim()) continue;
      const r = statResults[i];
      if (r && !r.ok) return `Não consegui calcular os status: ${r.reason}.`;
    }
    return null;
  }

  async function handleDownload(key: DownloadKey) {
    if (!dex) return;
    setDownloadError({});
    if (!filled.length) {
      setDownloadError({ [key]: 'Importe um time primeiro.' });
      return;
    }
    if (key !== 'OTS') {
      const problem = ctsProblem();
      if (problem) {
        setDownloadError({ [key]: problem });
        return;
      }
    }
    const kinds: SheetKind[] = key === 'BOTH' ? ['CTS', 'OTS'] : [key];
    const sheetTeam = team.map((m, i): SheetMember | undefined => {
      if (!m.species.trim()) return undefined;
      const r = statResults[i];
      return {
        species: sheetSpeciesName(dex, m.species),
        nature: m.nature,
        ability: m.ability,
        item: m.item,
        moves: m.moves,
        stats: r?.ok ? r.stats : undefined,
      };
    });
    setBusy(key);
    try {
      const doc = await buildTeamSheetPdf(kinds, info, sheetTeam);
      const who = (info.playerName || 'team').trim().replace(/\s+/g, '-');
      doc.save(`${who}-${key === 'BOTH' ? 'OTS-CTS' : key}.pdf`);
    } catch {
      setDownloadError({ [key]: 'Erro ao gerar o PDF. Tente novamente.' });
    } finally {
      setBusy(null);
    }
  }

  if (dexError) {
    return <p className="text-red-300">Não foi possível carregar os dados dos Pokémon. Recarregue a página.</p>;
  }

  return (
    <div className="space-y-8">
      {/* Dados do jogador */}
      <section className="rounded-xl border border-prank-border bg-prank-surface p-5">
        <h2 className="font-display mb-1 text-xl font-bold">1. Dados do jogador</h2>
        <p className="mb-4 text-sm text-white/40">Ficam salvos neste navegador para a próxima vez.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Player Name">
            <input className={inputClass} value={info.playerName} onChange={(e) => updateInfo({ playerName: e.target.value })} />
          </Field>
          <Field label="Trainer Name in Game">
            <input className={inputClass} value={info.trainerName} onChange={(e) => updateInfo({ trainerName: e.target.value })} />
          </Field>
          <Field label="Battle Team Number / Name">
            <input className={inputClass} value={info.teamName} onChange={(e) => updateInfo({ teamName: e.target.value })} />
          </Field>
          <Field label="Switch Profile Name">
            <input className={inputClass} value={info.switchProfile} onChange={(e) => updateInfo({ switchProfile: e.target.value })} />
          </Field>
          <Field label="Player ID">
            <input className={inputClass} value={info.playerId} onChange={(e) => updateInfo({ playerId: e.target.value })} />
          </Field>
          <Field label="Support ID">
            <input className={inputClass} value={info.supportId} onChange={(e) => updateInfo({ supportId: e.target.value })} />
          </Field>
          <Field label="Date of Birth">
            <input
              type="date"
              className={`${inputClass} [color-scheme:dark]`}
              value={info.birthDate}
              onChange={(e) => updateInfo({ birthDate: e.target.value })}
            />
          </Field>
          <Field label="Age Division">
            <div className="flex gap-2">
              {(['Juniors', 'Seniors', 'Masters'] as AgeDivision[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => updateInfo({ division: info.division === d ? '' : d })}
                  className={
                    'flex-1 rounded-md border px-3 py-2 text-sm font-semibold transition-colors ' +
                    (info.division === d
                      ? 'border-prank-gold bg-prank-gold/15 text-prank-gold'
                      : 'border-prank-border text-white/60 hover:text-white')
                  }
                >
                  {d}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </section>

      {/* Importar time */}
      <section className="rounded-xl border border-prank-border bg-prank-surface p-5">
        <h2 className="font-display mb-1 text-xl font-bold">2. Importar time</h2>
        <p className="mb-4 text-sm text-white/40">
          Cole o link do <span className="text-white/70">Pokepaste</span> ou do{' '}
          <span className="text-white/70">VRpaste</span>, ou o texto completo do time (formato Showdown).
        </p>
        <textarea
          className={`${inputClass} min-h-32 font-mono text-xs`}
          placeholder={'https://pokepast.es/...\nhttps://www.vrpastes.com/...\n\nou\n\nNinetales-Alola @ Light Clay\nAbility: Snow Warning\n...'}
          value={pasteInput}
          onChange={(e) => setPasteInput(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleImport}
            disabled={importing || !dex || !pasteInput.trim()}
            className="rounded-md bg-prank-purple px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-prank-purple/80 disabled:opacity-40"
          >
            {importing ? 'Importando...' : !dex ? 'Carregando...' : 'Importar time'}
          </button>
          {importMsg && (
            <p className={`text-sm ${importMsg.kind === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}>{importMsg.text}</p>
          )}
        </div>
      </section>

      {/* Revisar */}
      <section>
        <h2 className="font-display mb-1 text-xl font-bold">3. Revise o time</h2>
        <p className="mb-4 text-sm text-white/40">
          Dá para corrigir ou completar qualquer campo à mão. Os status finais (usados na CTS) são recalculados na hora.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {team.map((m, i) => (
            <MemberCard
              key={i}
              index={i}
              member={m}
              dex={dex}
              evsText={evsText[i]}
              onEvsText={(v) => {
                setEvsText((prev) => prev.map((t, j) => (j === i ? v : t)));
                updateMember(i, { evs: parseEvsInput(v) });
              }}
              onChange={(patch) => updateMember(i, patch)}
              statResult={statResults[i]}
            />
          ))}
        </div>
      </section>

      {/* Download */}
      <section className="rounded-xl border border-prank-gold/40 bg-prank-surface p-5">
        <h2 className="font-display mb-1 text-xl font-bold">4. Baixar PDF</h2>
        <p className="mb-4 text-sm text-white/40">
          <strong className="text-white/70">OTS</strong> (Open Team Sheet) vai para o oponente.{' '}
          <strong className="text-white/70">CTS</strong> (Closed Team Sheet) tem os status finais e vai para o juiz.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <DownloadButton label="Baixar OTS" busy={busy === 'OTS'} error={downloadError.OTS} onClick={() => handleDownload('OTS')} />
          <DownloadButton label="Baixar CTS" busy={busy === 'CTS'} error={downloadError.CTS} onClick={() => handleDownload('CTS')} />
          <DownloadButton
            label="Baixar OTS + CTS"
            busy={busy === 'BOTH'}
            error={downloadError.BOTH}
            onClick={() => handleDownload('BOTH')}
            primary
          />
        </div>
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-white/50">{label}</span>
      {children}
    </label>
  );
}

function DownloadButton({
  label,
  busy,
  error,
  onClick,
  primary,
}: {
  label: string;
  busy: boolean;
  error?: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className={
          'w-full rounded-md px-4 py-3 text-sm font-bold transition-colors disabled:opacity-50 ' +
          (error
            ? 'border border-red-400 bg-red-500/10 text-red-200'
            : primary
              ? 'bg-prank-gold text-prank-bg hover:bg-prank-gold/85'
              : 'border border-prank-border bg-prank-surface-2 text-white hover:border-prank-gold hover:text-prank-gold')
        }
      >
        {busy ? 'Gerando...' : label}
      </button>
      {error && <p className="mt-2 text-xs leading-snug text-red-300">{error}</p>}
    </div>
  );
}

function MemberCard({
  index,
  member,
  dex,
  evsText,
  onEvsText,
  onChange,
  statResult,
}: {
  index: number;
  member: TeamMember;
  dex: Dex | null;
  evsText: string;
  onEvsText: (v: string) => void;
  onChange: (patch: Partial<TeamMember>) => void;
  statResult?: ReturnType<typeof calcStats>;
}) {
  const known = !member.species.trim() || !dex || !!findSpecies(dex, member.species);
  const sheetName = dex && member.species.trim() ? sheetSpeciesName(dex, member.species) : '';

  return (
    <div className="rounded-xl border border-prank-border bg-prank-surface p-4">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-prank-purple text-sm font-bold">
          {index + 1}
        </span>
        <input
          className={`${smallInputClass} font-display text-lg font-bold ${known ? '' : 'border-red-400'}`}
          placeholder="Pokémon"
          value={member.species}
          onChange={(e) => onChange({ species: e.target.value })}
        />
      </div>
      {sheetName && sheetName !== member.species && (
        <p className="-mt-2 mb-2 pl-10 text-xs text-white/40">Na folha: {sheetName}</p>
      )}
      {!known && <p className="-mt-2 mb-2 pl-10 text-xs text-red-300">Pokémon não encontrado</p>}

      <div className="grid grid-cols-[6.5rem_1fr] items-center gap-x-2 gap-y-1.5 text-sm">
        <span className="text-xs text-white/40">Stat Alignment</span>
        <input className={smallInputClass} value={member.nature} onChange={(e) => onChange({ nature: e.target.value })} />
        <span className="text-xs text-white/40">Ability</span>
        <input className={smallInputClass} value={member.ability} onChange={(e) => onChange({ ability: e.target.value })} />
        <span className="text-xs text-white/40">Held Item</span>
        <input className={smallInputClass} value={member.item} onChange={(e) => onChange({ item: e.target.value })} />
        {member.moves.map((move, mi) => (
          <div key={mi} className="contents">
            <span className="text-xs text-white/40">Move {mi + 1}</span>
            <input
              className={smallInputClass}
              value={move}
              onChange={(e) => onChange({ moves: member.moves.map((mv, j) => (j === mi ? e.target.value : mv)) })}
            />
          </div>
        ))}
        <span className="text-xs text-white/40">EVs</span>
        <input
          className={smallInputClass}
          placeholder="ex.: 32 HP / 2 SpA / 32 Spe"
          value={evsText}
          onChange={(e) => onEvsText(e.target.value)}
        />
      </div>

      {member.species.trim() && (
        <div className="mt-3 border-t border-prank-border pt-3">
          {statResult?.ok ? (
            <div className="grid grid-cols-6 gap-1 text-center">
              {STAT_KEYS.map((k) => (
                <div key={k}>
                  <div className="text-[10px] uppercase text-white/40">{STAT_LABELS[k]}</div>
                  <div className="font-display text-lg font-bold text-prank-gold">{statResult.stats[k]}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-white/40">
              Status finais: {statResult && !statResult.ok ? statResult.reason : '—'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
