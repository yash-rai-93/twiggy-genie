import { useEffect, useRef, useState } from "react";
import { CircleStop, SquarePen, Mic, RotateCcw, Send, X } from "lucide-react";
import { Kitchen } from "./Kitchen.tsx";
import { corrections, reviewText, voiceWarning } from "./speech.ts";
import "./voice.css";

interface Recognition {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: () => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
export function Voice({
  draft,
  lang,
  changeLanguage,
  close,
  submit,
}: {
  draft: string;
  lang: string;
  changeLanguage: (value: string) => void;
  close: () => void;
  submit: (text: string) => void;
}) {
  const transcript = useRef<HTMLTextAreaElement>(null);
  const modal = useRef<HTMLDialogElement>(null),
    engine = useRef<Recognition | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const [phase, setPhase] = useState<
    "idle" | "starting" | "active" | "stopping" | "review" | "error"
  >("idle");
  const [interim, setInterim] = useState(""),
    [message, setMessage] = useState(""),
    [notice, setNotice] = useState("");
  const listening = phase === "active",
    pending = listening || phase === "starting" || phase === "stopping";
  function detach() {
    const current = engine.current;
    engine.current = null;
    window.clearTimeout(timeout.current);
    current?.abort?.();
  }
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const pause = () => {
      if (document.hidden && engine.current) {
        detach();
        fail("Listening paused. Your draft is safe.");
      }
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      detach();
      dialog.close();
    };
  }, []);
  function dismiss() {
    // The composer is inert while the native modal is open.
    modal.current?.close();
    close();
  }
  function fail(reason: string) {
    setNotice(reason);
    setPhase("error");
    setInterim("");
  }
  function start() {
    if (engine.current) return;
    const w = window as SpeechWindow;
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech)
      return fail(
        "This browser doesn’t support dictation. Type your request instead.",
      );
    setInterim("");
    setNotice("");
    setPhase("starting");
    try {
      const rec = new Speech();
      engine.current = rec;
      rec.lang = lang;
      rec.interimResults = true;
      let lastHeard = "";
      function done() {
        if (engine.current !== rec) return;
        const value = reviewText(lastHeard);
        detach();
        if (!value)
          return fail("I didn’t catch that. Try again or type instead.");
        setMessage([draft.trim(), value].filter(Boolean).join(" "));
        setPhase("review");
        setInterim("");
      }
      rec.onstart = () => {
        if (engine.current === rec) setPhase("active");
      };
      rec.onresult = (e) => {
        if (engine.current !== rec) return;
        const results = Array.from(e.results);
        lastHeard = results
          .map((r) => r[0].transcript)
          .join(" ")
          .trim();
        setInterim(lastHeard);
      };
      rec.onend = done;
      rec.onerror = (e) => {
        if (engine.current !== rec) return;
        detach();
        fail(
          e.error === "not-allowed" || e.error === "service-not-allowed"
            ? "Allow microphone access in your browser, or keep typing."
            : "I couldn’t hear you. Check the microphone or try a different language.",
        );
      };
      timeout.current = window.setTimeout(done, 30000);
      rec.start();
    } catch {
      detach();
      fail("Dictation couldn’t start. Try typing instead.");
    }
  }
  function stop() {
    const rec = engine.current;
    if (!rec) return;
    setPhase("stopping");
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => {
      if (engine.current === rec) rec.onend();
    }, 1500);
    try {
      rec.stop();
    } catch {
      rec.onend();
    }
  }
  const warning = voiceWarning(message);
  const h = {
    idle: "Talk to Genie",
    starting: "Waiting for the mic…",
    active: "I’m listening…",
    stopping: "Finishing up…",
    review: "Did I hear you right?",
    error: "Mic paused",
  }[phase];
  return (
    <dialog
      className="voiceSheet"
      ref={modal}
      aria-labelledby="voice-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="voiceStage" data-phase={phase}>
        <div className="voiceBar">
          <select
            disabled={pending}
            aria-label="Speech language"
            value={lang}
            onChange={(e) => changeLanguage(e.target.value)}
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi (India)</option>
          </select>
          <button aria-label="Close voice" onClick={dismiss}>
            <X size={20} />
          </button>
        </div>
        <Kitchen writing={listening} voice />
        <h2 id="voice-title" role="status">
          {h}
        </h2>
        {listening ? (
          <div aria-hidden="true" className="voiceWave">
            {[
              6, 13, 9, 28, 41, 19, 12, 24, 34, 43, 14, 7, 21, 12, 24, 35, 18,
              9, 29, 42, 22, 9, 13, 6,
            ].map((height, i) => (
              <i
                key={i}
                style={{ height, animationDelay: (i % 6) * 70 + "ms" }}
              />
            ))}
          </div>
        ) : (
          <p>
            {phase === "review"
              ? "Edit anything that sounds wrong."
              : "You choose when to send."}
          </p>
        )}
      </div>
      <div className="voiceBody">
        {phase === "review" ? (
          <>
            <label htmlFor="transcript">Check your request</label>
            <textarea
              id="transcript"
              ref={transcript}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
            />
            <div className="voiceChips">
              {corrections(message).map(({ label, start, end }) => (
                <button
                  key={label}
                  onClick={() => {
                    transcript.current?.focus();
                    transcript.current?.setSelectionRange(start, end);
                  }}
                >
                  <SquarePen size={15} />
                  {label}
                </button>
              ))}
            </div>
            <p role="status">
              {warning ||
                "Check quantities, budget and exclusions. Sending won’t approve checkout."}
            </p>
          </>
        ) : pending ? (
          <>
            <strong>Live transcript</strong>
            <p className="voiceWords">
              {interim || "Speak when the microphone is ready."}
            </p>
          </>
        ) : (
          <>
            {notice ? (
              <p role="alert">{notice}</p>
            ) : (
              <p>
                Try “Do pav bhaji, teen sau ke andar” or “Show dosa under ₹300”.
              </p>
            )}
            {draft && (
              <p>Your words will be added to your current draft for review.</p>
            )}
            <small>
              Your browser may send audio to its speech service. Twiggy doesn’t
              record it.
            </small>
          </>
        )}
        <div className="voiceActions">
          {phase === "review" ? (
            <>
              <button onClick={start}>
                <RotateCcw size={17} />
                Retry
              </button>
              <button
                className="primary"
                disabled={!message.trim() || !!warning}
                onClick={() => submit(message)}
              >
                <Send size={17} />
                Send to Genie
              </button>
            </>
          ) : (
            <>
              <button onClick={dismiss}>
                {pending ? "Cancel" : "Type instead"}
              </button>
              {pending ? (
                <button
                  className="primary"
                  onClick={stop}
                  disabled={!listening}
                >
                  <CircleStop size={18} />
                  Stop & edit
                </button>
              ) : (
                <button className="primary" onClick={start}>
                  <Mic size={18} />
                  {notice ? "Try again" : "Start listening"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
