/**
 * Built-in Word-like document templates (blank, letter, report, CV).
 */

import { ensureHeaderFooter } from './annotations.js';
import { createEmptyDocument } from './document.js';
import { insertToc, updateAllFields } from './outline.js';
import type { Block, DocumentModel, Paragraph, Table } from './types.js';

export type DocumentTemplateId = 'blank' | 'letter' | 'report' | 'cv';

export interface DocumentTemplateInfo {
  id: DocumentTemplateId;
  label: string;
  description: string;
}

export const DOCUMENT_TEMPLATES: readonly DocumentTemplateInfo[] = [
  { id: 'blank', label: 'Document vierge', description: 'Page A4 standard prête à rédiger' },
  {
    id: 'letter',
    label: 'Lettre professionnelle',
    description: 'En-tête expéditeur, destinataire, objet et formule de politesse',
  },
  {
    id: 'report',
    label: 'Rapport structuré',
    description: 'Titres hiérarchiques, table des matières, tableau de synthèse et pagination',
  },
  {
    id: 'cv',
    label: 'Curriculum vitæ',
    description: 'Profil, expérience, formation et compétences prêts à compléter',
  },
];

function para(text: string, opts?: Partial<Omit<Paragraph, 'type' | 'runs'>>, runOpts?: Paragraph['runs'][number]): Paragraph {
  return {
    type: 'paragraph',
    styleId: opts?.styleId ?? 'Normal',
    align: opts?.align,
    list: opts?.list,
    spacing: opts?.spacing,
    indent: opts?.indent,
    runs: [{ text, ...runOpts }],
  };
}

function buildLetterTemplate(): DocumentModel {
  const base = createEmptyDocument('Lettre professionnelle');
  const body: Block[] = [
    para('Prénom Nom', { spacing: { after: 40 } }, { text: 'Prénom Nom', bold: true, sizePt: 12 }),
    para('12 rue de la Paix · 75002 Paris', { spacing: { after: 40 } }, { text: '12 rue de la Paix · 75002 Paris', color: '5A636D', sizePt: 10 }),
    para('prenom.nom@exemple.fr · 06 00 00 00 00', { spacing: { after: 240 } }, { text: 'prenom.nom@exemple.fr · 06 00 00 00 00', color: '5A636D', sizePt: 10 }),
    para('À l’attention de la Direction', { align: 'right', spacing: { after: 40 } }, { text: 'À l’attention de la Direction', bold: true }),
    para('Société Exemple · 48 avenue des Champs · 69002 Lyon', { align: 'right', spacing: { after: 240 } }),
    para('Paris, le 12 décembre 2026', { align: 'right', spacing: { after: 280 } }),
    {
      type: 'paragraph',
      styleId: 'Normal',
      spacing: { after: 200 },
      runs: [
        { text: 'Objet : ', bold: true },
        { text: 'Proposition de collaboration' },
      ],
    },
    para('Madame, Monsieur,', { spacing: { after: 160 } }),
    para(
      'Je vous écris afin de vous présenter notre proposition détaillée. Vous trouverez dans ce courrier les éléments essentiels concernant les objectifs, le calendrier envisagé ainsi que les livrables attendus.',
      { align: 'justify', spacing: { after: 140 } },
    ),
    para(
      'Je reste à votre entière disposition pour convenir d’un entretien à votre convenance et approfondir chaque point de ce projet.',
      { align: 'justify', spacing: { after: 200 } },
    ),
    para(
      'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
      { spacing: { after: 320 } },
    ),
    para('Prénom Nom', { align: 'right' }, { text: 'Prénom Nom', bold: true }),
  ];
  return { ...base, body };
}

function buildReportTemplate(): DocumentModel {
  const base = ensureHeaderFooter(createEmptyDocument('Rapport structuré'));
  const summaryTable: Table = {
    type: 'table',
    rows: [
      {
        cells: [
          { shading: 'E8F1EE', blocks: [para('Indicateur', undefined, { text: 'Indicateur', bold: true })] },
          { shading: 'E8F1EE', blocks: [para('Objectif', undefined, { text: 'Objectif', bold: true })] },
          { shading: 'E8F1EE', blocks: [para('Réalisé', undefined, { text: 'Réalisé', bold: true })] },
        ],
      },
      {
        cells: [
          { blocks: [para('Qualité livrable')] },
          { blocks: [para('98 %')] },
          { blocks: [para('99,2 %')] },
        ],
      },
      {
        cells: [
          { blocks: [para('Délai moyen')] },
          { blocks: [para('5 jours')] },
          { blocks: [para('4,2 jours')] },
        ],
      },
    ],
  };

  const body: Block[] = [
    para('Rapport d’activité annuel', { styleId: 'Heading1' }),
    para('Synthèse opérationnelle et perspectives — Édition 2026', { spacing: { after: 200 } }, { text: 'Synthèse opérationnelle et perspectives — Édition 2026', italic: true, color: '5A636D' }),
    para('1. Résumé exécutif', { styleId: 'Heading1' }),
    para(
      'Ce rapport présente les résultats clés de l’exercice écoulé, les faits marquants par domaine ainsi que les recommandations prioritaires pour l’année à venir.',
      { align: 'justify' },
    ),
    para('2. Indicateurs clés', { styleId: 'Heading1' }),
    summaryTable,
    para('2.1 Analyse des tendances', { styleId: 'Heading2' }),
    para('Progression constante de la satisfaction client tout au long des quatre trimestres.', { list: { type: 'bullet', level: 0 } }),
    para('Réduction mesurée des délais de traitement grâce à l’automatisation documentaire.', { list: { type: 'bullet', level: 0 } }),
    para('3. Conclusion et plan d’action', { styleId: 'Heading1' }),
    para('Consolider les acquis au premier trimestre et déployer le programme d’amélioration continue.'),
  ];

  const withBody: DocumentModel = {
    ...base,
    body,
    sections: base.sections.map((s, idx) =>
      idx === 0
        ? {
            ...s,
            header: {
              blocks: [para('Rapport d’activité annuel — Confidentiel', { align: 'right' })],
            },
          }
        : s,
    ),
  };
  const withToc = insertToc(withBody, 2, 3);
  return updateAllFields(withToc);
}

function buildCvTemplate(): DocumentModel {
  const base = createEmptyDocument('Curriculum vitæ');
  const skillsTable: Table = {
    type: 'table',
    rows: [
      {
        cells: [
          { shading: 'F1EDE5', blocks: [para('Domaine', undefined, { text: 'Domaine', bold: true })] },
          { shading: 'F1EDE5', blocks: [para('Compétences clés', undefined, { text: 'Compétences clés', bold: true })] },
        ],
      },
      {
        cells: [
          { blocks: [para('Technique')] },
          { blocks: [para('TypeScript, React, Electron, Architecture logicielle, Tests E2E')] },
        ],
      },
      {
        cells: [
          { blocks: [para('Langues')] },
          { blocks: [para('Français (natif), Anglais (courant), Allemand (professionnel)')] },
        ],
      },
    ],
  };

  const body: Block[] = [
    para('Camille Laurent', { styleId: 'Heading1' }),
    para(
      'Ingénieure Logiciel Senior · Paris · camille.laurent@exemple.fr',
      { spacing: { after: 180 } },
      { text: 'Ingénieure Logiciel Senior · Paris · camille.laurent@exemple.fr', color: '0B6E4F', bold: true },
    ),
    para('Profil', { styleId: 'Heading2' }),
    para(
      'Dix ans d’expérience dans la conception d’applications desktop et web exigeantes, orientées qualité, performance et expérience utilisateur.',
    ),
    para('Expérience professionnelle', { styleId: 'Heading2' }),
    para('Lead Développeuse — Atelier Numérique (2022 – Aujourd’hui)', undefined, { text: 'Lead Développeuse — Atelier Numérique (2022 – Aujourd’hui)', bold: true }),
    para('Pilotage technique d’une suite bureautique multi-OS (macOS, Windows, Linux).', { list: { type: 'bullet', level: 0 } }),
    para('Mise en place d’une chaîne de tests différentiels et E2E automatisés.', { list: { type: 'bullet', level: 0 } }),
    para('Ingénieure Études & Développement — Studio Claire (2018 – 2022)', undefined, { text: 'Ingénieure Études & Développement — Studio Claire (2018 – 2022)', bold: true }),
    para('Développement d’éditeurs riches et de moteurs de conversion documentaire.', { list: { type: 'bullet', level: 0 } }),
    para('Formation', { styleId: 'Heading2' }),
    para('Master Informatique — Université Paris-Saclay (2018)'),
    para('Compétences', { styleId: 'Heading2' }),
    skillsTable,
  ];
  return { ...base, body };
}

/** Creates a ready-to-edit document from a built-in template id. */
export function createDocumentFromTemplate(id: DocumentTemplateId): DocumentModel {
  switch (id) {
    case 'letter':
      return buildLetterTemplate();
    case 'report':
      return buildReportTemplate();
    case 'cv':
      return buildCvTemplate();
    case 'blank':
    default:
      return createEmptyDocument('Sans titre');
  }
}
