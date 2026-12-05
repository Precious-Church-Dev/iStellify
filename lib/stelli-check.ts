import type { Membership, Person } from './domain.ts';

export const CHECK_ACTIVITIES = {
  care: ['iSpeak', 'iNote', 'iPraise', 'iRate', 'iCare'],
  share: ['iShare'],
  family: ['iRead', 'iPray'],
} as const;
export const CHECK_LABELS = {
  care: 'StelliCareCheck',
  share: 'StelliShareCheck',
  family: 'StelliFamCheck',
  tithes: 'StelliTithesCheck',
} as const;
export type CheckSection = keyof typeof CHECK_LABELS;
export type ActivitySection = keyof typeof CHECK_ACTIVITIES;

export function checkActivitySection(habit: string): ActivitySection | undefined {
  return (Object.keys(CHECK_ACTIVITIES) as ActivitySection[]).find((section) =>
    (CHECK_ACTIVITIES[section] as readonly string[]).includes(habit));
}

const scopedVerifiers = ['servant', 'captain', 'auditor'];
const hasScopedVerifier = (scope: Membership[]) =>
  scope.some((group) => group.roles.some((role) => scopedVerifiers.includes(role)));
export const churchAudit = (user: Person) => user.roles.includes('auditor');
const churchView = (user: Person) =>
  user.roles.some((role) => ['admin', 'pastor', 'auditor'].includes(role));
const leadsFamily = (group: Membership) => group.kind === 'family' && group.roles.includes('leader');

export function checkSections(user: Person, scope: Membership[]): CheckSection[] {
  if (churchView(user)) return ['care', 'share', 'family', 'tithes'];
  const sections: CheckSection[] = hasScopedVerifier(scope) ? ['care', 'share', 'family']
    : scope.some(leadsFamily) ? ['family'] : [];
  if (scope.some((group) => group.kind === 'finance' && group.roles.includes('auditor')))
    sections.push('tithes');
  return sections;
}

export function checkWorkSections(user: Person, scope: Membership[]): CheckSection[] {
  const sections: CheckSection[] = [];
  if (churchAudit(user) || scope.some((group) => group.kind === 'finance' && group.roles.includes('auditor')))
    sections.push('tithes');
  if (scope.some((group) => group.roles.includes('captain'))) sections.push('share');
  if (churchAudit(user) || hasScopedVerifier(scope)) sections.push('care', 'family');
  else if (scope.some(leadsFamily)) sections.push('family');
  return sections;
}

export function activityCheckAccess(
  user: Person, scope: Membership[], member: string, groups: Membership[], section: ActivitySection,
  elevatedShare: boolean,
) {
  const assigned = scope.filter((group) => groups.some((target) => target.group_id === group.group_id));
  const view = churchView(user) || hasScopedVerifier(assigned) ||
    (section === 'family' && assigned.some(leadsFamily));
  const captain = assigned.some((group) => group.roles.includes('captain'));
  const verify = user.id !== member && view && (section === 'share'
    ? captain || (elevatedShare && (churchAudit(user) || assigned.some((group) => group.roles.includes('auditor'))))
    : churchAudit(user) || hasScopedVerifier(assigned));
  const target = section === 'care' ? (groups.some((group) => group.roles.includes('servant')) ? 2 : 3)
    : section === 'share' ? (groups.some((group) => group.roles.includes('captain')) ? 1 : 2) : 1;
  const families = groups.filter((group) => group.kind === 'family');
  const family = (churchView(user) || hasScopedVerifier(assigned) ? families[0]
    : families.find((group) => assigned.some((item) => item.group_id === group.group_id && leadsFamily(item))));
  return { view, verify, target, family };
}
