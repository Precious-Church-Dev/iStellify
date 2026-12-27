import { churchDate, validDay } from './domain.ts';
export const ministers = ['PCM0002', 'PCM0003', 'PCM0004', 'PCM0005', 'PCM0006', 'PCM0007'];
export function canUseBip(pcm: unknown) {
  return typeof pcm === 'string' && ministers.includes(pcm);
}
export const colors = {
  Honey: '#ffeba4',
  Mint: '#bcf0d5',
  Sky: '#c8e5ff',
  Rose: '#ffd2d8',
  Lilac: '#e3d6ff',
};
export const stages = ['Backlog', 'In-progress', 'Done', 'On-Hold'];
export const levels = ['StelliBook', 'StelliChap', 'StelliVerse'];
export const priorities = ['High', 'Medium', 'Low'];
export type Note = {
  reviewed?: boolean;
  planned?: boolean;
  id: string;
  body: string;
  color: keyof typeof colors;
  author: string;
};
export type Board = { id: string; title: string; notes: Note[] };
export const projectNames = [
  'Precious Project Book',
  'Precious Project Chapter',
  'Precious Project Verse',
];
export type Card = {
  priority?: string;
  reference?: string;
  plannedCompletion?: string;
  actualCompletion?: string;
  hours?: number | null;
  id: string;
  title: string;
  level: string;
  parent: string;
  description: string;
  assignee: string;
  status: string;
  checklist: { text: string; done: boolean }[];
  comments: { author: string; body: string; at: string }[];
  version: number;
};
export type Draw = { first: string; id: string; at: string; by: string };
export function discussionOrder(first: string) {
  const i = ministers.indexOf(first);
  if (i < 0) throw new Invalid('Unknown minister.');
  return [...ministers.slice(i), ...ministers.slice(0, i)];
}
export type Bip = {
  draw?: Draw;
  boards: Board[];
  cards: Card[];
  counters?: Record<string, number>;
};
export class Invalid extends Error {}
function completionDay(value: unknown) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || !validDay(value))
    throw new Invalid('Enter a valid completion date.');
  return value;
}
function hoursWorked(value: unknown) {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Invalid('Hours must be zero or greater.');
  return value;
}
function field(value: unknown, max: number, optional = false) {
  if (
    typeof value !== 'string' ||
    (!optional && !value.trim()) ||
    value.length > max ||
    value.includes('\0')
  )
    throw new Invalid('Check required fields and text lengths.');
  return value.trim();
}
function choice<T extends string>(value: unknown, options: T[]): T {
  if (typeof value !== 'string' || !options.includes(value as T))
    throw new Invalid('Choose a valid option.');
  return value as T;
}
// Cards are stored newest first. Allocate in creation order under the workspace row lock.
export function assignReferences(data: Bip) {
  const counters = (data.counters ??= {});
  const byId = new Map(data.cards.map((c) => [c.id, c]));
  for (const level of levels) {
    for (let i = data.cards.length - 1; i >= 0; i--) {
      const c = data.cards[i];
      if (c.level !== level) continue;
      const parent = byId.get(c.parent);
      const prefix =
        level === levels[0] ? 'PPB' : parent?.reference + (level === levels[1] ? '_C' : '_V');
      if (c.reference?.startsWith(prefix)) continue;
      // A moved chapter carries its verses with it, retaining their verse numbers.
      const suffix = c.reference && level === levels[2] ? Number(c.reference.split('_V')[1]) : 0;
      const number = suffix || (counters[prefix] ?? 0) + 1;
      counters[prefix] = Math.max(counters[prefix] ?? 0, number);
      c.reference = prefix + String(number).padStart(level === levels[0] ? 4 : 2, '0');
    }
  }
}
export function updateBip(data: Bip, input: Record<string, unknown>, author: string) {
  if (!canUseBip(author)) throw new Invalid('Ministers only.');
  assignReferences(data);
  const board = data.boards.find((b) => b.id === input.board);
  const card = data.cards.find((c) => c.id === input.id);
  const missing = () => new Invalid('This item changed. Refresh the board and try again.');
  switch (input.action) {
    case 'spin':
      if ((data.draw?.id ?? '') !== input.previous)
        throw new Invalid('Another minister spun the wheel. Refresh to see the order.');
      data.draw = {
        first: choice(input.first, ministers),
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        by: author,
      };
      break;
    case 'board':
      data.boards.push({ id: crypto.randomUUID(), title: field(input.title, 100), notes: [] });
      break;
    case 'rename':
      if (!board || board.title !== input.previous) throw missing();
      board.title = field(input.title, 100);
      break;
    case 'note':
      if (!board) throw missing();
      board.notes.unshift({
        id: crypto.randomUUID(),
        author,
        body: field(input.body, 1500),
        color: choice(input.color, Object.keys(colors) as Note['color'][]),
      });
      break;
    case 'editIdea':
    case 'reviewed':
    case 'planned':
    case 'remove':
    case 'color': {
      const note = board?.notes.find((n) => n.id === input.id);
      if (!board || !note) throw missing();
      if (input.action === 'remove') board.notes = board.notes.filter((n) => n !== note);
      else if (input.action === 'editIdea') {
        if (note.body !== input.previous) throw missing();
        note.body = field(input.body, 1500);
      } else if (input.action === 'reviewed' || input.action === 'planned') {
        if (typeof input.value !== 'boolean') throw new Invalid('Choose a valid idea status.');
        note[input.action] = input.value;
      } else note.color = choice(input.color, Object.keys(colors) as Note['color'][]);
      break;
    }
    case 'comment':
      if (!card) throw missing();
      card.comments.push({ author, body: field(input.body, 2000), at: new Date().toISOString() });
      break;
    case 'status':
      if (!card || card.version !== input.version) throw missing();
      card.status = choice(input.status, stages);
      card.actualCompletion = card.status === 'Done' ? card.actualCompletion || churchDate() : '';
      card.version++;
      break;
    case 'save': {
      if (input.id !== '' && (!card || input.version !== card.version)) throw missing();
      const level = choice(input.level, levels);
      if (card && level !== card.level) throw new Invalid('Card level cannot change.');
      const parent = field(input.parent, 36, true);
      if (
        level === levels[0]
          ? parent !== ''
          : !data.cards.some(
              (c) => c.id === parent && c.level === levels[levels.indexOf(level) - 1],
            )
      )
        throw new Invalid('Select the parent card first.');
      if (!Array.isArray(input.checklist) || input.checklist.length > 100)
        throw new Invalid('Use up to 100 checklist items.');
      const checklist = input.checklist.map((item) => {
        if (typeof item?.done !== 'boolean') throw new Invalid('Invalid checklist item.');
        return { text: field(item.text, 250), done: item.done };
      });
      const status = choice(input.status, stages);
      const actualCompletion =
        status === 'Done'
          ? completionDay(input.actualCompletion ?? card?.actualCompletion) ||
            (card?.status === 'Done' ? '' : churchDate())
          : '';
      if (actualCompletion > churchDate())
        throw new Invalid('Actual completion cannot be in the future.');
      const values = {
        priority: choice(input.priority ?? card?.priority ?? 'Medium', priorities),
        plannedCompletion: completionDay(input.plannedCompletion ?? card?.plannedCompletion),
        actualCompletion,
        hours:
          level === levels[0]
            ? null
            : hoursWorked(input.hours === undefined ? card?.hours : input.hours),
        title: field(input.title, 140),
        level,
        parent,
        description: field(input.description, 5000, true),
        assignee: choice(input.assignee, ['', ...ministers]),
        status,
        checklist,
        version: (card?.version ?? 0) + 1,
      };
      if (card) {
        if (card.parent !== parent) delete card.reference;
        Object.assign(card, values);
      } else data.cards.unshift({ ...values, id: crypto.randomUUID(), comments: [] });
      assignReferences(data);
      break;
    }
    default:
      throw new Invalid('Unknown board action.');
  }
}
