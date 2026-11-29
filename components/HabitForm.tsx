'use client';
import { useEffect, useState } from 'react';
import { X, Clock3, Check } from 'lucide-react';
import { cardPeriod, submissionOpen } from '@/lib/cards';
import {
  cardIBlock,
  cardWasAbsent,
  displayBlockTime,
  fixedIBlock,
  logIBlock,
  readIBlock,
  wasOnTime,
} from '@/lib/card-blocks';
import IBlockPanel from './IBlockPanel';
import CardAttachment from './CardAttachment';
import StelliLightSchedule from './StelliLightSchedule';
import { attachmentRequirement } from '@/lib/upload-destinations';
type Props = {
  state: any;
  habit: string;
  title?: string;
  existing?: any;
  date: string;
  subject: string;
  question: any;
  onClose: () => void;
  onSaved: () => void;
  act: (data: any) => Promise<any>;
};
export default function HabitForm({
  habit,
  state,
  title,
  existing,
  date,
  subject,
  question,
  onClose,
  onSaved,
  act,
}: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [attachment, setAttachment] = useState(existing?.data?.attachmentId || ''),
    [uploading, setUploading] = useState(false),
    [unlock, setUnlock] = useState(false),
    [reason, setReason] = useState(''),
    [care, setCare] = useState(''),
    [noteMode, setNoteMode] = useState(
      existing?.data?.noteMode ||
        (existing?.data?.attachmentId && existing?.data?.digitalNotes !== true
          ? 'written'
          : 'digital'),
    ),
    [answerMode, setAnswerMode] = useState(
      existing?.data?.answerMode ||
        (existing?.data?.attachmentId && !existing?.data?.answer ? 'written' : 'digital'),
    ),
    [method, setMethod] = useState(existing?.data?.method || 'Cash'),
    [clock, setClock] = useState(new Date()),
    [rating, setRating] = useState(Number(existing?.data?.rating || 0));
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const period = cardPeriod(habit, date);
  const editable =
    submissionOpen(habit, period, clock, state.timezone) ||
    state.unlocks.some(
      (r: any) =>
        r.member_id === subject &&
        r.habit === habit &&
        r.period === period &&
        r.status === 'approved' &&
        Date.parse(r.expires_at) > Date.now(),
    );
  const d = existing?.data || {};
  const fixed = fixedIBlock(habit);
  const block = fixed
    ? null
    : ((existing?.status !== 'draft' ? logIBlock(d) : null) ??
      cardIBlock(state.iBlocks || [], habit, date) ??
      cardIBlock(state.iBlocks || [], habit, state.today));
  const timing = fixed?.targetEndTime && !d.targetEndTime ? undefined : wasOnTime(d);
  const requiredUpload = attachmentRequirement(habit, { noteMode, answerMode, method });
  const specialUpload = ['iNote', 'iSpeak', 'iTithes'].includes(habit);
  const uploadLabel =
    habit === 'iNote'
      ? 'Upload written iNote'
      : habit === 'iSpeak'
        ? 'Upload written answer'
        : 'Upload transaction screenshot';
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const draft =
      ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value === 'draft';
    const data: any = Object.fromEntries(new FormData(e.currentTarget));
    for (const k of ['morning', 'adhoc', 'evening', 'done']) data[k] = data[k] === 'on';
    if (data.completedOnTime) data.completedOnTime = data.completedOnTime === 'yes';
    else delete data.completedOnTime;
    if (block) {
      data.plannedTime = block.plannedTime;
      data.plannedDuration = block.duration;
    }
    if (attachment && (!specialUpload || requiredUpload)) data.attachmentId = attachment;
    if (habit === 'iNote') {
      data.noteMode = noteMode;
      data.digitalNotes = noteMode === 'digital';
      data.bup = new FormData(e.currentTarget).getAll('bup');
    }
    if (habit === 'iSpeak') data.answerMode = answerMode;
    const support = {
      kind: data.careKind,
      recipient: data.careRecipient,
      details: data.careDetails,
      category: data.careCategory,
      format: data.careFormat,
      level: data.careLevel,
    };
    Object.keys(data)
      .filter((k) => k.startsWith('care'))
      .forEach((k) => delete data[k]);
    try {
      if (!draft && requiredUpload && !data.attachmentId) throw Error(requiredUpload);
      if (!draft && !cardWasAbsent(habit, data)) {
        if (fixed) {
          if (typeof data.completedOnTime !== 'boolean')
            throw Error('Answer Yes or No for ' + habit + ' timing.');
        } else {
          if (!block) throw Error('Save your iBlock schedule before submitting.');
          if (
            !readIBlock(data.duration, block.plannedTime) ||
            typeof data.completedOnTime !== 'boolean'
          )
            throw Error('Enter actual minutes and answer Yes or No for timing.');
        }
      }
      await act({
        action: 'log',
        cardVersion: 2,
        habit,
        date,
        subject,
        version: existing?.version,
        draft,
        data,
      });
      if (!draft && support.kind) await act({ action: 'pastoralRequest', ...support });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal standard-stellicard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="habit-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <span className="eyebrow">YOUR STELLICARD · {date}</span>
            <h2 id="habit-heading">{title || habit}</h2>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </header>
        <StelliLightSchedule habit={habit} zone={state.timezone} />
        <IBlockPanel habit={habit} state={state} clock={clock} act={act} />
        <form onSubmit={submit}>
          <fieldset className="card-form-fields" disabled={!editable}>
            <div className="card-phase">
              <aside>iAct</aside>
              <div>
                <div className="ibal-label">
                  <span>2</span>
                  <strong>iAct</strong>
                  <p>Record what you completed</p>
                </div>
                {habit === 'iRead' && (
                  <>
                    <label>
                      Reading or devotional activity
                      <select name="type" defaultValue={d.type || ''} required>
                        <option value="">Choose activity</option>
                        {[
                          'Read the Bible',
                          'Listen to audio Bible',
                          'Review Sunday slides',
                          'Watch message recording',
                          'Approved spiritual literature',
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Devotional journal <span className="muted">· private</span>
                      <textarea
                        name="notes"
                        defaultValue={d.notes}
                        maxLength={12000}
                        placeholder="What stood out to you today?"
                      />
                    </label>
                  </>
                )}
                {habit === 'iPray' && (
                  <div className="prayer-options">
                    {[
                      ['morning', 'Morning prayer', 'Start the day in prayer'],
                      ['adhoc', 'Adhoc prayer', 'Meals, travel, and moments throughout the day'],
                      ['evening', 'Evening prayer', 'Reflect and give thanks'],
                    ].map(([key, name, sub]) => (
                      <label className="check-card" key={key}>
                        <input name={key} type="checkbox" defaultChecked={d[key]} />
                        <div>
                          <strong>{name}</strong>
                          <small>{sub}</small>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
                {habit === 'iPraise' && (
                  <label>
                    Worship attendance
                    <select name="attendance" defaultValue={d.attendance || ''} required>
                      <option value="">Choose attendance</option>
                      <option>Online</option>
                      <option>Onsite</option>
                      <option>Absent</option>
                    </select>
                  </label>
                )}
                {habit === 'iCare' && (
                  <>
                    <label>
                      Session format
                      <select name="format" defaultValue={d.format || 'Onsite'}>
                        <option>Onsite</option>
                        <option>Online</option>
                      </select>
                    </label>
                    <label>
                      Did you attend Care Group?
                      <select name="attendance" defaultValue={d.attendance || ''} required>
                        <option value="">Choose attendance</option>
                        <option>Yes</option>
                        <option>No</option>
                      </select>
                    </label>
                    <label>
                      Reason if absent
                      <select name="reason" defaultValue={d.reason || ''}>
                        <option value="">Not applicable</option>
                        <option>Sick</option>
                        <option>Work-related</option>
                        <option>Academic-related</option>
                        <option>Other</option>
                      </select>
                    </label>
                  </>
                )}
                {habit === 'iNote' && (
                  <>
                    <label>
                      iNote format
                      <select value={noteMode} onChange={(e) => setNoteMode(e.target.value)}>
                        <option value="digital">Digital</option>
                        <option value="written">Written</option>
                      </select>
                    </label>
                    <fieldset hidden={noteMode !== 'digital'} disabled={noteMode !== 'digital'}>
                      <fieldset>
                        <legend>BUP · Biblical Underlying Principle</legend>
                        {[
                          'Direct God',
                          'Direct Prophet',
                          'Written Prophet',
                          'Direct Jesus',
                          'Direct Disciples',
                          'Written Disciples',
                        ].map((name, i) => (
                          <label className="check-card" key={name}>
                            <input
                              name="bup"
                              value={name}
                              type="checkbox"
                              defaultChecked={d.bup?.includes(name)}
                            />
                            BUP{i + 1} · {name}
                          </label>
                        ))}
                      </fieldset>
                      <div className="form-grid">
                        {[
                          'Whole Context',
                          'Source',
                          'Receiver',
                          'Relation',
                          'Topic',
                          'Outline',
                          'Logic',
                          'Application',
                          'Observe',
                          'Insight',
                          'Connected Verse',
                          'Interpretation',
                        ].map((name, i) => (
                          <label key={name}>
                            BSF{i + 1} · {name}
                            <textarea
                              name={'bsf' + (i + 1)}
                              rows={2}
                              maxLength={2000}
                              defaultValue={d['bsf' + (i + 1)]}
                            />
                          </label>
                        ))}
                      </div>
                      <label>
                        Message notes
                        <textarea name="notes" rows={6} defaultValue={d.notes} maxLength={12000} />
                      </label>
                    </fieldset>
                  </>
                )}
                {habit === 'iSpeak' && (
                  <>
                    <p className="question">
                      {question?.text || 'A leader has not published this week’s question yet.'}
                    </p>
                    <label>
                      Answer format
                      <select value={answerMode} onChange={(e) => setAnswerMode(e.target.value)}>
                        <option value="digital">Digital</option>
                        <option value="written">Written</option>
                      </select>
                    </label>
                    <fieldset hidden={answerMode !== 'digital'} disabled={answerMode !== 'digital'}>
                      <label>
                        Your answer and reflection
                        <textarea
                          name="answer"
                          rows={6}
                          defaultValue={d.answer}
                          maxLength={12000}
                        />
                      </label>
                    </fieldset>
                  </>
                )}
                {habit === 'iTithes' && (
                  <>
                    <div className="form-grid">
                      {[
                        ['gift', 'Gift'],
                        ['offering', 'Offering'],
                        ['tithes', 'Tithes'],
                        ['bob', 'Breaking of Bread'],
                      ].map(([key, name]) => (
                        <label key={key}>
                          {name} (PHP)
                          <input
                            type="number"
                            name={key}
                            min="0"
                            step="0.01"
                            defaultValue={d[key] ?? '0'}
                            required
                          />
                        </label>
                      ))}
                    </div>
                    <label>
                      Reason if tithes are zero
                      <input
                        name="zeroReason"
                        defaultValue={d.zeroReason}
                        placeholder="For example, unemployed"
                      />
                    </label>
                    <label>
                      Breaking of Bread reason
                      <select name="bobReason" defaultValue={d.bobReason || ''}>
                        <option value="">None</option>
                        {[
                          'Medical',
                          'Academic',
                          'Internet Allowance',
                          'Travel Allowance',
                          'Crisis',
                          'Financial',
                          'Sharing',
                          'Food',
                          'Other',
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Remittance method
                      <select
                        name="method"
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                      >
                        {['Cash', 'E-Wallet', 'Bank Transfer', 'None'].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <p className="fine-print">
                      Net remittance = Gift + Offering + Tithes − Breaking of Bread. This records a
                      declaration; it does not transfer money.
                    </p>
                  </>
                )}
                {requiredUpload && (
                  <CardAttachment
                    habit={habit}
                    subject={subject}
                    disabled={busy || !editable}
                    attachment={attachment}
                    onChange={setAttachment}
                    onUploading={setUploading}
                    label={uploadLabel}
                    required
                    imageOnly={habit === 'iTithes'}
                  />
                )}
                {habit === 'iRate' && (
                  <>
                    <fieldset>
                      <legend>How are you this week?</legend>
                      <div className="rating-options">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <label key={n}>
                            <input
                              name="rating"
                              type="radio"
                              value={n}
                              defaultChecked={Number(d.rating) === n}
                              onChange={() => setRating(n)}
                              required
                            />
                            <span>
                              {['😞', '🙁', '😐', '🙂', '😄'][n - 1]} {n}
                            </span>
                          </label>
                        ))}
                      </div>
                      <small className="muted">
                        1 · Struggling &nbsp; 5 · Thriving. Assigned Care Servants can see this
                        rating.
                      </small>
                    </fieldset>
                    <div
                      className={
                        'pastoral-actions ' + (rating > 0 && rating <= 2 ? 'support-suggested' : '')
                      }
                    >
                      <h3>Reach out for support</h3>
                      {rating > 0 && rating <= 2 && (
                        <p>Your leaders are here for you. Choose any support you would like.</p>
                      )}
                      <input type="hidden" name="careKind" value={care} />
                      <div className="inline-actions">
                        {[
                          ['prayer', 'Ask for Prayer'],
                          ['counsel', 'Ask for Counseling'],
                          ['review', 'Ask for Review'],
                        ].map(([key, label]) => (
                          <button
                            type="button"
                            className={'button ' + (care === key ? 'primary' : 'secondary')}
                            key={key}
                            aria-pressed={care === key}
                            onClick={() => setCare(care === key ? '' : key)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {care && (
                        <>
                          <label>
                            Recipient{care === 'counsel' ? ' · confidential' : ''}
                            <select name="careRecipient" required={care === 'counsel'}>
                              <option value="">Assigned leaders</option>
                              {state.leaders.map((l: any) => (
                                <option key={l.id} value={l.id}>
                                  {l.name} · {l.pcm}
                                </option>
                              ))}
                            </select>
                          </label>
                          {care === 'prayer' && (
                            <label>
                              Prayer category
                              <select name="careCategory">
                                {[
                                  'Health / Healing',
                                  'Family / Relationships',
                                  'Work / Finances',
                                  'Spiritual Growth',
                                  'Thanksgiving',
                                  'Other',
                                ].map((x) => (
                                  <option key={x}>{x}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          {care === 'counsel' && (
                            <label>
                              Preferred format
                              <select name="careFormat">
                                <option>In-person</option>
                                <option>Online</option>
                              </select>
                            </label>
                          )}
                          {care === 'review' && (
                            <label>
                              Breaking of Bread level
                              <select name="careLevel">
                                <option value="member">Member · one-on-one</option>
                                <option value="group">Care Group</option>
                              </select>
                            </label>
                          )}
                          <label>
                            Request details
                            <textarea name="careDetails" maxLength={4000} />
                          </label>
                          <small>
                            Sent with your submitted weekly rating. Counseling details are visible
                            only to the recipient you select.
                          </small>
                        </>
                      )}
                    </div>
                    <label>
                      Anything you would like your leaders to know?
                      <textarea name="notes" defaultValue={d.notes} />
                    </label>
                  </>
                )}
                {habit === 'iShare' && (
                  <>
                    <label>
                      Monthly huddle attendance
                      <select name="attendance" defaultValue={d.attendance || 'No'}>
                        <option>Yes</option>
                        <option>No</option>
                      </select>
                    </label>
                    <label>
                      Sharing strategy
                      <textarea name="strategy" required defaultValue={d.strategy} />
                    </label>
                    <label>
                      Person or alias
                      <input name="sharee" defaultValue={d.sharee} />
                    </label>
                    <label>
                      Seeded names / aliases
                      <input name="seeded" defaultValue={d.seeded} />
                    </label>
                    <label>
                      Bearing fruit · names / aliases
                      <input name="bear" defaultValue={d.bear} />
                    </label>
                    <label>
                      Actions, results, learnings and support needed
                      <textarea name="results" defaultValue={d.results} />
                    </label>
                    <small className="muted">Use an alias when a full name is unnecessary.</small>
                  </>
                )}
                {![
                  'iRead',
                  'iPray',
                  'iPraise',
                  'iCare',
                  'iNote',
                  'iSpeak',
                  'iTithes',
                  'iRate',
                  'iShare',
                ].includes(habit) && (
                  <>
                    <label className="check-card">
                      <input type="checkbox" name="done" required defaultChecked={d.done} />
                      <strong>I completed this habit</strong>
                    </label>
                    <label>
                      Reflection
                      <textarea name="notes" defaultValue={d.notes} />
                    </label>
                  </>
                )}
              </div>
            </div>
            <div className="card-phase">
              <aside>iLog</aside>
              <div>
                <div className="ibal-label">
                  <span>3</span>
                  <strong>iLog</strong>
                  <p>Save your completion for this period</p>
                </div>
                <div className="form-grid">
                  {!fixed && (
                    <label>
                      iBlock A · Actual minutes
                      <input
                        name="duration"
                        type="number"
                        min={1}
                        max={1440}
                        step={1}
                        defaultValue={d.duration ?? ''}
                      />
                    </label>
                  )}
                  <label>
                    {fixed
                      ? 'iBlock A · ' + fixed.timingQuestion
                      : block
                        ? 'iBlock B · Did you start at ' + displayBlockTime(block.plannedTime) + '?'
                        : 'iBlock B · Timing'}
                    <select
                      name="completedOnTime"
                      disabled={!fixed && !block}
                      defaultValue={timing === undefined ? '' : timing ? 'yes' : 'no'}
                    >
                      <option value="">Choose Yes or No</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </label>
                </div>
                <label>
                  Additional iAct actions · one per line
                  <textarea
                    name="extraActions"
                    rows={2}
                    maxLength={1000}
                    defaultValue={d.extraActions}
                  />
                </label>
                <label>
                  Journal
                  <textarea name="journal" rows={3} maxLength={12000} defaultValue={d.journal} />
                </label>
                {!specialUpload && (
                  <CardAttachment
                    habit={habit}
                    subject={subject}
                    disabled={busy || !editable}
                    attachment={attachment}
                    onChange={setAttachment}
                    onUploading={setUploading}
                  />
                )}
                {existing && (
                  <p className="fine-print">
                    Correcting this entry creates a new revision and resets its verification.
                  </p>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="modal-actions">
                  <button
                    className="button secondary"
                    type="submit"
                    value="draft"
                    formNoValidate
                    disabled={busy || uploading}
                  >
                    Save draft
                  </button>
                  <button className="button primary" disabled={busy || uploading}>
                    <Check size={17} />
                    {busy ? 'Saving…' : 'Submit activity'}
                  </button>
                </div>
              </div>
            </div>
          </fieldset>
        </form>
        <div className="card-unlock-bar">
          <p className="fine-print">
            {editable ? 'Submission window open' : 'Locked / read-only'} · {period} ·{' '}
            {state.timezone}
          </p>
          <button className="text-button" onClick={() => setUnlock(!unlock)}>
            Request Unlock
          </button>
        </div>
        {unlock && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setBusy(true);
              try {
                await act({ action: 'requestUnlock', subject, habit, date, reason });
                setUnlock(false);
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Justification · at least 20 words
              <textarea
                required
                maxLength={4000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="button primary" disabled={busy}>
              Send unlock request
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
