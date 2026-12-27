
import { useEffect, useRef, useState } from "react";
import { App as CapApp } from "@capacitor/app";
import {
  Analysis, AppError, Ctx, Prepared, Saved, analyze, prepareImage, loadHistory, saveHistory,
  Msg, chat, report, PRIVACY_URL, PARTS, SYMPTOMS, DURATIONS, WATERINGS, ENVIRONMENTS,
} from "./lib";

type View = "home" | "form" | "loading" | "result" | "chat" | "history" | "privacy";

const CONF: Record<string, string> = { high: "Yuqori ishonch", medium: "O'rta ishonch", low: "Past ishonch" };

function Disclaimer() {
  return (
    <p className="notice" role="note">
      AI tahlili dastlabki ma'lumot beradi. Bu professional agronom xulosasining o'rnini bosmaydi.
    </p>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <section className="block">
      <h3>{title}</h3>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </section>
  );
}

function Result({ a }: { a: Analysis }) {
  return (
    <>
      <Disclaimer />
      {a.is_plant && a.plant_info.about && (
        <section className="block">
          <h3>🌱 O'simlik haqida{a.plant_info.name ? `: ${a.plant_info.name}` : ""}</h3>
          <p>{a.plant_info.about}</p>
          <ul>{a.plant_info.care.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </section>
      )}
      <section className="block">
        <h3>🔍 Hozirgi holati</h3>
        <p>{a.short_summary}</p>
      </section>
      <List title="Suratda ko'ringan belgilar" items={a.observed_symptoms} />
      <List title="✅ Nima qilish kerak?" items={a.safe_actions} />
      {a.professional_help_recommended && (
        <section className="block alert-pro">
          <h3>Qachon mutaxassisga murojaat qilish kerak?</h3>
          <p>{a.professional_help_reason || "Aniq xulosa uchun mahalliy agronomga ko'rsatish tavsiya etiladi."}</p>
        </section>
      )}
      {a.possible_causes.length > 0 && (
        <section className="block">
          <h3>Ehtimoliy sabablar</h3>
          {a.possible_causes.map((c, i) => (
            <article key={i} className={`cause ${c.confidence}`}>
              <h4>{c.name}</h4>
              <span className="chip">{CONF[c.confidence]}</span>
              <p><b>Nega bunday taxmin qilindi?</b> {c.reason}</p>
            </article>
          ))}
        </section>
      )}
      <List title="Hozir nimalarni tekshirish mumkin?" items={a.safe_checks} />
      <List title="Aniqroq natija uchun kerak" items={a.more_information_needed} />
      <List title="Tahlilning cheklovlari" items={a.limitations} />
    </>
  );
}

function Report({ text }: { text: string }) {
  const [state, setState] = useState<"" | "ask" | "sent" | "fail">("");
  if (state === "sent") return <p className="muted">Shikoyat yuborildi. Rahmat.</p>;
  return (
    <button className="link danger" onClick={() => {
      if (state !== "ask") return setState("ask");
      report(text).then(() => setState("sent"), () => setState("fail"));
    }}>
      {state === "ask" ? "Ha, shu javobni dasturchiga yuborish" : state === "fail" ? "Yuborilmadi, qayta urinish" : "Javob ustidan shikoyat"}
    </button>
  );
}

function Chat({ a, msgs, setMsgs }: { a: Analysis; msgs: Msg[]; setMsgs: (m: Msg[]) => void }) {
  const [text, setText] = useState("");
  const [wait, setWait] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    const q = text.trim();
    if (!q || wait) return;
    const next: Msg[] = [...msgs, { role: "user", text: q }];
    setWait(true); setErr("");
    try {
      const reply = await chat(a, next);
      setMsgs([...next, { role: "model", text: reply }]);
      setText("");
    } catch (e) {
      setErr(e instanceof AppError ? e.message : "Kutilmagan xatolik.");
    } finally {
      setWait(false);
    }
  }

  return (
    <>
      <h2>AI bilan suhbat</h2>
      <p className="muted">Savollaringiz va tahlil natijasi Google Gemini'ga yuboriladi. Shaxsiy ma'lumot yozmang.</p>
      {msgs.map((m, i) => (
        <div key={i} className={`msg ${m.role}`}>
          <p>{m.text}</p>
          {m.role === "model" && <Report text={m.text} />}
        </div>
      ))}
      {wait && <p role="status">Javob yozilmoqda…</p>}
      {err && <p className="error" role="alert">{err}</p>}
      <label className="field">Savolingiz
        <textarea value={text} rows={2} maxLength={500} placeholder="Masalan: qancha suv quyay?" onChange={(e) => setText(e.target.value)} />
      </label>
      <button className="primary" disabled={!text.trim() || wait} onClick={send}>Yuborish</button>
    </>
  );
}

export default function App() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [wipe, setWipe] = useState(false);
  const [view, setView] = useState<View>("home");
  const [history, setHistory] = useState<Saved[]>(loadHistory);
  const [current, setCurrent] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [img, setImg] = useState<Prepared | null>(null);
  const [name, setName] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [part, setPart] = useState("");
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [duration, setDuration] = useState("");
  const [watering, setWatering] = useState("");
  const [env, setEnv] = useState("");
  const [region, setRegion] = useState("");
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => setMsgs([]), [current?.id]);

  useEffect(() => {
    const h = CapApp.addListener("backButton", () => {
      if (view === "loading") return;
      if (view === "chat") setView("result");
      else if (view !== "home") setView("home");
      else CapApp.exitApp();
    });
    return () => { h.then((x) => x.remove()); };
  }, [view]);

  const canSubmit = !!img && (unknown || name.trim().length > 0) && consent;

  async function pick(file?: File) {
    if (!file) return;
    setError(null);
    try {
      setImg(await prepareImage(file));
    } catch (e) {
      setImg(null);
      setError(e instanceof AppError ? e.message : "Rasmni o'qib bo'lmadi.");
    }
  }

  async function submit() {
    if (busy.current || !img || !canSubmit) return;
    busy.current = true;
    setError(null);
    setView("loading");
    const ctx: Ctx = {
      plantName: unknown ? "unknown" : name.trim().slice(0, 100),
      plantPart: part || undefined,
      symptoms,
      duration: duration || undefined,
      watering: watering || undefined,
      environment: env || undefined,
      region: region.trim().slice(0, 100) || undefined,
      notes: notes.trim().slice(0, 1000) || undefined,
    };
    try {
      const result = await analyze(img, ctx);
      const item: Saved = {
        id: crypto.randomUUID?.() ?? Date.now().toString(36),
        createdAt: Date.now(),
        plantName: unknown ? "Noma'lum o'simlik" : name.trim(),
        thumb: img.thumb,
        result,
      };
      if (result.is_plant && result.can_analyze) {
        const next = [item, ...history].slice(0, 20);
        setHistory(next);
        saveHistory(next);
      }
      setCurrent(item);
      setView("result");
    } catch (e) {
      setError(e instanceof AppError ? e.message : "Kutilmagan xatolik. Qayta urinib ko'ring.");
      setView("form");
    } finally {
      busy.current = false;
    }
  }

  function remove(id: string) {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    saveHistory(next);
    setConfirmId(null);
  }

  function startNew() {
    setImg(null); setName(""); setUnknown(false); setPart(""); setSymptoms([]);
    setDuration(""); setWatering(""); setEnv(""); setRegion(""); setNotes("");
    setError(null);
    setView("form");
  }

  const toggle = (s: string) =>
    setSymptoms((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  const Sel = ({ label, value, set, opts }: { label: string; value: string; set: (v: string) => void; opts: string[] }) => (
    <label className="field">{label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Tanlanmagan</option>
        {opts.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );

  return (
    <div className="shell">
      <header className="top">
        <button className="brand" onClick={() => setView("home")}>AI Agro Doctor</button>
        <button className="link" onClick={() => setView("history")}>Tarix{history.length ? ` (${history.length})` : ""}</button>
      </header>

      <main>
        {view === "home" && (
          <>
            <section className="hero">
              <svg className="vein" viewBox="0 0 120 120" aria-hidden="true">
                <path d="M60 112V20M60 88 32 64M60 72 90 46M60 54 38 38M60 40 78 26" />
                <path d="M60 8C28 24 22 66 60 112c38-46 32-88 0-104Z" />
              </svg>
              <h1>O'simligingiz holatini AI yordamida tekshiring</h1>
              <p>Barg yoki o'simlik suratini yuboring. AI ko'rinadigan belgilarni tahlil qilib, ehtimoliy sabablar va xavfsiz dastlabki tavsiyalarni beradi.</p>
              <button className="primary" onClick={startNew}>O'simlikni tekshirish</button>
            </section>
            <Disclaimer />
            <ol className="steps">
              <li>Suratga oling.</li>
              <li>O'simlik haqida ma'lumot kiriting.</li>
              <li>Dastlabki tahlilni oling.</li>
            </ol>
            <button className="link" onClick={() => setView("privacy")}>Maxfiylik haqida</button>
          </>
        )}

        {view === "form" && (
          <>
            <h2>Surat va ma'lumot</h2>
            {error && <p className="error" role="alert">{error}</p>}
            {img ? (
              <div className="preview">
                <img src={`data:${img.mime};base64,${img.base64}`} alt="Tanlangan o'simlik surati" />
                <button className="secondary" onClick={() => setImg(null)}>Suratni olib tashlash</button>
              </div>
            ) : (
              <div className="pickers">
                <label className="primary btn">Kamera bilan olish
                  <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                <label className="secondary btn">Galereyadan tanlash
                  <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </div>
            )}

            <label className="field">O'simlik nomi
              <input value={name} disabled={unknown} maxLength={100} placeholder="Masalan: pomidor" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="check"><input type="checkbox" checked={unknown} onChange={(e) => setUnknown(e.target.checked)} /> O'simlik nomini bilmayman</label>

            <details>
              <summary>Qo'shimcha ma'lumot (ixtiyoriy)</summary>
              <Sel label="Muammo qaysi qismida?" value={part} set={setPart} opts={PARTS} />
              <fieldset>
                <legend>Belgilar</legend>
                {SYMPTOMS.map((s) => (
                  <button key={s} type="button" aria-pressed={symptoms.includes(s)} className={`tag ${symptoms.includes(s) ? "on" : ""}`} onClick={() => toggle(s)}>{s}</button>
                ))}
              </fieldset>
              <Sel label="Qachondan beri kuzatilmoqda?" value={duration} set={setDuration} opts={DURATIONS} />
              <Sel label="Sug'orish holati" value={watering} set={setWatering} opts={WATERINGS} />
              <Sel label="O'simlik qayerda?" value={env} set={setEnv} opts={ENVIRONMENTS} />
              <label className="field">Viloyat yoki tuman
                <input value={region} maxLength={100} onChange={(e) => setRegion(e.target.value)} />
              </label>
              <label className="field">Qo'shimcha izoh
                <textarea value={notes} maxLength={1000} rows={3} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </details>

            <label className="check consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Surat va kiritilgan ma'lumot tahlil uchun tashqi AI xizmatiga (Google Gemini) yuborilishiga roziman. <button type="button" className="link inline" onClick={() => setView("privacy")}>Batafsil</button></span>
            </label>
            <button className="primary" disabled={!canSubmit} onClick={submit}>Tahlil qilish</button>
          </>
        )}

        {view === "loading" && (
          <div className="loading" role="status" aria-live="polite">
            <div className="spinner" />
            <p>Tahlil qilinmoqda…</p>
          </div>
        )}

        {view === "result" && current && (
          <>
            <h2>{current.plantName}</h2>
            <Result a={current.result} />
            <Report key={current.id} text={JSON.stringify(current.result)} />
            {current.result.is_plant && (
              <button className="secondary" onClick={() => setView("chat")}>💬 Yana so'rash</button>
            )}
            <button className="primary" onClick={startNew}>Yangi tahlil</button>
          </>
        )}

        {view === "chat" && current && (
          <>
            <button className="link" onClick={() => setView("result")}>← Natijaga qaytish</button>
            <Chat a={current.result} msgs={msgs} setMsgs={setMsgs} />
          </>
        )}

        {view === "history" && (
          <>
            <h2>Tahlillar tarixi</h2>
            <p className="muted">Tarix faqat shu telefonda saqlanadi, serverga yuborilmaydi.</p>
            {history.length === 0 && <p>Hali tahlil yo'q. Birinchi tahlilni boshlang.</p>}
            {history.map((h) => (
              <article className="hist" key={h.id}>
                <img src={h.thumb} alt="" />
                <div>
                  <h4>{h.plantName}</h4>
                  <p className="muted">{new Date(h.createdAt).toLocaleDateString("uz-UZ")}</p>
                  <p>{h.result.short_summary.slice(0, 90)}{h.result.short_summary.length > 90 ? "…" : ""}</p>
                  <div className="row">
                    <button className="link" onClick={() => { setCurrent(h); setView("result"); }}>Ochish</button>
                    {confirmId === h.id ? (
                      <button className="link danger" onClick={() => remove(h.id)}>Ha, o'chirish</button>
                    ) : (
                      <button className="link danger" onClick={() => setConfirmId(h.id)}>O'chirish</button>
                    )}
                  </div>
                </div>
              </article>
            ))}
            <button className="primary" onClick={startNew}>Yangi tahlil</button>
          </>
        )}

        {view === "privacy" && (
          <>
            <h2>Maxfiylik</h2>
            <p>Siz yuborgan surat va kiritgan ma'lumot faqat tahlil uchun tashqi AI xizmatiga (Google Gemini) yuboriladi. Ilova suratdan joylashuv (GPS) ma'lumotini olib tashlaydi.</p>
            <p>Tahlillar tarixi faqat telefoningizda saqlanadi. Uni istalgan vaqtda "Tarix" bo'limida o'chirishingiz mumkin. Ilovani o'chirsangiz, tarix ham o'chadi.</p>
            <p>AI bilan suhbatda savollaringiz ham Google Gemini'ga yuboriladi. Suhbat telefonda saqlab qolinmaydi.</p>
            <p>Bizning serverimiz surat va suhbatni saqlamaydi. Faqat "shikoyat" tugmasi orqali yuborgan javobingiz tekshirish uchun jurnalga yoziladi. Ro'yxatdan o'tish talab qilinmaydi.</p>
            {PRIVACY_URL && <p><a href={PRIVACY_URL} target="_blank" rel="noreferrer">To'liq maxfiylik siyosati</a></p>}
            <button className="secondary" onClick={() => {
              if (!wipe) return setWipe(true);
              setHistory([]); saveHistory([]); setCurrent(null); setMsgs([]); setWipe(false);
            }}>{wipe ? "Tasdiqlang: hammasi o'chadi" : "Barcha ma'lumotlarimni o'chirish"}</button>
            <p>AI natijasi dastlabki ma'lumot, xolos. Aniq xulosa uchun agronomga murojaat qiling.</p>
          </>
        )}
      </main>
    </div>
  );
}
