import { hasExplicitTithesScope, isChurchTithesAuditor, type Membership, type Person } from './domain.ts';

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

export type CheckGroup = Pick<Membership, 'group_id' | 'kind' | 'code' | 'name'>;

export function checkOversight(user: Person) {
  return user.roles.some((role) => role === 'admin' || role === 'pastor');
}
export const groupAuditor = (group: Membership) => group.kind === 'finance' && group.roles.includes('auditor');
const servesGroup = (group: Membership) => group.kind === 'care' && group.roles.includes('servant');
const captainsGroup = (group: Membership) => group.kind === 'share' && group.roles.includes('captain');
const leadsFamily = (group: Membership) => group.kind === 'family' && group.roles.includes('leader');
const assignedVerifier = (group: Membership) => servesGroup(group) || captainsGroup(group) || group.roles.includes('auditor');

export function assignedCheckGroups(scope: Membership[], section: CheckSection) {
  const explicitTithesScope = hasExplicitTithesScope(scope);
  return scope.filter((group) => section === 'tithes' ? groupAuditor(group) &&
    (!explicitTithesScope || group.roles.includes('groupAuditor')) :
    section === 'care' ? servesGroup(group) :
      assignedVerifier(group) || (section === 'family' && leadsFamily(group)));
}

export function checkSections(user: Person, scope: Membership[]): CheckSection[] {
  return (['care', 'share', 'family', 'tithes'] as const)
    .filter((section) => checkOversight(user) || assignedCheckGroups(scope, section).length > 0);
}

export function inActivityGroup(group: CheckGroup, section: ActivitySection, recorded: string[]) {
  const recordingKind = section === 'share' ? 'share' : 'care';
  return group.kind !== recordingKind || recorded.includes(group.group_id);
}

export function tithesStage(user: Person, scope: Membership[], group: string): 'group' | 'church' | null {
  if (!assignedCheckGroups(scope, 'tithes').some((item) => item.group_id === group)) return null;
  return isChurchTithesAuditor(user, scope) ? 'church' : 'group';
}

export function activityCheckAccess(
  user: Person, scope: Membership[], member: string, groups: Membership[], section: ActivitySection,
  group: CheckGroup, elevatedShare: boolean,
) {
  const membership = groups.find((item) => item.group_id === group.group_id);
  const assignment = assignedCheckGroups(scope, section).find((item) => item.group_id === group.group_id);
  const view = Boolean(membership && (assignment || checkOversight(user)));
  const verify = Boolean(view && user.id !== member && assignment && (section === 'share'
    ? captainsGroup(assignment) || (elevatedShare && assignment.roles.includes('auditor'))
    : assignedVerifier(assignment)));
  const target = section === 'care' ? (membership && servesGroup(membership) ? 2 : 3)
    : section === 'share' ? (membership && captainsGroup(membership) ? 1 : 2) : 1;
  const family = group.kind === 'family' ? membership : groups.find((item) => item.kind === 'family');
  return { view, verify, target, family };
}
