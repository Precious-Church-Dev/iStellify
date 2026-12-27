'use client';
import { useEffect, useState } from 'react';
import { ministers, discussionOrder, type Draw } from '@/lib/bip';
import './wheel.css';

const shades = ['#16374c', '#287469', '#994635', '#554480', '#245f88', '#85591d'];
const angle = (first?: string) => (first ? -60 * ministers.indexOf(first) : 0);
export default function StelliWheel({
  draw,
  names,
  spin,
}: {
  draw?: Draw;
  names: Record<string, string>;
  spin: () => Promise<boolean>;
}) {
  const [rotation, rotate] = useState(angle(draw?.first));
  const [moving, setMoving] = useState(false);
  const [revealed, reveal] = useState(draw);
  useEffect(() => {
    if (!moving) {
      rotate(angle(draw?.first));
      reveal(draw);
      return;
    }
    if (!draw || draw.id === revealed?.id) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rotate(angle(draw.first) + (reduce ? 0 : 1800));
    const timer = setTimeout(
      () => {
        reveal(draw);
        setMoving(false);
      },
      reduce ? 0 : 3400,
    );
    return () => clearTimeout(timer);
  }, [draw, moving, revealed]);
  const order = revealed ? discussionOrder(revealed.first) : ministers;
  return (
    <section className="minister-wheel">
      <div>
        <div className="wheel-rim">
          <svg
            viewBox="-160 -160 320 320"
            role="img"
            aria-label="Six ministers, each with an equal chance to speak first"
            style={{
              transform: 'rotate(' + rotation + 'deg)',
              transition: moving ? 'transform 3.3s cubic-bezier(.12,.65,.15,1)' : 'none',
            }}
          >
            {ministers.map((id, i) => {
              const short = names[id]?.trim().split(/\s+/)[0] || id;
              return (
                <g key={id} transform={'rotate(' + i * 60 + ')'}>
                  <path
                    d="M0 0 L-79 -136.83 A158 158 0 0 1 79 -136.83 Z"
                    fill={shades[i]}
                    stroke="white"
                    strokeWidth="2"
                  />
                  <text y="-101" textAnchor="middle" fill="white" fontSize="13" fontWeight="700">
                    {short.length > 10 ? short.slice(0, 9) + '…' : short}
                  </text>
                  <text y="-82" textAnchor="middle" fill="white" fontSize="10">
                    {id}
                  </text>
                </g>
              );
            })}
            <circle r="32" fill="#ffe2a1" stroke="white" strokeWidth="5" />
            <path d="M0 -20 L5 -5 20 0 5 5 0 20 -5 5 -20 0 -5 -5Z" fill="#183348" />
          </svg>
        </div>
        <button
          type="button"
          className="button"
          disabled={moving}
          onClick={async () => {
            if (draw && !confirm('Replace the shared discussion order with a new spin?')) return;
            setMoving(true);
            if (!(await spin())) setMoving(false);
          }}
        >
          {moving ? 'Spinning…' : draw ? 'Spin again' : 'Spin for first speaker'}
        </button>
      </div>
      <div aria-live="polite">
        <h3>
          {moving ? 'Choosing the first speaker…' : revealed ? 'Discussion order' : 'Ministers'}
        </h3>
        <p>
          {revealed && !moving
            ? 'First to speak · ' + (names[revealed.first] || revealed.first)
            : 'The wheel picks the first speaker. The others follow in PCM order, wrapping back to PCM0002.'}
        </p>
        <ol>
          {order.map((id, i) => (
            <li key={id} className={!moving && revealed && i === 0 ? 'wheel-first' : ''}>
              <b>{!moving && revealed ? i + 1 : '•'}</b>
              <strong>{names[id] || id}</strong>
              <small>{id}</small>
            </li>
          ))}
        </ol>
        {revealed && !moving && (
          <small>
            Spun by {names[revealed.by] || revealed.by} · {new Date(revealed.at).toLocaleString()}.
            Refresh to see the latest shared order.
          </small>
        )}
      </div>
    </section>
  );
}
