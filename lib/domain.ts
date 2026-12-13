import { SERVANT_VERIFIED_CARDS, isFcgCareGroup } from './prd223.ts';

export type Person = {
  id: string;
  pcm: string;
  name: string;
  nickname: string;
  tag: string;
  roles: string[];
  active: boolean;
  spiritual_state?: string;
  password_change_required?: boolean;
};
export type Membership = {
  group_id: string;
  roles: string[];
  kind: string;
  code: string;
  name: string;
};
export const DAILY = ['iRead', 'iPray'];
export const WEEKLY = ['iPraise', 'iNote', 'iCare', 'iSpeak', 'iTithes', 'iRate'];
export const MONTHLY = ['iShare'];
export const hashableHabits = [...DAILY, ...WEEKLY, ...MONTHLY];
export function churchDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
export function periodFor(habit: string, day: string, frequency?: string) {
  const f =
    frequency || (DAILY.includes(habit) ? 'daily' : MONTHLY.includes(habit) ? 'monthly' : 'weekly');
  return f === 'daily' ? day : f === 'monthly' ? day.slice(0, 7) : weekStart(day);
}
export function lockEnd(day: string, frequency: string) {
  const d = new Date(`${day}T12:00:00Z`);
  if (frequency === 'daily') d.setUTCDate(d.getUTCDate() + 6 - d.getUTCDay());
  else if (frequency === 'weekly') d.setUTCMonth(d.getUTCMonth() + 1, 0);
  else d.setUTCMonth(Math.floor(d.getUTCMonth() / 3) * 3 + 3, 0);
  return d.toISOString().slice(0, 10);
}
export function cents(value: unknown): number {
  const text = String(value ?? '0');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text))
    throw new Error('Use a nonnegative amount with at most two decimal places.');
  const [a, b = ''] = text.split('.');
  return Number(a) * 100 + Number(b.padEnd(2, '0'));
}
export function tithe(data: Record<string, unknown>) {
  const gift = cents(data.gift),
    offering = cents(data.offering),
    tithes = cents(data.tithes),
    bob = cents(data.bob);
  if (bob > gift + offering + tithes)
    throw new Error('Breaking of Bread cannot exceed Gift + Offering + Tithes.');
  if (!tithes && !String(data.zeroReason ?? '').trim())
    throw new Error('Please provide a reason for zero tithes.');
  if (bob && !data.bobReason) throw new Error('Please provide a Breaking of Bread reason.');
  const net = gift + offering + tithes - bob;
  if (net && !['Cash', 'E-Wallet', 'Bank Transfer'].includes(String(data.method)))
    throw new Error('Select the remittance method.');
  return { gift, offering, tithes, bob, net };
}
export type ReviewStage = 'leader' | 'groupAuditor' | 'churchAuditor';

function financeCareCode(code: string) {
  return /^(?:(?:care|finance):)?(FCG\d+|HISKIDS)$/i.exec(code.trim())?.[1].toUpperCase();
}

export function hasExplicitTithesScope(scope: Membership[]) {
  return scope.some((group) => group.kind === 'finance' && group.roles.includes('groupAuditor'));
}

export function isChurchTithesAuditor(user: Pick<Person, 'roles'>, scope: Membership[]) {
  return user.roles.includes('auditor') && !hasExplicitTithesScope(scope);
}

function isLegacyGroupAuditor(user: Pick<Person, 'roles'>, group: Membership) {
  return group.kind === 'finance' && (group.roles.includes('groupAuditor') ||
    (group.roles.includes('auditor') && !user.roles.includes('auditor')));
}

export function hasGroupTithesAudit(user: Pick<Person, 'roles'>, scope: Membership[]) {
  return scope.some((group) => (group.kind === 'care' && group.roles.includes('auditor')) ||
    (isLegacyGroupAuditor(user, group) && Boolean(financeCareCode(group.code))));
}

export function canAuditCareTithes(user: Pick<Person, 'roles'>, scope: Membership[], groupId?: string | null, code?: string | null) {
  if (!groupId) return false;
  const careCode = code ? financeCareCode(code) : undefined;
  if (hasExplicitTithesScope(scope)) return Boolean(careCode && scope.some((group) =>
    group.kind === 'finance' && group.roles.includes('groupAuditor') && financeCareCode(group.code) === careCode));
  return scope.some((group) => (group.kind === 'care' && group.group_id === groupId && group.roles.includes('auditor')) ||
    (careCode && isLegacyGroupAuditor(user, group) && financeCareCode(group.code) === careCode));
}
export function reviewStages(
  user: Person,
  scope: Membership[],
  log: { member_id: string; habit: string; group_ids: string[]; care_tithe_group_id?: string | null; care_tithe_group_code?: string | null },
): ReviewStage[] {
  if (!WEEKLY.concat(MONTHLY).includes(log.habit)) return [];
  const own = user.id === log.member_id;
  const admin = user.roles.includes('admin');
  const assigned = scope.filter((s) => log.group_ids.includes(s.group_id));
  if (log.habit === 'iTithes') {
    const stages: ReviewStage[] = [];
    const assignedFinance = assigned.some((s) => s.kind === 'finance' && s.roles.includes('auditor'));
    const assignedCare = canAuditCareTithes(user, scope, log.care_tithe_group_id, log.care_tithe_group_code);
    const legacyGroup = !log.care_tithe_group_id && assigned.some((group) => hasExplicitTithesScope(scope)
      ? group.kind === 'finance' && group.roles.includes('groupAuditor') : isLegacyGroupAuditor(user, group));
    if (own) {
      const careCode = log.care_tithe_group_code ? financeCareCode(log.care_tithe_group_code) : undefined;
      const ownChurchGroup = isChurchTithesAuditor(user, scope) && Boolean(log.care_tithe_group_id && careCode) &&
        scope.some((group) => group.kind === 'finance' && group.roles.includes('ownTithesAuditor') &&
          financeCareCode(group.code) === careCode);
      return assignedCare || legacyGroup || ownChurchGroup ? ['groupAuditor'] : [];
    }
    if (admin || assignedCare || legacyGroup)
      stages.push('groupAuditor');
    if (admin || ((assignedFinance || log.care_tithe_group_id) && isChurchTithesAuditor(user, scope)))
      stages.push('churchAuditor');
    return stages;
  }
  if (own) return [];
  if (SERVANT_VERIFIED_CARDS.includes(log.habit))
    return assigned.some((s) => isFcgCareGroup(s) && s.roles.includes('servant')) ? ['leader'] : [];
  return admin ||
    user.roles.includes('pastor') ||
    assigned.some((s) => s.roles.some((r) => ['servant', 'captain'].includes(r)))
    ? ['leader']
    : [];
}
export function canReview(
  user: Person,
  scope: Membership[],
  log: Parameters<typeof reviewStages>[2],
) {
  return reviewStages(user, scope, log).length > 0;
}
export function canFinance(
  user: Person,
  scope: Membership[],
  log: { member_id: string; group_ids: string[]; care_tithe_group_id?: string | null; care_tithe_group_code?: string | null },
) {
  return (
    user.id === log.member_id ||
    user.roles.includes('admin') || user.roles.includes('pastor') ||
    Boolean(log.care_tithe_group_id && isChurchTithesAuditor(user, scope)) ||
    canAuditCareTithes(user, scope, log.care_tithe_group_id, log.care_tithe_group_code) ||
    (!log.care_tithe_group_id && scope.some((s) => s.kind === 'finance' && s.roles.includes(hasExplicitTithesScope(scope) ? 'groupAuditor' : 'auditor') && log.group_ids.includes(s.group_id)))
  );
}
export function isAdmin(u: Person) {
  return u.roles.includes('admin');
}
export function validDay(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value
  );
}
