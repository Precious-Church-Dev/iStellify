import {
  LIGHT_SCHEDULE,
  REVIEW_STAGE_LABELS,
  lightScheduleDescription,
  reviewScheduleDescription,
} from '@/lib/cards';
import type { ReviewStage } from '@/lib/domain';

export default function StelliLightSchedule({
  habit,
  zone,
  automaticReview = false,
  temporaryUnlock = false,
}: {
  habit: string;
  zone: string;
  automaticReview?: boolean;
  temporaryUnlock?: boolean;
}) {
  const member = lightScheduleDescription(habit);
  if (!member) return null;
  const stages = Object.keys(automaticReview ? {} : LIGHT_SCHEDULE[habit]?.review ?? {}) as ReviewStage[];
  return (
    <div className="fine-print">
      {temporaryUnlock && <p><strong>Member submissions and corrections are open through December 5, Taipei time.</strong></p>}
      <p>
        <strong>Member iAct</strong> · {member.window} · Lock {member.lock}
      </p>
      {stages.length ? (
        stages.map((stage) => {
          const schedule = reviewScheduleDescription(habit, stage)!;
          return (
            <p key={stage}>
              <strong>{REVIEW_STAGE_LABELS[stage]} StelliCheck</strong> · {schedule.window} ·{' '}
              {schedule.lock === 'No scheduled lock' ? schedule.lock : 'Lock ' + schedule.lock}
            </p>
          );
        })
      ) : (
        <p>Automatically verified · StelliCheck is unavailable.</p>
      )}
      <p>Times use the member’s time zone ({zone}).</p>
    </div>
  );
}
