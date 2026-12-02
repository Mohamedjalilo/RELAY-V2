export function AboutPanel() {
  const Card = ({ t, children }: { t: string; children: React.ReactNode }) => (
    <div className="rounded-xl border border-slate-300 bg-white p-5"><h2 className="text-lg font-bold">{t}</h2><div className="mt-2 space-y-2 text-sm text-slate-700">{children}</div></div>
  );
  return (
    <div className="space-y-4">
      <Card t="The problem and who has it">
        <p>An ambulance crew radios the emergency department with a spoken report under noise and time pressure. Details get lost, the team learns the severity late, and the hospital has little time to prepare. The people affected are patients on the way to the ED, the paramedics who give the report, and the ED staff who receive it.</p>
      </Card>
      <Card t="What Relay does and does not do">
        <p>Relay structures the paramedic's report as an IMIST-AMBO handover card, scrubs IDs and phone numbers, and runs transparent screening rules that return one of five outcomes: CRITICAL, ELEVATED, NO HIGH-ACUITY SIGNAL, INSUFFICIENT DATA, or OUT OF SCOPE. When data is missing, implausible or the patient is a child, Relay says so and does not guess. A clinician confirms or overrides every case, and overrides need a written reason.</p>
        <p>Relay is not an ESI calculator, not a diagnosis, and not a medical device. No language model is involved in any decision.</p>
      </Card>
      <Card t="Who benefits, and who could be harmed">
        <p><b>Benefit:</b> ED teams get a structured card and an early, explained flag. Paramedics get a faster, more consistent handover. Crews with a failing sensor are told the data is unusable instead of being falsely reassured.</p>
        <p><b>Harm from an error:</b></p>
        <ul className="list-disc pl-5">
          <li>A missed critical patient if staff over-trust a ROUTINE label. Mitigation: the label says it is not a safety statement, and ROUTINE needs complete core vitals plus a human decision.</li>
          <li>Alarm fatigue from over-triage. The sensitive operating point flags many ESI 3-5 patients; the numbers are on the Evaluation tab.</li>
          <li>Wrong handling of children, women, older adults or people with unusual baselines (athletes, chronic lung disease, beta-blockers). Thresholds are adult and population-agnostic. Children are refused.</li>
          <li>Privacy leaks through free text. Pattern scrubbing cannot find a bare name. There is no name field and a warning in the form.</li>
          <li>Automation bias: a confident colour badge can anchor a busy clinician.</li>
        </ul>
      </Card>
      <Card t="What you would do with another month">
        <ul className="list-disc pl-5">
          <li>Validate on real ambulance data and on ESI handbook practice and competency cases.</li>
          <li>Pediatric thresholds with a clinician-reviewed evidence base.</li>
          <li>Noise-robust voice capture in the ambulance, then ECG upload. Neither is built.</li>
          <li>Field usability study with paramedics and ED nurses, and measurement of real time saved.</li>
          <li>A secure server with authentication and audit storage. This demo keeps data only in your browser.</li>
        </ul>
      </Card>
      <Card t="Attribution">
        <p>Evaluation data: MIMIC-IV-ED Demo v2.2 (Johnson, Bulgarelli, Pollard, Celi, Mark, Horng), PhysioNet, Open Database License. Goldberger et al., PhysioBank, PhysioToolkit and PhysioNet, Circulation 2000. NEWS2: Royal College of Physicians, 2017. ESI: AHRQ Implementation Handbook (v4) and ENA (v5). IMIST-AMBO: Iedema et al., BMJ Quality &amp; Safety 2012. Libraries: React, Vite, Tailwind CSS, Vitest, tsx. All code in this repository was written for this project with AI assistance (Claude).</p>
      </Card>
    </div>
  );
}
