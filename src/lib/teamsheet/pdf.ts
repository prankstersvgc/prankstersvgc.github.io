// Desenha as team sheets (OTS / CTS) em PDF vetorial com jsPDF.
// Tudo em preto, branco e cinza claro: a folha costuma ser impressa em P&B.
import { jsPDF } from 'jspdf';
import { STAT_KEYS, STAT_LABELS, type Stats } from './team';

export type AgeDivision = 'Juniors' | 'Seniors' | 'Masters' | '';

export interface PlayerInfo {
  playerName: string;
  trainerName: string;
  teamName: string;
  switchProfile: string;
  playerId: string;
  supportId: string;
  birthDate: string; // yyyy-mm-dd
  division: AgeDivision;
}

export interface SheetMember {
  species: string;
  nature: string;
  ability: string;
  item: string;
  moves: string[];
  stats?: Stats;
}

export type SheetKind = 'OTS' | 'CTS';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 12;
// Tons escuros de propósito: impressos em P&B continuam fortes.
const INK = 0;
const MUTED = 0;
const LINE = 0;
const PURPLE: [number, number, number] = [42, 12, 78]; // roxo bem escuro (moldura dos cards)
const gray = (v: number): [number, number, number] => [v, v, v];

const formatDate = (iso: string) => {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]} / ${m[2]} / ${m[1]}` : iso;
};

/** Diminui a fonte até o texto caber na largura. */
function fitText(doc: jsPDF, text: string, maxWidth: number, size: number, min = 6) {
  let s = size;
  doc.setFontSize(s);
  while (s > min && doc.getTextWidth(text) > maxWidth) {
    s -= 0.5;
    doc.setFontSize(s);
  }
}

function drawField(doc: jsPDF, label: string, value: string, x: number, y: number, w: number) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...gray(MUTED));
  doc.text(label.toUpperCase(), x, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...gray(INK));
  fitText(doc, value, w - 1, 10.5);
  doc.text(value, x, y + 5);
  doc.setDrawColor(...gray(LINE));
  doc.setLineWidth(0.25);
  doc.line(x, y + 6.6, x + w, y + 6.6);
}

function drawHeader(doc: jsPDF, kind: SheetKind, info: PlayerInfo) {
  const top = MARGIN;
  doc.setTextColor(...gray(INK));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('Pokémon VGC Team List', MARGIN, top + 6);
  doc.setFontSize(10.5);
  doc.text(kind === 'OTS' ? 'Open Team Sheet  ·  For Opponents' : 'Closed Team Sheet  ·  For Tournament Staff', MARGIN, top + 12);

  // OTS / CTS no canto direito: só texto, sem fundo (melhor na impressão)
  doc.setFontSize(26);
  doc.text(kind, PAGE_W - MARGIN, top + 10, { align: 'right' });

  // Campos do jogador: 2 colunas x 4 linhas
  const fy = top + 20;
  const colGap = 8;
  const colW = (PAGE_W - 2 * MARGIN - colGap) / 2;
  const x1 = MARGIN;
  const x2 = MARGIN + colW + colGap;
  const rowH = 10.5;
  drawField(doc, 'Player Name', info.playerName, x1, fy, colW);
  drawField(doc, 'Trainer Name in Game', info.trainerName, x1, fy + rowH, colW);
  drawField(doc, 'Battle Team Number / Name', info.teamName, x1, fy + 2 * rowH, colW);
  drawField(doc, 'Switch Profile Name', info.switchProfile, x1, fy + 3 * rowH, colW);

  const halfW = (colW - 6) / 2;
  drawField(doc, 'Player ID', info.playerId, x2, fy, halfW);
  drawField(doc, 'Support ID', info.supportId, x2 + halfW + 6, fy, halfW);
  drawField(doc, 'Date of Birth', formatDate(info.birthDate), x2, fy + rowH, colW);

  // Age division
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...gray(MUTED));
  doc.text('AGE DIVISION', x2, fy + 2 * rowH);
  const divisions: AgeDivision[] = ['Juniors', 'Seniors', 'Masters'];
  let dx = x2;
  const dy = fy + 2 * rowH + 4.2;
  for (const d of divisions) {
    const selected = info.division === d;
    doc.setDrawColor(...gray(INK));
    doc.setLineWidth(0.35);
    doc.circle(dx + 2, dy - 1.2, 2, 'S');
    if (selected) {
      doc.setFillColor(...gray(INK));
      doc.circle(dx + 2, dy - 1.2, 1.2, 'F');
    }
    doc.setFont('helvetica', selected ? 'bold' : 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...gray(INK));
    doc.text(d, dx + 5.5, dy);
    dx += 7 + doc.getTextWidth(d) + 6;
  }

  return fy + 4 * rowH + 2; // y onde começa a grade de Pokémon
}

function drawMember(
  doc: jsPDF,
  kind: SheetKind,
  m: SheetMember | undefined,
  index: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const headH = 10;
  const rows = 7;
  const rowH = (h - headH) / rows;
  const statsW = kind === 'CTS' ? 17 : 0;
  const labelW = 25;

  // Moldura e faixa do nome
  doc.setDrawColor(...PURPLE);
  doc.setLineWidth(0.8);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, 'S');
  doc.setLineWidth(0.6);
  doc.line(x, y + headH, x + w, y + headH);

  // Número do slot
  doc.setFillColor(...PURPLE);
  doc.circle(x + 5.5, y + headH / 2, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...gray(255));
  doc.text(String(index + 1), x + 5.5, y + headH / 2 + 1.1, { align: 'center' });

  doc.setTextColor(...gray(INK));
  const species = m?.species ?? '';
  if (species) {
    fitText(doc, species, w - 14, 14);
    doc.text(species, x + 10.5, y + headH / 2 + 1.8);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...gray(MUTED));
    doc.text('POKÉMON', x + 10.5, y + headH / 2 + 1.2);
  }

  const labels = ['Stat Alignment', 'Ability', 'Held Item', 'Move 1', 'Move 2', 'Move 3', 'Move 4'];
  const values = m ? [m.nature, m.ability, m.item, ...m.moves] : [];
  const contentW = w - statsW;

  for (let r = 0; r < rows; r++) {
    const ry = y + headH + r * rowH;
    if (r > 0) {
      doc.setDrawColor(...gray(r === 3 ? INK : LINE));
      doc.setLineWidth(r === 3 ? 0.35 : 0.2);
      doc.line(x, ry, x + contentW, ry);
    }
    const baseline = ry + rowH / 2 + 1.4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...gray(MUTED));
    doc.text(labels[r].toUpperCase(), x + 2.5, baseline - 0.3);
    const v = values[r] ?? '';
    if (v) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...gray(INK));
      fitText(doc, v, contentW - labelW - 3, 11);
      doc.text(v, x + labelW + 1, baseline);
    }
  }

  if (kind === 'CTS') {
    const sx = x + w - statsW;
    const statH = (h - headH) / 6;
    doc.setDrawColor(...gray(INK));
    doc.setLineWidth(0.35);
    doc.line(sx, y + headH, sx, y + h);
    STAT_KEYS.forEach((key, i) => {
      const sy = y + headH + i * statH;
      if (i > 0) {
        doc.setDrawColor(...gray(LINE));
        doc.setLineWidth(0.2);
        doc.line(sx, sy, x + w, sy);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(...gray(MUTED));
      doc.text(STAT_LABELS[key].toUpperCase(), sx + 1.5, sy + 2.8);
      const value = m?.stats?.[key];
      if (value !== undefined) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...gray(INK));
        doc.text(String(value), x + w - 2, sy + statH - 1.6, { align: 'right' });
      }
    });
  }
}

function drawPage(doc: jsPDF, kind: SheetKind, info: PlayerInfo, team: (SheetMember | undefined)[]) {
  const gridTop = drawHeader(doc, kind, info);
  const footerH = 10;
  const gap = 4;
  const cardW = (PAGE_W - 2 * MARGIN - gap) / 2;
  const cardH = (PAGE_H - MARGIN - footerH - gridTop - 2 * gap) / 3;

  for (let i = 0; i < 6; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drawMember(doc, kind, team[i], i, MARGIN + col * (cardW + gap), gridTop + row * (cardH + gap), cardW, cardH);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...gray(MUTED));
  const fy = PAGE_H - MARGIN + 1;
  doc.text('All Pokémon must be listed exactly as they appear in the Battle Team.', MARGIN, fy);
  doc.text('Team Pranksters · prankstersvgc.github.io', PAGE_W - MARGIN, fy, { align: 'right' });
}

export async function buildTeamSheetPdf(
  kinds: SheetKind[],
  info: PlayerInfo,
  team: (SheetMember | undefined)[],
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  kinds.forEach((kind, i) => {
    if (i > 0) doc.addPage();
    drawPage(doc, kind, info, team);
  });
  doc.setProperties({ title: `Team Sheet ${kinds.join(' + ')} - ${info.playerName || 'Pranksters'}` });
  return doc;
}
