import { useState } from "react";
import { AboutPanel } from "./About";
import { EdPanel } from "./Ed";
import { EmsPanel } from "./Ems";
import { EvalPanel } from "./Eval";
import { Logo } from "./Logo";

type Tab = "live" | "eval" | "about";

export default function App() {
  const view = new URLSearchParams(location.search).get("view"); // ?view=ems or ?view=ed opens one side alone
  const [tab, setTab] = useState<Tab>("live");

  if (view === "ems" || view === "ed")
    return <main className="mx-auto max-w-2xl p-3">{view === "ems" ? <EmsPanel /> : <EdPanel />}</main>;

  const tabs: [Tab, string][] = [["live", "Live handover"], ["eval", "Evaluation & limits"], ["about", "Who benefits, who could be harmed"]];
  return (
    <div className="min-h-screen">
      <header className="bg-[#0b2a4a] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-xl font-extrabold leading-tight tracking-tight">Relay</h1>
              <p className="text-xs text-sky-200">Bridging the gap before arrival. It refuses to guess when data is missing.</p>
            </div>
          </div>
          <nav className="flex gap-1" aria-label="Sections">
            {tabs.map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} aria-current={tab === k} className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-white text-[#0b2a4a]" : "text-sky-100 hover:bg-white/10"}`}>{l}</button>
            ))}
          </nav>
        </div>
      </header>
      <div className="bg-amber-100 px-4 py-1.5 text-center text-xs text-amber-950">
        Research prototype, not a medical device. All scenarios are invented. Nothing is sent anywhere: data stays in this browser.
      </div>
      <main className="mx-auto max-w-7xl p-4">
        {tab === "live" && (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700">
              <p>Pick a scenario on the left, review, send. It lands on the hospital screen on the right.</p>
              <p className="text-xs">Want two real windows? <a className="font-semibold text-sky-800 underline" href="?view=ems" target="_blank" rel="noreferrer">open ambulance</a> · <a className="font-semibold text-sky-800 underline" href="?view=ed" target="_blank" rel="noreferrer">open hospital</a> (they sync live)</p>
            </div>
            <div className="grid gap-4 lg:grid-cols-2"><EmsPanel /><EdPanel /></div>
          </>
        )}
        {tab === "eval" && <div className="mx-auto max-w-4xl"><EvalPanel /></div>}
        {tab === "about" && <div className="mx-auto max-w-3xl"><AboutPanel /></div>}
      </main>
    </div>
  );
}
