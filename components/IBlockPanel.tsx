'use client';

import { cardChangeOpen } from '@/lib/card-update-policy';
import { useState } from 'react';
import { Clock3 } from 'lucide-react';
import {
  cardIBlock,
  displayIBlock,
  displayBlockTime,
  fixedIBlock,
  iBlockUnlockHabit,
  type CommitmentBlock,
} from '@/lib/card-blocks';
import { localClock } from '@/lib/cards';

export default function IBlockPanel({
  habit,
  state,
  clock,
  act,
  commitment,
}: {
  habit: string;
  state: any;
  clock: Date;
  act: (data: any) => Promise<any>;
  commitment?: CommitmentBlock;
}) {
  const [request, setRequest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [timingChoice, setTimingChoice] = useState<'fixed' | 'range' | null>(null);
  const fixed = fixedIBlock(habit);
  if (fixed) {
    return (
      <div className="card-phase">
        <aside>
          <Clock3 size={17} />
          iBlock
        </aside>
        <div>
          <div className="form-grid">
            <div>
              <div className="fine-print">iBlock A · Timing</div>
              <strong>{fixed.timingLabel}</strong>
            </div>
            <div>
              <div className="fine-print">iBlock B · Duration</div>
              <strong>No set duration</strong>
            </div>
            {fixed.targetEndTime && (
              <div>
                <div className="fine-print">Target end</div>
                <strong>{displayBlockTime(fixed.targetEndTime)}</strong>
              </div>
            )}
          </div>
          <p className="fine-print">iBlock locked</p>
        </div>
      </div>
    );
  }
  const day = localClock(clock, state.timezone).day;
  const block = cardIBlock(state.iBlocks || [], habit, day, commitment);
  const timingMode = timingChoice ?? (block?.windowMinutes ? 'range' : 'fixed');
  const requests = state.unlocks.filter(
    (item: any) => item.member_id === state.subject.id && item.habit === iBlockUnlockHabit(habit),
  );
  const approved = requests.some(
    (item: any) => item.status === 'approved' && Date.parse(item.expires_at) > clock.getTime(),
  );
  const pending = requests.some((item: any) => item.status === 'pending');
  const editable = !block || approved || cardChangeOpen(state.cardGrants, commitment ? 'life' : 'light', clock, state.timezone);

  async function submit(event: React.FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      await act({ action, subject: state.subject.id, habit, ...values });
      if (action === 'saveIBlock') setTimingChoice(null);
      setRequest(false);
      setNotice(action === 'saveIBlock' ? 'iBlock saved.' : 'Schedule unlock requested.');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-phase">
      <aside>
        <Clock3 size={17} />
        iBlock
      </aside>
      <div>
        <form
          key={block ? [block.duration, block.plannedTime, block.plannedDay, block.windowMinutes].join('/') : 'initial'}
          onSubmit={(event) => submit(event, 'saveIBlock')}
        >
          <div className="form-grid">
            {habit === 'iTithes' && (
              <label>Scheduled submission day
                <select name="plannedDay" defaultValue={block?.plannedDay ?? 'Sunday'} disabled={!editable || busy}>
                  <option>Saturday</option><option>Sunday</option>
                </select>
                <small>Sunday completion target is 7:00 AM.</small>
              </label>
            )}
            <label>
              iBlock A · Planned minutes
              <input
                name="duration"
                type="number"
                min={1}
                max={1440}
                step={1}
                required
                defaultValue={block?.duration ?? commitment?.duration ?? 15}
                disabled={!editable || busy}
              />
            </label>
            <label>iBlock B · Schedule type
              <select name="timingMode" value={timingMode} disabled={!editable || busy}
                onChange={(event) => setTimingChoice(event.target.value as 'fixed' | 'range')}>
                <option value="fixed">Fixed time</option>
                <option value="range">Time range</option>
              </select>
            </label>
            <label>
              {timingMode === 'range' ? 'Window start time' : habit === 'iTithes' ? 'Scheduled submission time' : 'Scheduled start time'}
              <input
                name="plannedTime"
                type="time"
                required
                defaultValue={block?.plannedTime ?? (habit === 'iTithes' ? '07:00' : '')}
                disabled={!editable || busy}
              />
            </label>
            {timingMode === 'range' && <label>Window length (minutes)
              <input name="windowMinutes" type="number" min={1} max={1439} step={1} required
                defaultValue={block?.windowMinutes ?? 240} disabled={!editable || busy} />
              <small>240 minutes is 4 hours. The window must end before midnight.</small>
            </label>}
          </div>
          {block?.windowMinutes && <p className="fine-print">Saved completion window {displayIBlock(block)}.</p>}
          <p className="fine-print">
            Edit on Sundays from 1:00 to 3:00 PM ({state.timezone}). Your schedule carries over each
            week.
          </p>
          {editable && (
            <button type="submit" className="button secondary" disabled={busy}>
              Save iBlock
            </button>
          )}
        </form>
        {!editable && (
          <div className="inline-actions">
            <span className="fine-print">
              {pending ? 'Unlock request pending' : 'iBlock locked'}
            </span>
            {!pending && (
              <button type="button" className="text-button" onClick={() => setRequest(!request)}>
                Request schedule unlock
              </button>
            )}
          </div>
        )}
        {request && !editable && !pending && (
          <form className="unlock-form" onSubmit={(event) => submit(event, 'requestIBlockUnlock')}>
            <label>
              Why does your iBlock need to change?
              <textarea name="reason" rows={3} maxLength={4000} required />
            </label>
            <button type="submit" className="button primary" disabled={busy}>
              Send schedule unlock request
            </button>
          </form>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="success" role="status">
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}
