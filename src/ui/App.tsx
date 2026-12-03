import { useEffect, useState } from "react";
import { EdPanel } from "./Ed";
import { EmsPanel } from "./Ems";
import { EvalPanel } from "./Eval";
import { Logo } from "./Logo";
import { setLang, useLang } from "./i18n";

type Route = "split" | "ems" | "ed" | "eval";
// Hash routing so the same links work in any host: #ems, #ed, #eval, or no hash for the split screen.
const parse = (): Route => {
  const h = location.hash.replace("#", "");
  return h === "ems" || h === "ed" || h === "eval" ? h : "split";
};

export default function App() {
  const [route, setRoute] = useState<Route>(parse);
  const { tr, ar } = useLang();
  useEffect(() => {
    const f = () => setRoute(parse());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const go = (r: Route) => { location.hash = r === "split" ? "" : r; setRoute(r); };

  const Nav = ({ id, label }: { id: Route; label: string }) => (
    <button onClick={() => go(id)} aria-current={route === id} className={`rounded-md px-3 py-1.5 text-sm font-semibold ${route === id ? "bg-white text-[#0b2a4a]" : "text-sky-100 hover:bg-white/10"}`}>{label}</button>
  );

  return (
    <div className="min-h-screen">
      <header className="bg-[#0b2a4a] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button onClick={() => go("split")} className="flex items-center gap-3 text-start" aria-label="Relay home">
            <Logo />
            <div>
              <h1 className="text-xl font-extrabold leading-tight tracking-tight">Relay</h1>
              <p className="text-xs text-sky-200">Bridging the gap before arrival</p>
            </div>
          </button>
          <nav className="flex flex-wrap gap-1" aria-label="Views">
            <Nav id="split" label={tr("Both screens", "الشاشتين")} />
            <Nav id="ems" label={tr("🚑 Ambulance", "🚑 الإسعاف")} />
            <Nav id="ed" label={tr("🏥 Hospital", "🏥 المستشفى")} />
            <Nav id="eval" label={tr("Evaluation", "التقييم")} />
            <button onClick={() => setLang(ar ? "en" : "ar")} className="rounded-md border border-sky-300/60 px-3 py-1.5 text-sm font-bold text-white hover:bg-white/10" aria-label="Switch language">{ar ? "English" : "عربي"}</button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-2 sm:p-4">
        {route === "split" && <div className="grid gap-4 lg:grid-cols-2"><EmsPanel /><EdPanel /></div>}
        {route === "ems" && <div className="mx-auto max-w-2xl"><EmsPanel standalone /></div>}
        {route === "ed" && <div className="mx-auto max-w-2xl"><EdPanel /></div>}
        {route === "eval" && <div className="mx-auto max-w-4xl">{ar && <p className="mb-2 rounded-md bg-sky-50 p-2 text-sm text-sky-900">صفحة التقييم بالإنجليزي لأن الأرقام والمصطلحات موجهة للمحكمين والمراجعين.</p>}<div dir="ltr"><EvalPanel /></div></div>}
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-slate-500">
        {tr("Research prototype, not a medical device. Scenarios are invented. Cases are stored only in this browser; audio and text go to Google Gemini when AI filling is on.", "نموذج بحثي، مش جهاز طبي. الحالات متألفة. الحالات بتتحفظ في المتصفح ده بس؛ الصوت والكلام بيروحوا لـ Google Gemini لما الملء بالذكاء الاصطناعي شغال.")}
      </footer>
    </div>
  );
}
