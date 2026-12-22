import { foldText } from './text.js';

export type KnownProject = {
  id: string;
  name: string;
  aliases: string[];
};

export const knownProjects: KnownProject[] = [
  {
    id: 'vinhomes-grand-park',
    name: 'Vinhomes Grand Park',
    aliases: [
      'Vinhomes Grand Park',
      'The Rainbow',
      'Origami',
      'The Origami',
      'Lumiere',
      'The Lumiere',
      'The Beverly',
      'Beverly',
      'Glory Heights',
    ],
  },
  { id: 'vinhomes-central-park', name: 'Vinhomes Central Park', aliases: ['Vinhomes Central Park'] },
  {
    id: 'masteri',
    name: 'Masteri',
    aliases: ['Masteri', 'Masterise', 'Masteri Thảo Điền', 'Masteri An Phú', 'Masteri Centre Point'],
  },
  { id: 'sunrise-city', name: 'Sunrise City', aliases: ['Sunrise City'] },
  { id: 'sunrise-riverside', name: 'Sunrise Riverside', aliases: ['Sunrise Riverside'] },
  { id: 'phu-my-hung', name: 'Phú Mỹ Hưng', aliases: ['Phú Mỹ Hưng', 'Phu My Hung', 'PMH'] },
  { id: 'celadon-city', name: 'Celadon City', aliases: ['Celadon City', 'Celadon'] },
  { id: 'sky-garden', name: 'Sky Garden', aliases: ['Sky Garden', 'Sky Garden 3'] },
  { id: 'happy-city', name: 'Happy City', aliases: ['Happy City'] },
  { id: 'the-krista', name: 'The Krista', aliases: ['The Krista', 'Krista'] },
  { id: 'diamond-island', name: 'Diamond Island', aliases: ['Diamond Island'] },
  { id: 'van-phuc-city', name: 'Vạn Phúc City', aliases: ['Vạn Phúc City', 'Van Phuc City'] },
];

type Source = 'name' | 'location' | 'description';

const foldedProjects = knownProjects.map((project) => ({
  project,
  aliases: project.aliases.map(foldText).sort((a, b) => b.length - a.length),
}));

function everyOccurrence(text: string, alias: string, callback: (index: number) => boolean) {
  let from = 0;
  while (from <= text.length - alias.length) {
    const index = text.indexOf(alias, from);
    if (index < 0) return false;
    if (callback(index)) return true;
    from = index + alias.length;
  }
  return false;
}

function blockedByProximity(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 24), index).trimEnd();
  return /(?:lien ke|song song|view|gan|canh|doi dien|sat|cach)\s*$/u.test(before);
}

function explicitDescriptionMention(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 32), index).trimEnd();
  return /(?:du an|kdt|chung cu|can ho|tai)\s*[:-]?\s*$/u.test(before);
}

function projectMentioned(text: string, alias: string, source: Source) {
  return everyOccurrence(text, alias, (index) => {
    if (blockedByProximity(text, index)) return false;
    if (source === 'description' && !explicitDescriptionMention(text, index)) return false;
    return true;
  });
}

export function identifyProject(name: string, location: string, description: string) {
  for (const [source, value] of [
    ['name', name],
    ['location', location],
    ['description', description],
  ] as const) {
    const text = foldText(value);
    const found = foldedProjects.find(({ aliases }) => aliases.some((alias) => projectMentioned(text, alias, source)));
    if (found) return found.project;
  }
  return null;
}

export function projectMatchesQuery(project: KnownProject, query: string) {
  const folded = foldText(query);
  return [project.name, ...project.aliases].some((value) => foldText(value).includes(folded));
}
