'use client';
import Image from 'next/image';
import { cardEntryChangeOpen, cardLogOpen } from '@/lib/card-update-policy';
import { cardAttachmentIds } from '@/lib/card-attachments';
import { useEffect, useState } from 'react';
import { X, Clock3, Check } from 'lucide-react';
import { huddleRelease, huddleAttendance, huddleReasons } from '@/lib/ishare';
import { lastSunday, localClock, cardPeriod, hasTemporaryLightAccess } from '@/lib/cards';
import {
  cardIBlock,
  cardWasAbsent,
  completionInIBlock,
  displayBlockTime,
  displayIBlock,
  fixedIBlock,
  iBlockCompletionDay,
  logIBlock,
  readIBlock,
  timingQuestion,
  wasOnTime,
} from '@/lib/card-blocks';
import IBlockPanel from './IBlockPanel';
import CardAttachment from './CardAttachment';
import { ShareWeek, Timing } from './ShareWeek';
import StelliLightSchedule from './StelliLightSchedule';
import { acceptsAttachment, attachmentRequirement } from '@/lib/upload-destinations';
import { cents } from '@/lib/domain';
import {
  BSM_FIELDS, PRAISE_ABSENCE_REASONS, PRAISE_ATTENDANCE, SERVANT_VERIFIED_CARDS, isFcgCareGroup,
} from '@/lib/prd223';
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
    [attachments, setAttachments] = useState(() => cardAttachmentIds(existing?.data)),
    [uploading, setUploading] = useState(false),
    [unlock, setUnlock] = useState(false),
    [reason, setReason] = useState(''),
    [care, setCare] = useState(''),
    [attendance, setAttendance] = useState(existing?.data?.attendance || ''),
    [onTime, setOnTime] = useState(() => {
      const value = wasOnTime(existing?.data || {});
      return value === undefined ? '' : value ? 'yes' : 'no';
    }),
    [noteMode, setNoteMode] = useState(
      (state.digitalINote || existing?.status !== 'draft' && existing?.data) &&
        (existing?.data?.noteMode === 'digital' || existing?.data?.digitalNotes === true ||
          (!existing?.data?.noteMode && !cardAttachmentIds(existing?.data).length && (
            existing?.data?.notes || BSM_FIELDS.some((field) => existing?.data?.[field.legacy])
          )))
        ? 'digital'
        : 'written',
    ),
    [answerMode, setAnswerMode] = useState(
      existing?.data?.answerMode || (habit === 'iShare' && existing?.data?.reflection ? 'digital' : '') ||
        (cardAttachmentIds(existing?.data).length && !existing?.data?.answer ? 'written' : 'digital'),
    ),
    [method, setMethod] = useState(existing?.data?.method || 'Cash'),
    [titheAmounts, setTitheAmounts] = useState<Record<string, string>>({
      gift: existing?.data?.gift ?? '0',
      offering: existing?.data?.offering ?? '0',
      tithes: existing?.data?.tithes ?? '0',
      bob: existing?.data?.bob ?? '0',
    }),
    [clock, setClock] = useState(new Date()),
    [rating, setRating] = useState(Number(existing?.data?.rating || 0));
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const period = cardPeriod(habit, date);
  const titheCorrection = habit === 'iTithes' && existing?.care_tithe_group_id &&
    existing.status === 'flagged';
  const editable =
    titheCorrection ||
    cardLogOpen(state.cardGrants, 'light', habit, date, clock, state.timezone) ||
    state.unlocks.some(
      (r: any) =>
        r.member_id === subject &&
        r.habit === habit &&
        r.period === period &&
        r.status === 'approved' &&
        Date.parse(r.expires_at) > Date.now(),
    );
  const d = existing?.data || {};
  const [absenceReason, setAbsenceReason] = useState(d.reason || '');
  const [reflection, setReflection] = useState(d.reflection || '');
  const huddleDay = habit === 'iShare' ? lastSunday(period) : '';
  const beforeHuddle = habit === 'iShare' && localClock(clock, state.timezone).day < huddleDay;
  const posted = (!editable && d.huddleQuestion) || state.huddleQuestion;
  const [weekDirty,setWeekDirty]=useState(false)
  const [answered,setAnswered]=useState(d.answered || (d.reflection || attachments.length?'Yes':''))
  const [times,setTimes]=useState<Record<string,string>>(d)
  function timeField(key:string,label:string){
    return <label>{label}<input type="number" min="1" max="1440" required name={key} value={times[key]??''} onChange={e=>setTimes({...times,[key]:e.target.value})}/></label>
  }
  const fixed = fixedIBlock(habit, attendance);
  const block = fixed
    ? null
    : ((existing?.status !== 'draft' ? logIBlock(d) : null) ??
      cardIBlock(state.iBlocks || [], habit, date) ??
      cardIBlock(state.iBlocks || [], habit, state.today));
  const completionQuestion = timingQuestion(habit, attendance);
  const [actualCompletionTime, setActualCompletionTime] = useState(existing?.data?.actualCompletionTime || '');
  const completionResult = block && completionInIBlock(block, actualCompletionTime);
  const canAttach = acceptsAttachment(habit) &&
    (!['iNote', 'iSpeak'].includes(habit) || Boolean(attachmentRequirement(habit, { noteMode, answerMode })));
  const requiredUpload = attachmentRequirement(habit, { noteMode, answerMode, method });
  const uploadLabel =
    habit === 'iNote'
      ? 'Upload written iNote'
      : habit === 'iSpeak'
        ? 'Upload written answer'
        : habit === 'iTithes' ? (requiredUpload ? 'Upload transaction screenshot (required)' : 'Upload transaction evidence (optional)') : undefined;
  let grandTotal: number | undefined;
  if (habit === 'iTithes') {
    try {
      grandTotal = cents(titheAmounts.gift) + cents(titheAmounts.offering) +
        cents(titheAmounts.tithes) - cents(titheAmounts.bob);
    } catch {}
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(weekDirty && !confirm("Saving the monthly card closes iShare. Discard unsaved weekly changes?")) return;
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
      data.plannedWindowMinutes = block.windowMinutes ?? null;
    }
    if (canAttach) data.attachmentIds = attachments;
    if (habit === 'iNote') {
      data.noteMode = noteMode;
      data.digitalNotes = noteMode === 'digital';
    }
    if (habit === 'iSpeak') data.answerMode = answerMode;
    if (habit === 'iShare') {
      delete data.plannedDuration; delete data.plannedTime; delete data.plannedWindowMinutes;
      data.questionVersion = posted?.publishedAt;
      if (posted && answered==='Yes') data.answerMode = answerMode;
      if (!posted || answered!=='Yes' || answerMode !== 'written') delete data.attachmentIds;
    }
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
    if (habit === 'iRate' && ['prayer', 'counsel'].includes(support.kind)) data.supportRequested = support.kind;
    try {
      if (!draft && requiredUpload && !cardAttachmentIds(data).length) throw Error(requiredUpload);
      if (habit !== 'iShare' && !draft && !cardWasAbsent(habit, data)) {
        if (fixed) {
          if (typeof data.completedOnTime !== 'boolean')
            throw Error('Answer Yes or No for ' + habit + ' timing.');
        } else {
          if (!block) throw Error('Save your iBlock schedule before submitting.');
          if (!readIBlock(data.duration, block.plannedTime)) throw Error('Enter actual minutes.');
          if (block.windowMinutes && completionInIBlock(block, data.actualCompletionTime) === undefined)
            throw Error('Enter the actual completion time.');
          if (!block.windowMinutes && typeof data.completedOnTime !== 'boolean')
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
        {habit==='iShare'?<>
          <ShareWeek onDirty={setWeekDirty} key={subject+period} records={state.shareWeeks||[]} goal={state.shareGoal} subject={subject} act={act} date={date} today={state.today}/>
          <h3>Section 2 · Monthly Sharing Huddle</h3>
          <p>{period} · {existing?.status || 'Not started'}</p>
        </>:<StelliLightSchedule habit={habit} zone={state.timezone}
          temporaryUnlock={hasTemporaryLightAccess(habit, date, clock, state.timezone)}
          automaticReview={SERVANT_VERIFIED_CARDS.includes(habit) && !state.scope.some(isFcgCareGroup)} />}
        {habit === 'iPraise' && <figure className="panel stelli-reference">
          <figcaption><strong>StelliSeen</strong><p>Make sure that you are visible during online worship for iPraise Verification by Servants.</p></figcaption>
          <Image src="/assets/StelliSeen.jpeg" width={1376} height={768}
            alt="Online worship examples showing clear framing and lighting compared with cropped or backlit participants." />
        </figure>}
        {habit!=='iShare' && <IBlockPanel habit={habit} state={state} clock={clock} act={act} />}
        <form onSubmit={submit}>
          {existing?.correction_feedback && (
            <p className="review-answer"><strong>Auditor feedback</strong> {existing.correction_feedback}</p>
          )}
          <fieldset className="card-form-fields" disabled={!editable}>
            {habit === 'iShare' ? <>
              <section className="card-phase"><aside>iBlock 2</aside><div>
                <h3>Plan your time</h3>
                {timeField('reflectionPlan','Question and reflection · planned minutes')}
                {timeField('sessionPlan','Huddle session · planned minutes')}
              </div></section>
              <section className="card-phase" aria-label="iAct 2 · Sharing Huddle Question">
                <aside>iAct 2</aside>
                <div>
                  <h3>Sharing Huddle Question</h3>
                  <p className="muted">Question opens Saturday, {huddleRelease(period)} (Manila time). No sharing attempt required.</p>
                      {posted ? <>
                        <p className="question">{posted.text}</p>
                        <label>Did you answer the question?<select required name="answered" value={answered} disabled={uploading} onChange={e=>setAnswered(e.target.value)}><option value="">Choose Yes or No</option><option>Yes</option><option>No</option></select></label>
                        {answered==='Yes'&&<><label>Reflection format
                          <select value={answerMode} disabled={uploading} onChange={e => setAnswerMode(e.target.value)}>
                            <option value="digital">Digital answer</option>
                            <option value="written">Written answer (picture)</option>
                          </select>
                        </label>
                        {answerMode === 'digital' ? <label>Reflection
                          <textarea rows={5} name="reflection" maxLength={12000} value={reflection}
                            onChange={e => setReflection(e.target.value)} required />
                        </label> : <CardAttachment habit={habit} subject={subject} disabled={busy || !editable}
                          attachments={attachments} onChange={setAttachments} onUploading={setUploading}
                          label="Upload a picture of your written reflection" required />}</>}
                      </> : <p className="muted">This month’s question is not available yet. Reopen the card after publication.</p>}
                </div>
              </section>
            </> : <div className="card-phase">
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
                  <>
                    <label>
                      Worship attendance
                      <select name="attendance" value={attendance} required onChange={(event) => {
                        setAttendance(event.target.value);
                        setOnTime('');
                      }}>
                        <option value="">Choose attendance</option>
                        {PRAISE_ATTENDANCE.map((item) => (
                          <option key={item} value={item}>{item === 'ODOW' ? 'ODOW (Online During Onsite Worship)' : item}</option>
                        ))}
                      </select>
                    </label>
                    {attendance === 'Absent' && <label>
                      Reason for missing worship
                      <select name="reason" defaultValue={d.reason || ''} required>
                        <option value="">Choose reason</option>
                        {PRAISE_ABSENCE_REASONS.map((item) => <option key={item}>{item}</option>)}
                      </select>
                    </label>}
                  </>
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
                      <select name="attendance" value={attendance} required
                        onChange={(event) => setAttendance(event.target.value)}>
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
                        <option value="written">Written</option>
                        {(state.digitalINote || noteMode === 'digital') && (
                          <option value="digital" disabled={!state.digitalINote}>Digital</option>
                        )}
                      </select>
                    </label>
                    <fieldset hidden={noteMode !== 'digital'} disabled={noteMode !== 'digital'}>
                      <div className="form-grid">
                        {BSM_FIELDS.map(({ label, legacy }, i) => (
                          <label key={label}>
                            BSM {i + 1} · {label}
                            <textarea
                              name={'bsm' + (i + 1)}
                              rows={2}
                              maxLength={2000}
                              defaultValue={d['bsm' + (i + 1)] ?? d[legacy]}
                            />
                          </label>
                        ))}
                      </div>
                      {!editable && !d.bsm1 && d.notes && (
                        <label>Previous message notes <textarea rows={4} defaultValue={d.notes} readOnly /></label>
                      )}
                    </fieldset>
                  </>
                )}
                {habit === 'iSpeak' && (
                  <>
                    <p className="question">
                      {(!editable && d.question?.text) || question?.text || 'An admin has not published this week’s question yet.'}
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
                            value={titheAmounts[key]}
                            onChange={(event) => setTitheAmounts({
                              ...titheAmounts, [key]: event.target.value,
                            })}
                            required
                          />
                        </label>
                      ))}
                    </div>
                    <label>
                      Reason if tithes are zero
                      <input
                        name="zeroReason"
                        required={Number(titheAmounts.tithes) === 0}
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
                    <p>Grand Total · {grandTotal === undefined ? '—' :
                      new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(grandTotal / 100)}</p>
                  </>
                )}
                {canAttach && habit !== 'iShare' && (
                  <CardAttachment
                    habit={habit}
                    subject={subject}
                    disabled={busy || !editable}
                    attachments={attachments}
                    onChange={setAttachments}
                    onUploading={setUploading}
                    label={uploadLabel}
                    required={Boolean(requiredUpload)}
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
                          ['prayer', 'Request Prayer'],
                          ['counsel', 'Request Counselling'],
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
            </div>}
            <div className="card-phase">
              <aside>{habit==='iShare'?'iLog 2':'iLog'}</aside>
              <div>
                <div className="ibal-label">
                  <span>3</span>
                  <strong>{habit==='iShare'?'iLog 2':'iLog'}</strong>
                  <p>Save your completion for this period</p>
                </div>
                {habit === 'iShare' && <fieldset>
                  <legend>Sharing Huddle · Last Sunday ({huddleDay})</legend>
                  {posted&&answered==='Yes'&&<>
                    {timeField('reflectionMinutes','Actual minutes spent answering')}
                    <Timing plan={times.reflectionPlan} minutes={times.reflectionMinutes} done/>
                  </>}
                  {beforeHuddle && <p>Save your work as a draft. Record attendance and submit on {huddleDay}.</p>}
                  <label>Attendance
                    <select name="attendance" required disabled={beforeHuddle}
                      value={attendance} onChange={e => setAttendance(e.target.value)}>
                      <option value="">Choose attendance</option>
                      {['Yes','No'].includes(attendance) && <option disabled value={attendance}>Previous response · {attendance}</option>}
                      {huddleAttendance.map(item => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                  {!beforeHuddle&&huddleAttendance.slice(0,2).includes(attendance)&&<>
                    {timeField('sessionMinutes','Actual minutes attending the huddle')}
                    <Timing plan={times.sessionPlan} minutes={times.sessionMinutes} done/>
                  </>}
                  {attendance === 'Absent' && <>
                    <label>Reason for absence
                      <select name="reason" value={absenceReason} required onChange={e => setAbsenceReason(e.target.value)}>
                        <option value="">Choose a reason</option>
                        {huddleReasons.map(item => <option key={item}>{item}</option>)}
                      </select>
                    </label>
                    {absenceReason === 'Other' && <label>Please specify
                      <textarea name="absenceDetails" required maxLength={500} defaultValue={d.absenceDetails} />
                    </label>}
                  </>}
                </fieldset>}
                {habit!=='iShare' && !cardWasAbsent(habit, { attendance }) && <div className="form-grid">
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
                  {block?.windowMinutes ? <label>
                    iBlock B · Actual completion time
                    <input name="actualCompletionTime" type="time" value={actualCompletionTime}
                      onChange={(event) => setActualCompletionTime(event.target.value)} />
                    <small>{d.actualCompletionDate || iBlockCompletionDay(habit, date, block)} · {state.timezone}
                      {' · '}{displayIBlock(block)}{completionResult === undefined ? '' :
                        completionResult ? ' · On time' : ' · Outside the window'}</small>
                  </label> : <label>
                    {completionQuestion
                      ? 'iBlock B · ' + completionQuestion
                      : block
                        ? 'iBlock B · Did you start at ' + displayBlockTime(block.plannedTime) + '?'
                        : 'iBlock B · Timing'}
                    <select
                      name="completedOnTime"
                      disabled={!fixed && !block}
                      value={onTime}
                      onChange={(event) => setOnTime(event.target.value)}
                    >
                      <option value="">Choose Yes or No</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </label>}
                </div>}
                {habit === 'iPraise' && attendance !== 'Absent' && onTime === 'no' && (
                  <label>Reason for joining late
                    <textarea name="lateReason" defaultValue={d.lateReason} maxLength={4000} required />
                  </label>
                )}
                <label>
                  Journal
                  <textarea name="journal" rows={3} maxLength={12000} defaultValue={d.journal} />
                </label>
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
                  {!titheCorrection && (!existing || existing.status === 'draft') && <button
                    className="button secondary"
                    type="submit"
                    value="draft"
                    formNoValidate
                    disabled={busy || uploading}
                  >
                    {habit==='iShare'?'Save monthly draft':'Save draft'}
                  </button>}
                  <button className="button primary" disabled={busy || uploading || beforeHuddle}>
                    <Check size={17} />
                    {busy ? 'Saving…' : habit==='iShare'?'Submit month':'Submit activity'}
                  </button>
                </div>
              </div>
            </div>
          </fieldset>
        </form>
        <div className="card-unlock-bar">
          <p className="fine-print">
            {titheCorrection ? 'Open for auditor-requested correction'
              : beforeHuddle && editable ? 'Monthly drafts open · submit on ' + huddleDay : editable ? 'Submission window open' : 'Locked / read-only'} · {period} ·{' '}
            {state.timezone}
          </p>
          {existing && <button type="button" className="text-button" disabled={busy || uploading ||
            !cardEntryChangeOpen(state.cardGrants, 'light', habit, date, clock, state.timezone)} onClick={async () => {
              if (!window.confirm('Remove this card entry?')) return;
              setBusy(true);
              try {
                await act({ action: 'removeCardEntry', subject, habit, date, version: existing.version });
                onSaved();
              } catch (failure) { setError((failure as Error).message); }
              finally { setBusy(false); }
            }}>{habit==='iShare'?'Remove monthly entry':'Remove card entry'}</button>}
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
