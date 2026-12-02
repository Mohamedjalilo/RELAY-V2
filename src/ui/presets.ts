import type { HandoffForm } from "../engine/handoff";

const base: HandoffForm = {
  ageYears: undefined, sex: "U", complaint: "", findings: "", treatment: "", allergies: "", medications: "", background: "", other: "",
  etaMinutes: 10, vitals: {},
};

export const PRESETS: { id: string; title: string; hint: string; form: HandoffForm }[] = [
  {
    id: "shock",
    title: "Septic shock",
    hint: "Hypotension + high shock index",
    form: {
      ...base, ageYears: 67, sex: "M", etaMinutes: 7,
      complaint: "Fever and confusion for two days, found drowsy at home",
      findings: "Warm peripheries, rigors, productive cough",
      treatment: "O2 by mask, IV access x1, 500 ml saline started",
      allergies: "None known", medications: "Metformin, amlodipine", background: "Type 2 diabetes, hypertension",
      vitals: { hr: 128, rr: 28, spo2: 91, sbp: 82, dbp: 50, tempC: 39.2, avpu: "V", gcs: 13 },
    },
  },
  {
    id: "chest",
    title: "Chest pain, normal vitals",
    hint: "Complaint raises concern, vitals alone would not",
    form: {
      ...base, ageYears: 58, sex: "M", etaMinutes: 12,
      complaint: "Chest pain for one hour radiating to left arm",
      findings: "Sweating, no trauma", treatment: "Aspirin 300 mg chewed",
      allergies: "Penicillin", medications: "Atorvastatin", background: "Smoker, hypertension",
      vitals: { hr: 96, rr: 18, spo2: 97, sbp: 148, dbp: 90, tempC: 36.8, avpu: "A", gcs: 15 },
    },
  },
  {
    id: "sensor",
    title: "Sensor failure at scene",
    hint: "SpO2 probe reads 0, no BP: Relay refuses to guess",
    form: {
      ...base, ageYears: 34, sex: "F", etaMinutes: 9,
      complaint: "Ankle injury after a fall, in pain",
      findings: "Swollen right ankle, no deformity", treatment: "Splint, ice",
      allergies: "None known", medications: "None", background: "",
      other: "Cold hands, probe unreliable, cuff not cycling in the moving vehicle",
      vitals: { hr: 88, rr: 16, spo2: 0, tempC: 36.9, avpu: "A", gcs: 15 },
    },
  },
  {
    id: "routine",
    title: "Minor injury, complete data",
    hint: "No signal, with the 'not safe' caveat",
    form: {
      ...base, ageYears: 24, sex: "M", etaMinutes: 15,
      complaint: "Cut on the forearm from broken glass, bleeding controlled",
      findings: "3 cm laceration, pressure dressing in place", treatment: "Pressure dressing",
      allergies: "None known", medications: "None", background: "Healthy",
      vitals: { hr: 78, rr: 16, spo2: 99, sbp: 124, dbp: 78, tempC: 36.9, avpu: "A", gcs: 15 },
    },
  },
  {
    id: "child",
    title: "Child, 6 years",
    hint: "Outside validated population: Relay refuses",
    form: {
      ...base, ageYears: 6, sex: "F", etaMinutes: 8,
      complaint: "High fever and rapid breathing since last night",
      findings: "Flushed, breathing fast", treatment: "None",
      allergies: "None known", medications: "Paracetamol syrup", background: "",
      vitals: { hr: 150, rr: 40, spo2: 94, sbp: 95, dbp: 60, tempC: 39.4, avpu: "A", gcs: 15 },
    },
  },
];
export const EMPTY_FORM = base;
