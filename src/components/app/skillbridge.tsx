"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Compass, Sparkles, Target } from "lucide-react";
import { splitStream } from "@/lib/ai/protocol";

type Skill = { name: string; action: string; href: string };
const skill = (name: string, action: string, href = "/learn"): Skill => ({ name, action, href });
const careers: Record<string, Skill[]> = {
  "AI Engineer": [
    skill("Python", "Solve Python practice problems", "/arena"),
    skill("SQL", "Practice querying datasets"),
    skill("Machine Learning", "Train and evaluate a baseline model"),
    skill("Deep Learning", "Build a small neural network"),
    skill("Model Deployment", "Serve a model through an API"),
    skill("Git", "Track a project with Git"),
  ],
  "Full Stack Developer": [
    skill("HTML & CSS", "Build a responsive page", "/web-studio"),
    skill("JavaScript", "Practice JavaScript problems", "/arena"),
    skill("React", "Build an interactive React component"),
    skill("Backend APIs", "Create a REST API"),
    skill("SQL", "Design and query a database"),
    skill("Git", "Track a project with Git"),
  ],
  "Data Analyst": [
    skill("SQL", "Practice analytical SQL queries"),
    skill("Spreadsheets", "Clean and summarize a dataset"),
    skill("Python", "Practice Python problems", "/arena"),
    skill("Statistics", "Explore distributions and sampling"),
    skill("Data Visualization", "Create a dashboard from data"),
    skill("Data Cleaning", "Clean a messy dataset"),
  ],
  "Software Engineer": [
    skill("Programming", "Solve programming practice problems", "/arena"),
    skill("Data Structures", "Practice arrays, trees and graphs", "/arena"),
    skill("Algorithms", "Practice algorithm problems", "/arena"),
    skill("System Design", "Design a small service"),
    skill("Testing", "Write unit tests for a project"),
    skill("Git", "Track a project with Git"),
  ],
};
const levels = ["Not yet", "Beginner", "Working knowledge", "Confident"];
type Week = { title: string; activity: string; deliverable: string };
type Saved = { career: string; levels: Record<string, number>; sample?: boolean; weeks?: Week[] | null };
function validWeeks(value: unknown): value is Week[] {
  return Array.isArray(value) && value.length === 4 && value.every((w: unknown) => {
    if (!w || typeof w !== "object") return false;
    const item = w as Record<string, unknown>;
    return typeof item.title === "string" && typeof item.activity === "string" && typeof item.deliverable === "string";
  });
}

export function SkillBridge({ userId }: { userId: string }) {
  const key = `skillbridge:v1:${userId}`;
  const [career, setCareer] = useState("AI Engineer");
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);
  const [sample, setSample] = useState(false);
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = localStorage.getItem(key);
        const saved = raw ? JSON.parse(raw) as Saved : null;
        if (saved && Object.hasOwn(careers, saved.career) && saved.levels && typeof saved.levels === "object") {
          setCareer(saved.career);
          setRatings(Object.fromEntries(Object.entries(saved.levels).filter(([, v]) => Number.isInteger(v) && v >= 0 && v <= 3)));
          setSample(Boolean(saved.sample));
          if (validWeeks(saved.weeks)) setWeeks(saved.weeks);
        }
      } catch { /* Storage may be unavailable. */ }
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(key, JSON.stringify({ career, levels: ratings, sample, weeks })); } catch { /* Storage may be unavailable. */ }
  }, [key, ready, career, ratings, sample, weeks]);

  const skills = careers[career];
  const score = Math.round(skills.reduce((sum, s) => sum + (ratings[s.name] ?? 0), 0) / (skills.length * 3) * 100);
  const gaps = skills.filter((s) => (ratings[s.name] ?? 0) < 3).sort((a, b) => (ratings[a.name] ?? 0) - (ratings[b.name] ?? 0));
  const assessed = skills.filter((s) => ratings[s.name] !== undefined).length;
  const next = gaps[0];
  const planned = gaps.length ? gaps : skills;
  const fallback: Week[] = Array.from({ length: 4 }, (_, i) => {
    const group = planned.filter((_, n) => n % 4 === i);
    return group.length
      ? { title: group.map((s) => s.name).join(" + "), activity: group.map((s) => s.action).join(". ") + ".", deliverable: "Complete a small practice task and review your results." }
      : { title: "Apply and review", activity: "Combine the skills from earlier weeks in a small project.", deliverable: "Document your project and reassess your skills." };
  });

  function changeCareer(value: string) {
    setCareer(value);
    setWeeks(null);
    setError("");
  }
  function rate(name: string, value: number) {
    setRatings((prev) => ({ ...prev, [name]: value }));
    setWeeks(null);
    setError("");
  }
  function demo() {
    setRatings((prev) => ({ ...prev, ...Object.fromEntries(skills.map((s, i) => [s.name, [3, 2, 1, 0, 1, 2][i]])) }));
    setSample(true);
    setWeeks(null);
    setError("");
  }
  function clearRatings() {
    setRatings({});
    setSample(false);
    setWeeks(null);
    setError("");
  }
  async function generate() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ai/skillbridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ career, skills: skills.map((s) => ({ name: s.name, level: ratings[s.name] ?? 0 })) }),
      });
      if (!res.ok) throw new Error("AI is unavailable right now. Your suggested plan is still available.");
      const parsed = splitStream(await res.text());
      if (parsed.notice) throw new Error(parsed.notice.message);
      const data = JSON.parse(parsed.text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, "")) as { weeks?: Week[] };
      if (!validWeeks(data.weeks)) throw new Error("The AI plan could not be read. Please try again.");
      setWeeks(data.weeks);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate the plan.");
    } finally { setBusy(false); }
  }

  return (
    <section className="mb-7 rounded-[30px] border border-maroon-900/12 bg-beige-50/95 p-5 shadow-soft sm:p-7" aria-labelledby="skillbridge-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] text-maroon-600 uppercase"><Compass className="size-4" /> SkillBridge</p>
          <h2 id="skillbridge-title" className="mt-1 font-display text-3xl font-semibold text-maroon-900">Your career readiness</h2>
          <p className="mt-1 text-sm text-ink-600">Assess your skills, discover gaps and build a learning plan.</p>
        </div>
        <label className="grid gap-1 text-xs font-bold text-ink-700">
          Target career
          <select disabled={busy} value={career} onChange={(e) => changeCareer(e.target.value)} className="rounded-xl border border-maroon-900/15 bg-white px-3 py-2.5 text-sm text-maroon-900">
            {Object.keys(careers).map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-[0.8fr_1.5fr]">
        <div className="rounded-2xl bg-gradient-to-br from-maroon-800 to-maroon-950 p-5 text-beige-50">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wider text-gold-300 uppercase"><Target className="size-4" /> Readiness score</p>
          <p className="mt-2 font-display text-5xl font-semibold">{assessed ? `${score}%` : "—"}</p>
          <div role="progressbar" aria-label="Career skill coverage" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-gold-300 transition-all" style={{ width: `${score}%` }} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-beige-200">{sample ? "Sample ratings. " : ""}{assessed}/{skills.length} skills assessed. Score uses self-rated skill coverage; unrated skills count as zero.</p>
          <div className="mt-4 border-t border-white/15 pt-4">
            <p className="text-xs font-bold text-gold-300">Recommended next action</p>
            <p className="mt-1 text-sm font-semibold">{next ? next.action : "Apply your skills in a project"}</p>
            <Link href={next?.href === "/learn" ? `/learn?skill=${encodeURIComponent(next.name)}` : next?.href ?? "/learn"} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-gold-300 px-3 py-2 text-xs font-bold text-maroon-950">Start practice <ArrowRight className="size-4" /></Link>
          </div>
        </div>
        <div className="rounded-2xl border border-maroon-900/10 bg-white/65 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-semibold text-maroon-900">Skill gap analyzer</h3>
            <div className="flex gap-3">
              <button disabled={busy} type="button" onClick={demo} className="cursor-pointer text-xs font-bold text-maroon-700 underline">Load sample ratings</button>
              <button disabled={busy} type="button" onClick={clearRatings} className="cursor-pointer text-xs font-bold text-ink-600 underline">Clear</button>
            </div>
          </div>
          <p className="mt-1 text-xs text-ink-600">Rate each required skill to personalize your plan. Sample ratings are editable.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {skills.map((s) => <label key={s.name} className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-maroon-900/8 bg-beige-50/80 p-2.5">
              <span><span className="block text-sm font-semibold text-ink-900">{s.name}</span>
                <span className={`text-[11px] font-bold ${ratings[s.name] === 3 ? "text-emerald-700" : "text-maroon-600"}`}>{ratings[s.name] === undefined ? "Unassessed" : ratings[s.name] === 3 ? "Strength" : "Gap to improve"}</span>
              </span>
              <select disabled={busy} aria-label={`Rate ${s.name}`} value={ratings[s.name] ?? ""} onChange={(e) => rate(s.name, Number(e.target.value))} className="max-w-full rounded-lg border border-maroon-900/15 bg-white px-1.5 py-1.5 text-xs">
                <option value="" disabled>Rate skill</option>
                {levels.map((l, i) => <option key={l} value={i}>{l}</option>)}
              </select>
            </label>)}
          </div>
        </div>
      </div>
      <div className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-display text-xl font-semibold text-maroon-900">Personalised roadmap</h3>
            <p className="text-xs text-ink-600">{weeks ? "AI-generated plan based on your ratings." : "Suggested four-week plan based on your skill gaps."}</p></div>
          <button type="button" disabled={busy || !assessed} onClick={() => void generate()} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-maroon-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
            <Sparkles className="size-4" /> {busy ? "Generating…" : "Generate AI roadmap"}
          </button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-maroon-700">{error}</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(weeks ?? fallback).map((w, i) => <article key={i} className="rounded-2xl border border-maroon-900/10 bg-white/70 p-3.5">
            <p className="text-[11px] font-bold tracking-wider text-maroon-600 uppercase">Week {i + 1}</p>
            <h4 className="mt-1 text-sm font-bold text-maroon-900">{w.title}</h4>
            <p className="mt-1 text-xs leading-relaxed text-ink-700">{w.activity}</p>
            <p className="mt-2 text-xs leading-relaxed text-ink-600"><strong>Deliverable</strong> {w.deliverable}</p>
          </article>)}
        </div>
      </div>
    </section>
  );
}
