import { useEffect, useRef, useState } from "react";
import "./kitchen.css";

function Spark({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <path
        className="twinkle"
        stroke="none"
        fill="var(--chilli)"
        d="M0-17Q1-1 14 0Q1 1 0 17Q-1 1-14 0Q-1-1 0-17"
      />
    </g>
  );
}

export function Kitchen({
  writing,
  voice = false,
}: {
  writing: boolean;
  voice?: boolean;
}) {
  const [take, replay] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!stage.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      entry.target.toggleAttribute("data-paused", !entry.isIntersecting);
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={stage} className="kitchen">
      {!voice && (
        <button
          type="button"
          aria-label="Replay Genie's cooking animation"
          onClick={() => replay(take + 1)}
        />
      )}
      <svg
        key={take}
        viewBox="0 0 260 185"
        aria-hidden="true"
        stroke="var(--ink)"
        strokeWidth="2.6"
        fill="var(--paper)"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <ellipse
          cx="130"
          cy="171"
          rx="81"
          ry="5"
          fill="#e5c5a0"
          stroke="none"
        />
        <Spark x={48} y={53} />
        <Spark x={217} y={99} size={0.85} />
        <Spark x={154} y={18} size={0.6} />
        <g className="cook">
          <path d="M113 126c23-10-25-13-7-32L128 79c-27 30 40 33-1 49" />
          <path d="M117 98c-4 11 23 13 8 23" fill="none" strokeWidth="1.3" />
          <g className={writing ? "listening" : ""}>
            <path d="M86 81C57 101 39 74 56 69q8-2 5 7Q70 80 78 65L92 71" />
            <path d="M153 62q14 7 25-12l9 6q-13 31-38 21" />
            <g className="ladle">
              <path
                d="M174 76c-5-2 1-9 7-20l11-21c-11-16 10-37 19-28s-2 32-13 30l-10 22q-6 19-14 17"
                fill="#ffda88"
              />
              <path d="M196 28q-3-9 8-16m-24 56 4-8" fill="none" />
              <path d="M175 55q-1-9 6-8c1-7 13-2 10 4q5 5-2 8-3 4-8 1m10-9-4-1" />
            </g>
            <path d="M83 84C60 82 61 51 81 49q0-18 19-19c9-24 44-18 46 3q20-2 19 20c20 19 0 39-20 34q-6 16-29 10Q92 107 83 84Z" />
            <path
              d="M75 59q-9 14 7 20m5-8q-3 17 12 22m-7-17q1 10 10 12m7-58q8-13 23-7M136 90q4-2 6-6"
              strokeWidth="1.4"
              fill="none"
            />
            <g className="face">
              <path d="M100 49q4-7 11-5m22-3q6-4 10 2" fill="none" />
              <g className="blink" fill="var(--ink)">
                <ellipse cx="109" cy="57" rx="3" ry="5" />
                <ellipse cx="139" cy="53" rx="3" ry="5" />
              </g>
              <g stroke="none" fill="#ff9469">
                <ellipse cx="99" cy="69" rx="8" ry="6" />
                <ellipse cx="150" cy="62" rx="8" ry="6" />
              </g>
              <path d="M117 64q9 4 18-3c1 20-14 23-18 3" fill="var(--ink)" />
              <path
                d="M122 72q4-5 11-2-4 10-11 2"
                stroke="none"
                fill="var(--napkin)"
              />
            </g>
          </g>
        </g>
        <g className="toss">
          <path d="M65 119q57-41 123 0" fill="#ffbb49" />
          <path
            className="chilli"
            d="M75 104C66 96 52 113 33 98q13 24 40 16 7-4 2-10Z"
            fill="var(--napkin)"
          />
          <path
            className="lime"
            d="M163 96l31-16c11 22-20 37-31 16Z"
            fill="#a9ca5d"
          />
          <path
            className="lime"
            d="M178 89l-4 12m4-12 8 9m-8-9 13 1"
            stroke="#fff8e9"
          />
          <path
            className="herb"
            d="M92 113q-24-18-29-8 15 15 29 8-1-20-15-24 0 14 15 24m59 2q-9-24 9-27 2 16-9 27"
            fill="#539352"
          />
          <path d="M95 116l6-4m35 3 5-6m-26 5 4-3" strokeWidth="4" />
        </g>
        <g className="pot">
          <path
            d="M62 127q-29-14-26 1 5 12 32 10m128-11q27-15 27-1-4 15-32 12"
            fill="none"
            strokeWidth="6"
          />
          <path d="M91 169q6-13 16-14h48l13 14Z" fill="var(--chilli)" />
          <path d="M55 121C64 176 194 178 204 121Z" fill="#df401e" />
          <path fill="var(--gold)" d="M54 118h150q6 0 1 7H55q-5-2-1-7Z" />
          <g fill="#ffda88" stroke="none">
            {[88, 129, 170].map((x, i) => (
              <path
                key={x}
                transform={`translate(${x} 130) scale(${i === 1 ? 1 : 0.74})`}
                d="M0 24Q-8 8 0 0Q8 8 0 24M-3 23Q-20 17-19 5Q-9 6-3 23M3 23Q9 6 19 5Q20 17 3 23"
              />
            ))}
          </g>
        </g>
      </svg>
    </div>
  );
}

export function Takeaway() {
  return (
    <svg
      className="takeaway"
      viewBox="0 0 180 132"
      aria-hidden="true"
      fill="var(--paper)"
      stroke="var(--ink)"
      strokeWidth="2.6"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <ellipse cx="90" cy="119" rx="59" ry="5" fill="#f0d8ba" stroke="none" />
      <Spark x={24} y={56} size={0.75} />
      <Spark x={144} y={20} size={0.68} />
      <g transform="rotate(-7 90 65)">
        <path d="M48 37h71l18 9-10 72H41Z" fill="#ea793f" />
        <path d="M48 37l13 9h76l-10 72-65-1Z" fill="var(--gold)" />
        <path
          d="M66 36C61-1 103-1 103 36M79 56c-3-51 44-51 39 0"
          fill="none"
          strokeWidth="4"
        />
        <path d="M48 42l3 61-9 14m9-14 10 12" fill="none" strokeWidth="1.5" />
        <circle cx="96" cy="84" r="21" fill="var(--napkin)" />
        <path
          d="M82 83h28q-14 24-28 0M90 96h12"
          fill="var(--paper)"
          strokeWidth="1.6"
        />
        <Spark x={96} y={75} size={0.37} />
      </g>
    </svg>
  );
}

// The street is a progress indicator. Only the order stream can move the rider.
export function Street({ progress }: { progress: number }) {
  return (
    <div className="street" aria-hidden="true">
      <svg
        viewBox="0 0 500 80"
        preserveAspectRatio="none"
        fill="none"
        stroke="#ad8067"
        strokeWidth="1.6"
      >
        <circle cx="321" cy="47" r="34" fill="var(--gold)" stroke="none" />
        <path
          d="M0 77H500V39h-52V24h-53v33h-27V38h-17v9h-10v13h-38V51h-20v12h-30V46h-39V30h-27V56h-25v-9h-8V35h-14v12h-14v19H95V43H53V32H0Z"
          fill="#f7dec0"
        />
        <path d="M58 75V33l26-18 25 18v42m-31 0V53h14v22m-27-32h35M200 38v8m6-8v8m-11-8v8m201-16h50m-39 6v8m11-8v8m11-8v8M269 24q5-1 8 5 2-6 8-7m8-9q5-1 7 3 2-5 8-6" />
        {[120, 382].map((x) => (
          <g key={x} transform={`translate(${x} 0)`} stroke="var(--leaf)">
            <path d="M0 77Q0 50 9 25" strokeWidth="4" />
            <path
              d="M9 25q15-20 25 5-13-6-25-5 13 0 12 19-7-13-12-19-13 4-19 16 0-20 19-16-16-7-27-4 12-15 27 4-2-19 13-20Z"
              fill="var(--leaf)"
            />
          </g>
        ))}
      </svg>
      <div className="road">
        <div
          className="rider"
          style={{ transform: `translateX(${progress * 100}%)` }}
        >
          <svg
            viewBox="0 0 86 66"
            stroke="var(--ink)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="var(--napkin)"
          >
            <path d="M4 36h10M1 42h8M7 49h13" />
            <g fill="var(--paper)" strokeWidth="5">
              <circle cx="26" cy="54" r="8" />
              <circle cx="71" cy="54" r="8" />
            </g>
            <path d="M14 53Q15 27 44 40l-1 8h14l4-11-5-12 8-1 7 16q9 0 12 10L65 53Z" />
            <rect
              x="10"
              y="19"
              width="21"
              height="21"
              rx="3"
              fill="var(--gold)"
            />
            <path
              d="M15 28h11q-5 10-11 0Z"
              fill="var(--chilli)"
              strokeWidth="1.5"
            />
            <g className="driver" key={progress}>
              <path
                d="M34 36q-1-20 9-20 8 0 7 16l6 4-2 10h-6v-7Z"
                fill="var(--leaf)"
              />
              <path
                d="M43 23l7 6 10-3"
                fill="none"
                stroke="var(--paper)"
                strokeWidth="4"
              />
              <circle cx="47" cy="13" r="8" fill="var(--paper)" />
              <path d="M37 17Q33 0 48 2q6 0 8 6l5 1-17 3v6Z" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
